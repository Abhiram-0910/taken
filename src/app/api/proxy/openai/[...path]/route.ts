import { NextRequest } from 'next/server';
import { rateLimit, getClientIp } from '@/lib/rateLimit';
import { publicError } from '@/lib/publicError';

export const runtime = 'edge';

const ALLOWED_PATHS = ['v1/models', 'v1/chat/completions'];
const IP_HOURLY_LIMIT = 200; // Generous proxy cap to prevent abuse of our edge functions

export async function GET(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  return proxyOpenAI(req, await params);
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  return proxyOpenAI(req, await params);
}

// Removed OPTIONS handler - this route is for same-origin use only.

async function proxyOpenAI(req: NextRequest, params: { path: string[] }) {
  const path = params.path.join('/');
  
  if (!ALLOWED_PATHS.includes(path)) {
    return new Response(JSON.stringify({ error: `Path not allowed: ${path}` }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  const apiKey = req.headers.get('x-openai-key');
  
  if (!apiKey) {
    return new Response(JSON.stringify({ error: 'Missing x-openai-key header' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' }
    });
  }
  
  // Rate Limiting (fail open if Redis fails, to not block legit users if our cache goes down)
  const ip = getClientIp(req);
  const ipKey = `quota:proxy:openai:ip:${ip}`;

  const rl = await rateLimit(ipKey, IP_HOURLY_LIMIT, 3600);
  if (!rl.allowed) {
    return new Response(JSON.stringify({ error: 'Proxy rate limit exceeded for this IP' }), {
      status: 429,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  // Construct the exact OpenAI URL based on the route
  const targetUrl = `https://api.openai.com/${path}${req.nextUrl.search}`;

  const headers = new Headers();
  headers.set('Authorization', `Bearer ${apiKey}`);
  
  // Pass along content type if available
  const contentType = req.headers.get('content-type');
  if (contentType) {
    headers.set('Content-Type', contentType);
  }

  const options: RequestInit = {
    method: req.method,
    headers,
  };

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const contentLength = req.headers.get('content-length');
    if (contentLength && parseInt(contentLength, 10) > 1024 * 1024) {
      return new Response(JSON.stringify({ error: 'Payload Too Large' }), {
        status: 413,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const bodyBuffer = await req.arrayBuffer();
    if (bodyBuffer.byteLength > 1024 * 1024) {
      return new Response(JSON.stringify({ error: 'Payload Too Large' }), {
        status: 413,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    options.body = bodyBuffer;
  }

  try {
    const upstreamRes = await fetch(targetUrl, {
      ...options,
      signal: AbortSignal.timeout(20000),
    });
    
    // Pass back the response cleanly
    const resHeaders = new Headers();
    const upContentType = upstreamRes.headers.get('content-type');
    if (upContentType) {
      resHeaders.set('Content-Type', upContentType);
    }
    
    // Note: No Access-Control-* headers are added here, ensuring it remains strictly same-origin.
    return new Response(upstreamRes.body, {
      status: upstreamRes.status,
      statusText: upstreamRes.statusText,
      headers: resHeaders
    });
  } catch (err: unknown) {
    if (
      typeof err === 'object' &&
      err !== null &&
      ((err as { name?: unknown }).name === 'AbortError' ||
        (err as { name?: unknown }).name === 'TimeoutError')
    ) {
      return new Response(JSON.stringify({ error: 'Timeout' }), {
        status: 504,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    console.error('[OpenAI Proxy Error]', err instanceof Error ? err.message : String(err));
    return new Response(JSON.stringify({ error: publicError(err) }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}
