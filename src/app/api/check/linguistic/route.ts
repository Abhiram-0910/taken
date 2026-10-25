import { NextRequest, NextResponse } from "next/server";
import { cacheGet, cacheSet, redis } from "@/lib/redis";
import { callGemini } from "@/lib/linguistic";

export const runtime = "edge";

const GLOBAL_DAILY_LIMIT = 500; // max gemini calls per day
const IP_HOURLY_LIMIT = 10; // max calls per IP per hour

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

  // 1. Check response cache
  const cachedData = await cacheGet<any>("linguistic", normalizedName);
  if (cachedData) {
    return NextResponse.json({ ...cachedData, cached: true });
  }

  // 2. Strict Rate Limiting (fail closed if Redis is unreachable)
  const ip = req.headers.get("x-forwarded-for") || "unknown";
  // Compute today's date in Pacific Time so the quota key rolls over at
  // midnight PT — matching Gemini's actual daily reset and the reset
  // timestamp shown to users via getNextMidnightPT() in errorTranslator.ts.
  const dateStr = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
  }).format(new Date()); // yields "YYYY-MM-DD" (en-CA locale uses ISO date format)
  const globalKey = `quota:linguistic:daily:${dateStr}`;
  const ipKey = `quota:linguistic:ip:${ip}`;

  let globalCount = 0;
  let ipCount = 0;

  try {
    if (!redis) {
      throw new Error("Upstash Redis client not initialized");
    }

    [globalCount, ipCount] = await Promise.all([
      redis.incr(globalKey),
      redis.incr(ipKey),
    ]);

    if (globalCount === 1) await redis.expire(globalKey, 86400);
    if (ipCount === 1) await redis.expire(ipKey, 3600);
  } catch (err: any) {
    return NextResponse.json({
      category: "linguistic",
      query: normalizedName,
      status: "unverified",
      confidence: 0,
      cached: false,
      details: { findings: [] },
      disclaimer: "Not legal advice. Shown for informational risk screening only.",
      error: `Rate limit check failed or exceeded: ${err.message}`,
      errorCode: "RATE_LIMIT_STORE_UNAVAILABLE",
    });
  }

  if (globalCount > GLOBAL_DAILY_LIMIT) {
    return NextResponse.json({
      category: "linguistic",
      query: normalizedName,
      status: "unverified",
      confidence: 0,
      cached: false,
      details: { findings: [] },
      disclaimer: "Not legal advice. Shown for informational risk screening only.",
      error: `Rate limit check failed or exceeded: Global daily quota exceeded for linguistic checks (Key: ${globalKey})`,
      errorCode: "QUOTA_EXHAUSTED_SHARED",
    });
  }

  if (ipCount > IP_HOURLY_LIMIT) {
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
    });
  }

  // 3. Call Gemini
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

  const result = await callGemini(apiKey, normalizedName);

  if (!result.ok) {
    let errorMessage = "Linguistic check failed.";
    if (result.errorCode === "TIMEOUT") {
      errorMessage = "Timeout of 8000ms exceeded";
    } else if (result.errorCode === "QUOTA_EXHAUSTED") {
      errorMessage = "Service quota exceeded. Please try again later.";
    } else if (result.errorCode === "AUTH_FAILED") {
      errorMessage = "Linguistic analysis service is misconfigured.";
    } else if (result.errorCode === "MODEL_UNAVAILABLE") {
      errorMessage = "Linguistic analysis service is currently unavailable.";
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

  // Cache success response
  await cacheSet("linguistic", normalizedName, responseBody, 3600);
  return NextResponse.json(responseBody);
}
