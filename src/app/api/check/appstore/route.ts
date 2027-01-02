import { NextRequest, NextResponse } from "next/server";
import { cacheGet, cacheSet } from "@/lib/redis";
import { rateLimit, getClientIp } from "@/lib/rateLimit";
import { publicError } from "@/lib/publicError";

export const runtime = "edge";

const TIMEOUT_MS = 4000;

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const name = searchParams.get("name");

  const isDevMode = process.env.NODE_ENV !== "production";
  const forceTimeout = isDevMode && searchParams.get("force_timeout") === "true";

  if (!name) {
    return NextResponse.json(
      {
        category: "appstore",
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
        category: "appstore",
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
        category: "appstore",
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
    const cachedData = await cacheGet<any>("appstore", normalizedName);
    if (cachedData) {
      return NextResponse.json({ ...cachedData, cached: true });
    }
  }

  const ip = getClientIp(req);
  const rl = await rateLimit(`limit:appstore:${ip}`, 30, 60);
  if (!rl.allowed) {
    return NextResponse.json(
      {
        category: "appstore",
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
      category: "appstore",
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
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(normalizedName)}&entity=software&limit=5`;
    const res = await fetch(url, { signal: controller.signal });
    const data = await res.json();
    clearTimeout(timeoutId);

    const rawMatches = data.results.map((r: any) => ({
      name: r.trackName,
      developer: r.artistName || r.sellerName || undefined,
      bundleId: r.bundleId,
      url: r.trackViewUrl,
    }));

    // iTunes search is very broad, so we must filter for actual relevance
    const matches = rawMatches.filter((m: any) => 
      m.name.toLowerCase().includes(normalizedName) || 
      m.bundleId.toLowerCase().includes(normalizedName)
    ).slice(0, 5);

    const status = matches.length > 0 ? "taken" : "available";
    
    const responseBody = {
      category: "appstore",
      query: normalizedName,
      status: status,
      confidence: 0.9,
      cached: false,
      details: { matches },
      error: null,
    };

    await cacheSet("appstore", normalizedName, responseBody, 3600);
    return NextResponse.json(responseBody);
  } catch (err: unknown) {
    clearTimeout(timeoutId);
    console.error("[AppStore Check Error]", err instanceof Error ? err.message : String(err));
    return NextResponse.json({
      category: "appstore",
      query: normalizedName,
      status: "unverified",
      confidence: 0,
      cached: false,
      details: { matches: [] },
      error: publicError(err),
    });
  }
}
