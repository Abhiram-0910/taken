import { NextRequest, NextResponse } from "next/server";
import { cacheGet, cacheSet } from "@/lib/redis";
import { rateLimit, getClientIp } from "@/lib/rateLimit";

export const runtime = "nodejs";

const TIMEOUT_MS = 3000;

interface SocialCheckResult {
  platform: string;
  url: string;
  status: "available" | "taken" | "unverified";
  confidence: number;
  error: string | null;
}

/**
 * Check GitHub via HTTP HEAD
 */
async function checkGitHub(normalizedName: string, remainingTimeMs: number): Promise<SocialCheckResult> {
  const url = `https://github.com/${normalizedName}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), remainingTimeMs);

  try {
    const res = await fetch(url, { 
      method: "HEAD", 
      signal: controller.signal,
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" }
    });
    clearTimeout(timeoutId);

    if (res.status === 200) return { platform: "github", url, status: "taken", confidence: 0.9, error: null };
    if (res.status === 404) return { platform: "github", url, status: "available", confidence: 0.9, error: null };
    
    return { platform: "github", url, status: "unverified", confidence: 0, error: `HTTP ${res.status}` };
  } catch (err: any) {
    clearTimeout(timeoutId);
    return { platform: "github", url, status: "unverified", confidence: 0, error: err.name === "AbortError" ? "Timeout" : err.message };
  }
}

/**
 * Check Instagram via HTTP GET and title parsing
 */
async function checkInstagram(normalizedName: string, remainingTimeMs: number): Promise<SocialCheckResult> {
  const url = `https://www.instagram.com/${normalizedName}/`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), remainingTimeMs);

  try {
    const res = await fetch(url, { 
      signal: controller.signal,
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" }
    });
    const text = await res.text();
    clearTimeout(timeoutId);

    const titleMatch = text.match(/<title>(.*?)<\/title>/);
    const title = titleMatch ? titleMatch[1] : "";

    // An exact match for "Instagram" means we hit the login wall (or a soft block).
    if (title === "Instagram") {
      return { platform: "instagram", url, status: "unverified", confidence: 0, error: "Login wall / rate limited" };
    }
    if (title.includes("Page Not Found")) {
      return { platform: "instagram", url, status: "available", confidence: 0.7, error: null };
    }
    if (title.toLowerCase().includes(normalizedName.toLowerCase()) || title.includes("Instagram photos and videos")) {
       return { platform: "instagram", url, status: "taken", confidence: 0.8, error: null };
    }

    return { platform: "instagram", url, status: "unverified", confidence: 0, error: "Unrecognized title pattern" };
  } catch (err: any) {
    clearTimeout(timeoutId);
    return { platform: "instagram", url, status: "unverified", confidence: 0, error: err.name === "AbortError" ? "Timeout" : err.message };
  }
}

/**
 * Check X/Twitter via HTTP HEAD
 */
async function checkX(normalizedName: string, remainingTimeMs: number): Promise<SocialCheckResult> {
  const url = `https://x.com/${normalizedName}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), remainingTimeMs);

  try {
    const res = await fetch(url, { 
      method: "HEAD", 
      signal: controller.signal,
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" }
    });
    clearTimeout(timeoutId);

    if (res.status === 200) return { platform: "x", url, status: "taken", confidence: 0.6, error: null };
    // X aggressively rate-limits or returns 403 for non-existent users
    // We leave it unverified on 403 to avoid false positives (saying available when just rate limited)
    if (res.status === 404) return { platform: "x", url, status: "available", confidence: 0.6, error: null };
    
    return { platform: "x", url, status: "unverified", confidence: 0, error: `HTTP ${res.status}` };
  } catch (err: any) {
    clearTimeout(timeoutId);
    return { platform: "x", url, status: "unverified", confidence: 0, error: err.name === "AbortError" ? "Timeout" : err.message };
  }
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const name = searchParams.get("name");

  const isDevMode = process.env.NODE_ENV !== "production";
  const forceTimeout = isDevMode && searchParams.get("force_timeout") === "true";

  if (!name) {
    return NextResponse.json(
      { category: "social", query: "", status: "unverified", confidence: 0, cached: false, details: { social: [] }, error: "Missing required query parameter 'name'" },
      { status: 400 }
    );
  }

  const normalizedName = name.toLowerCase().replace(/[^a-z0-9_]/g, "");

  if (!normalizedName) {
    return NextResponse.json(
      { category: "social", query: name, status: "unverified", confidence: 0, cached: false, details: { social: [] }, error: "Invalid query name after normalization" },
      { status: 400 }
    );
  }

  if (normalizedName.length > 63) {
    return NextResponse.json(
      {
        category: "social",
        query: normalizedName,
        status: "unverified",
        confidence: 0,
        cached: false,
        details: { social: [] },
        error: "Query name exceeds maximum length of 63 characters",
        errorCode: "NAME_TOO_LONG",
      },
      { status: 400 }
    );
  }

  if (!forceTimeout) {
    const cachedData = await cacheGet<any>("social", normalizedName);
    if (cachedData) {
      return NextResponse.json({ ...cachedData, cached: true });
    }
  }

  const ip = getClientIp(req);
  const rl = await rateLimit(`limit:social:${ip}`, 30, 60);
  if (!rl.allowed) {
    return NextResponse.json(
      {
        category: "social",
        query: normalizedName,
        status: "unverified",
        confidence: 0,
        cached: false,
        details: { social: [] },
        error: "Rate limit exceeded for this IP",
        errorCode: "RATE_LIMITED_IP",
        resetAt: new Date(rl.resetAt).toISOString(),
      },
      { status: 429 }
    );
  }

  if (forceTimeout) {
    return NextResponse.json({
      category: "social",
      query: normalizedName,
      status: "unverified",
      confidence: 0.0,
      cached: false,
      details: {
        social: ["github", "x", "instagram"].map((platform) => ({
          platform,
          url: platform === "instagram" ? `https://www.instagram.com/${normalizedName}/` : `https://${platform === "x" ? "x.com" : "github.com"}/${normalizedName}`,
          status: "unverified",
          confidence: 0,
          error: `Forced timeout of ${TIMEOUT_MS}ms exceeded`,
        })),
      },
      error: `Timeout of ${TIMEOUT_MS}ms exceeded`,
    });
  }

  const startTime = Date.now();
  
  try {
    const results = await Promise.all([
      checkGitHub(normalizedName, Math.max(100, TIMEOUT_MS - (Date.now() - startTime))),
      checkX(normalizedName, Math.max(100, TIMEOUT_MS - (Date.now() - startTime))),
      checkInstagram(normalizedName, Math.max(100, TIMEOUT_MS - (Date.now() - startTime))),
    ]);

    const hasErrorsOrUnverified = results.some((r) => r.status === "unverified" || r.error !== null);
    const takenCount = results.filter((r) => r.status === "taken").length;
    
    // Aggregator bug fix: if ANY platform is taken, the brand name is functionally taken on social.
    // We only call it "available" if ZERO are taken AND we didn't hit any unverified/error walls.
    let overallStatus: "available" | "taken" | "unverified" = "unverified";
    
    if (takenCount > 0) {
      overallStatus = "taken";
    } else if (!hasErrorsOrUnverified) {
      overallStatus = "available";
    }

    const confidenceSum = results.reduce((sum, r) => sum + r.confidence, 0);
    const overallConfidence = results.length > 0 ? confidenceSum / results.length : 0;

    const responseBody = {
      category: "social",
      query: normalizedName,
      status: overallStatus,
      confidence: Math.round(overallConfidence * 100) / 100,
      cached: false,
      details: { social: results },
      error: hasErrorsOrUnverified ? "One or more social checks could not be verified" : null,
    };

    if (!hasErrorsOrUnverified) {
      await cacheSet("social", normalizedName, responseBody, 3600);
    }

    return NextResponse.json(responseBody);
  } catch (err: any) {
    return NextResponse.json({
      category: "social",
      query: normalizedName,
      status: "unverified",
      confidence: 0,
      cached: false,
      details: { social: [] },
      error: err.message || `Timeout of ${TIMEOUT_MS}ms exceeded`,
    });
  }
}

