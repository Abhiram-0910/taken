import { NextRequest, NextResponse } from 'next/server';
import { redis } from '@/lib/redis';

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
  const ip = req.headers.get("x-forwarded-for") || "unknown";
  const ipKey = `quota:proxy:openai:ip:${ip}`;

  try {
    if (redis) {
      const ipCount = await redis.incr(ipKey);
      if (ipCount === 1) await redis.expire(ipKey, 3600); // 1 hour

      if (ipCount > IP_HOURLY_LIMIT) {
        return new Response(JSON.stringify({ error: 'Proxy rate limit exceeded for this IP' }), {
          status: 429,
          headers: { 'Content-Type': 'application/json' }
        });
      }
    }
  } catch (err: any) {
    console.warn(`[Proxy Redis Rate Limit Error] ${err.message}`);
    // Fail open: continue if Redis is down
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
    options.body = await req.arrayBuffer();
  }

  try {
    const upstreamRes = await fetch(targetUrl, options);
    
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
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}
