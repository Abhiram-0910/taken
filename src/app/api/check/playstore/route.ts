import { NextRequest, NextResponse } from "next/server";
import { cacheGet, cacheSet } from "@/lib/redis";
import { rateLimit, getClientIp } from "@/lib/rateLimit";

export const runtime = "nodejs";

const TIMEOUT_MS = 4000;

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const name = searchParams.get("name");

  const isDevMode = process.env.NODE_ENV !== "production";
  const forceTimeout = isDevMode && searchParams.get("force_timeout") === "true";

  if (!name) {
    return NextResponse.json(
      {
        category: "playstore",
        query: "",
        status: "unverified",
        confidence: 0,
        cached: false,
        details: { matches: [] },
        error: "Missing required query parameter 'name'",
      },
      { status: 400 }
    );
  }

  const normalizedName = name.toLowerCase().replace(/[^a-z0-9 ]/g, "");

  if (!normalizedName) {
    return NextResponse.json(
      {
        category: "playstore",
        query: name,
        status: "unverified",
        confidence: 0,
        cached: false,
        details: { matches: [] },
        error: "Invalid query name after normalization",
      },
      { status: 400 }
    );
  }

  if (normalizedName.length > 63) {
    return NextResponse.json(
      {
        category: "playstore",
        query: normalizedName,
        status: "unverified",
        confidence: 0,
        cached: false,
        details: { matches: [] },
        error: "Query name exceeds maximum length of 63 characters",
        errorCode: "NAME_TOO_LONG",
      },
      { status: 400 }
    );
  }

  if (!forceTimeout) {
    const cachedData = await cacheGet<any>("playstore", normalizedName);
    if (cachedData) {
      return NextResponse.json({ ...cachedData, cached: true });
    }
  }

  const ip = getClientIp(req);
  const rl = await rateLimit(`limit:playstore:${ip}`, 30, 60);
  if (!rl.allowed) {
    return NextResponse.json(
      {
        category: "playstore",
        query: normalizedName,
        status: "unverified",
        confidence: 0,
        cached: false,
        details: { matches: [] },
        error: "Rate limit exceeded for this IP",
        errorCode: "RATE_LIMITED_IP",
        resetAt: new Date(rl.resetAt).toISOString(),
      },
      { status: 429 }
    );
  }

  if (forceTimeout) {
    return NextResponse.json({
      category: "playstore",
      query: normalizedName,
      status: "unverified",
      confidence: 0.0,
      cached: false,
      details: { matches: [] },
      error: `Forced timeout of ${TIMEOUT_MS}ms exceeded`,
    });
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const url = `https://play.google.com/store/search?q=${encodeURIComponent(normalizedName)}&c=apps`;
    const res = await fetch(url, { 
      signal: controller.signal,
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" }
    });
    const html = await res.text();
    clearTimeout(timeoutId);

    // Best-effort scrape: look for app detail links in the search results
    const regex = /<a[^>]+href="\/store\/apps\/details\?id=([^"&]+)"[^>]*>([\s\S]*?)<\/a>/g;
    const matches: Array<{
      bundleId: string;
      name?: string;
      developer?: string;
      url: string;
    }> = [];
    const seenIds = new Set<string>();
    let m: RegExpExecArray | null;

    while ((m = regex.exec(html)) !== null && matches.length < 5) {
      const bundleId = m[1];
      if (seenIds.has(bundleId)) continue;
      seenIds.add(bundleId);
      const inner = m[2];
      const nameMatch = inner.match(/<span class="DdYX5">([^<]+)<\/span>/);
      const devMatch = inner.match(/<span class="wMUdtb">([^<]+)<\/span>/);
      matches.push({
        bundleId,
        name: nameMatch ? nameMatch[1].trim() : undefined,
        developer: devMatch ? devMatch[1].trim() : undefined,
        url: `https://play.google.com/store/apps/details?id=${bundleId}`,
      });
    }

    // Fallback: if regex above matched nothing, try simple href match for bundle IDs
    if (matches.length === 0) {
      const appLinks = html.match(/href="\/store\/apps\/details\?id=([^"]+)"/g) || [];
      const uniqueIds = Array.from(new Set(appLinks.map(link => {
        const match = link.match(/id=([^"]+)/);
        return match ? match[1] : null;
      }).filter(Boolean))) as string[];

      for (const id of uniqueIds.slice(0, 5)) {
        matches.push({
          bundleId: id,
          url: `https://play.google.com/store/apps/details?id=${id}`,
        });
      }
    }

    const status = matches.length > 0 ? "taken" : "available";
    const confidence = 0.7; // Lower confidence since it's an unofficial scrape
    
    const responseBody = {
      category: "playstore",
      query: normalizedName,
      status: status,
      confidence,
      cached: false,
      details: {
        matches,
      },
      error: null,
    };

    await cacheSet("playstore", normalizedName, responseBody, 3600);
    return NextResponse.json(responseBody);
  } catch (err: any) {
    clearTimeout(timeoutId);
    return NextResponse.json({
      category: "playstore",
      query: normalizedName,
      status: "unverified",
      confidence: 0,
      cached: false,
      details: { matches: [] },
      error: err.name === "AbortError" ? `Timeout of ${TIMEOUT_MS}ms exceeded` : err.message,
    });
  }
}
