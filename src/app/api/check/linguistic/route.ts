import { NextRequest, NextResponse } from "next/server";
import { cacheGet, cacheSet, redis, prefixKey } from "@/lib/redis";
import { callGemini, LINGUISTIC_MODELS } from "@/lib/linguistic";
import { rateLimit, getClientIp } from "@/lib/rateLimit";
import { getNextMidnightPT } from "@/lib/errorTranslator";

export const runtime = "edge";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const name = searchParams.get("name");

  if (!name) {
    return NextResponse.json(
      {
        category: "linguistic",
        query: "",
        status: "unverified",
        confidence: 0,
        details: { findings: [] },
        disclaimer: "Not legal advice. Shown for informational risk screening only.",
        error: "Missing required query parameter 'name'",
        errorCode: "INVALID_REQUEST",
      },
      { status: 400 }
    );
  }

  const normalizedName = name.toLowerCase().replace(/[^a-z0-9- ]/g, "");

  if (!normalizedName) {
    return NextResponse.json(
      {
        category: "linguistic",
        query: name,
        status: "unverified",
        confidence: 0,
        details: { findings: [] },
        disclaimer: "Not legal advice. Shown for informational risk screening only.",
        error: "Invalid query name after normalization",
        errorCode: "INVALID_REQUEST",
      },
      { status: 400 }
    );
  }

  if (normalizedName.length > 63) {
    return NextResponse.json(
      {
        category: "linguistic",
        query: normalizedName,
        status: "unverified",
        confidence: 0,
        details: { findings: [] },
        disclaimer: "Not legal advice. Shown for informational risk screening only.",
        error: "Query name exceeds maximum length of 63 characters",
        errorCode: "NAME_TOO_LONG",
      },
      { status: 400 }
    );
  }

  // 1. Check response cache first (consumes nothing)
  const cachedData = await cacheGet<any>("linguistic", normalizedName);
  if (cachedData) {
    return NextResponse.json({ ...cachedData, cached: true });
  }

  // 2. Per-IP 10/hour rate limit
  const ip = getClientIp(req);
  const ipKey = `quota:linguistic:ip:${ip}`;
  const ipLim = await rateLimit(ipKey, 10, 3600, { failClosed: true });

  if (ipLim.degraded) {
    return NextResponse.json({
      category: "linguistic",
      query: normalizedName,
      status: "unverified",
      confidence: 0,
      cached: false,
      details: { findings: [] },
      disclaimer: "Not legal advice. Shown for informational risk screening only.",
      error: "Rate limit check failed: rate limit store unavailable",
      errorCode: "RATE_LIMIT_STORE_UNAVAILABLE",
    });
  }

  if (!ipLim.allowed) {
    return NextResponse.json({
      category: "linguistic",
      query: normalizedName,
      status: "unverified",
      confidence: 0,
      cached: false,
      details: { findings: [] },
      disclaimer: "Not legal advice. Shown for informational risk screening only.",
      error: "Rate limit check failed or exceeded: IP hourly rate limit exceeded",
      errorCode: "QUOTA_EXHAUSTED_IP",
      resetAt: new Date(ipLim.resetAt).toISOString(),
    });
  }

  // 3. API Key check
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return NextResponse.json({
      category: "linguistic",
      query: normalizedName,
      status: "unverified",
      confidence: 0,
      cached: false,
      details: { findings: [] },
      disclaimer: "Not legal advice. Shown for informational risk screening only.",
      error: "Missing GEMINI_API_KEY environment variable",
      errorCode: "MISSING_CONFIG",
    });
  }

  // 4. Try models in order, tracking daily (cap 450) and minute (cap 12) limits
  const dateStr = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
  }).format(new Date());

  let dailyExhaustedCount = 0;
  let minuteSkippedCount = 0;
  let modelUnavailableCount = 0;

  for (const model of LINGUISTIC_MODELS) {
    const dailyKey = `quota:linguistic:daily:${model}:${dateStr}`;
    const minKey = `quota:linguistic:minute:${model}`;

    let dailyVal = 0;
    let minVal = 0;

    try {
      if (!redis) throw new Error("No redis");
      const [dRaw, mRaw] = await Promise.all([
        redis.get<number | string>(prefixKey(dailyKey)),
        redis.get<number | string>(prefixKey(minKey)),
      ]);
      dailyVal = dRaw !== null && dRaw !== undefined ? Number(dRaw) : 0;
      minVal = mRaw !== null && mRaw !== undefined ? Number(mRaw) : 0;
    } catch {
      return NextResponse.json({
        category: "linguistic",
        query: normalizedName,
        status: "unverified",
        confidence: 0,
        cached: false,
        details: { findings: [] },
        disclaimer: "Not legal advice. Shown for informational risk screening only.",
        error: "Rate limit check failed: rate limit store unavailable",
        errorCode: "RATE_LIMIT_STORE_UNAVAILABLE",
      });
    }

    if (dailyVal >= 450) {
      dailyExhaustedCount++;
      continue;
    }

    if (minVal >= 12) {
      minuteSkippedCount++;
      continue;
    }

    // Eligible model: increment counters
    try {
      const [newDaily, newMin] = await Promise.all([
        redis.incr(prefixKey(dailyKey)),
        redis.incr(prefixKey(minKey)),
      ]);
      if (newDaily === 1) await redis.expire(prefixKey(dailyKey), 86400 * 2);
      if (newMin === 1) await redis.expire(prefixKey(minKey), 60);
    } catch {
      return NextResponse.json({
        category: "linguistic",
        query: normalizedName,
        status: "unverified",
        confidence: 0,
        cached: false,
        details: { findings: [] },
        disclaimer: "Not legal advice. Shown for informational risk screening only.",
        error: "Rate limit check failed: rate limit store unavailable",
        errorCode: "RATE_LIMIT_STORE_UNAVAILABLE",
      });
    }

    const result = await callGemini(apiKey, normalizedName, { models: [model] });

    if (result.ok) {
      const responseBody = {
        category: "linguistic",
        query: normalizedName,
        status: result.value.status,
        confidence: result.value.confidence,
        cached: false,
        details: {
          findings: result.value.findings,
        },
        disclaimer: "Not legal advice. Shown for informational risk screening only.",
        error: null,
      };

      await cacheSet("linguistic", normalizedName, responseBody, 3600);
      return NextResponse.json(responseBody);
    }

    if (result.errorCode === "MODEL_UNAVAILABLE") {
      modelUnavailableCount++;
      continue;
    }

    if (result.errorCode === "QUOTA_EXHAUSTED") {
      continue;
    }

    if (result.errorCode === "AUTH_FAILED") {
      return NextResponse.json({
        category: "linguistic",
        query: normalizedName,
        status: "unverified",
        confidence: 0,
        cached: false,
        details: { findings: [] },
        disclaimer: "Not legal advice. Shown for informational risk screening only.",
        error: "Linguistic analysis service is misconfigured.",
        errorCode: "SERVER_CREDENTIAL_INVALID",
      });
    }

    let errorMessage = "Linguistic check failed.";
    if (result.errorCode === "TIMEOUT") {
      errorMessage = "Timeout of 8000ms exceeded";
    } else if (result.errorCode === "UPSTREAM_ERROR") {
      errorMessage = "Linguistic check failed due to an upstream service error.";
    } else if (result.errorCode === "AI_MALFORMED_OUTPUT") {
      errorMessage = "Linguistic check failed due to invalid output format.";
    }

    return NextResponse.json({
      category: "linguistic",
      query: normalizedName,
      status: "unverified",
      confidence: 0,
      cached: false,
      details: { findings: [] },
      disclaimer: "Not legal advice. Shown for informational risk screening only.",
      error: errorMessage,
      errorCode: result.errorCode,
    });
  }

  // All models exhausted
  if (dailyExhaustedCount === LINGUISTIC_MODELS.length) {
    return NextResponse.json({
      category: "linguistic",
      query: normalizedName,
      status: "unverified",
      confidence: 0,
      cached: false,
      details: { findings: [] },
      disclaimer: "Not legal advice. Shown for informational risk screening only.",
      error: "Rate limit check failed or exceeded: Global daily quota exceeded for linguistic checks",
      errorCode: "QUOTA_EXHAUSTED_SHARED",
      resetAt: getNextMidnightPT().toISOString(),
    });
  }

  if (modelUnavailableCount === LINGUISTIC_MODELS.length) {
    return NextResponse.json({
      category: "linguistic",
      query: normalizedName,
      status: "unverified",
      confidence: 0,
      cached: false,
      details: { findings: [] },
      disclaimer: "Not legal advice. Shown for informational risk screening only.",
      error: "Linguistic analysis service is currently unavailable.",
      errorCode: "SERVICE_UNAVAILABLE",
    });
  }

  if (minuteSkippedCount > 0) {
    return NextResponse.json({
      category: "linguistic",
      query: normalizedName,
      status: "unverified",
      confidence: 0,
      cached: false,
      details: { findings: [] },
      disclaimer: "Not legal advice. Shown for informational risk screening only.",
      error: "Service is temporarily busy. Please try again shortly.",
      errorCode: "RATE_LIMIT_BUSY",
      resetAt: new Date(Date.now() + 60000).toISOString(),
    });
  }

  return NextResponse.json({
    category: "linguistic",
    query: normalizedName,
    status: "unverified",
    confidence: 0,
    cached: false,
    details: { findings: [] },
    disclaimer: "Not legal advice. Shown for informational risk screening only.",
    error: "Linguistic analysis service is currently unavailable.",
    errorCode: "SERVICE_UNAVAILABLE",
  });
}
