import { NextRequest, NextResponse } from "next/server";
import { cacheGet, cacheSet } from "@/lib/redis";
import { rateLimit, getClientIp } from "@/lib/rateLimit";

export const runtime = "nodejs";

const TIMEOUT_MS = 3000;

interface SocialCheckResult {
  platform: string;
  url: string;
  status: "available" | "taken" | "unverified" | "manual_check_required";
  confidence: number;
  error: string | null;
}

/**
 * Check GitHub via API if GITHUB_PAT is present, fallback to HTTP HEAD
 */
async function checkGitHub(normalizedName: string, remainingTimeMs: number): Promise<SocialCheckResult> {
  const url = `https://github.com/${normalizedName}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), remainingTimeMs);

  try {
    const pat = process.env.GITHUB_PAT;
    if (pat) {
      const res = await fetch(`https://api.github.com/users/${encodeURIComponent(normalizedName)}`, {
        signal: controller.signal,
        headers: {
          "Accept": "application/vnd.github.v3+json",
          "User-Agent": "TAKEN-Brand-Checker",
          "Authorization": `token ${pat}`,
        },
      });
      clearTimeout(timeoutId);
      if (res.status === 200) return { platform: "github", url, status: "taken", confidence: 0.9, error: null };
      if (res.status === 404) return { platform: "github", url, status: "available", confidence: 0.9, error: null };
      return { platform: "github", url, status: "unverified", confidence: 0, error: `HTTP ${res.status}` };
    }

    const res = await fetch(url, { 
      method: "HEAD", 
      signal: controller.signal,
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" }
    });
    clearTimeout(timeoutId);

    if (res.status === 200) return { platform: "github", url, status: "taken", confidence: 0.9, error: null };
    if (res.status === 404) return { platform: "github", url, status: "available", confidence: 0.9, error: null };
    
    return { platform: "github", url, status: "unverified", confidence: 0, error: `HTTP ${res.status}` };
  } catch (err: unknown) {
    clearTimeout(timeoutId);
    const errorMsg = err instanceof Error ? (err.name === "AbortError" ? "Timeout" : err.message) : String(err);
    return { platform: "github", url, status: "unverified", confidence: 0, error: errorMsg };
  }
}

/**
 * Check Instagram — per A2, Instagram is always manual_check_required
 */
function getInstagramResult(normalizedName: string): SocialCheckResult {
  return {
    platform: "instagram",
    url: `https://www.instagram.com/${normalizedName}/`,
    status: "manual_check_required",
    confidence: 0,
    error: null,
  };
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
  } catch (err: unknown) {
    clearTimeout(timeoutId);
    const errorMsg = err instanceof Error ? (err.name === "AbortError" ? "Timeout" : err.message) : String(err);
    return { platform: "x", url, status: "unverified", confidence: 0, error: errorMsg };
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
    const cachedData = await cacheGet<Record<string, unknown>>("social", normalizedName);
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
          status: platform === "instagram" ? "manual_check_required" : "unverified",
          confidence: 0,
          error: platform === "instagram" ? null : `Forced timeout of ${TIMEOUT_MS}ms exceeded`,
        })),
      },
      error: `Timeout of ${TIMEOUT_MS}ms exceeded`,
    });
  }

  const startTime = Date.now();
  
  try {
    const [githubResult, xResult] = await Promise.all([
      checkGitHub(normalizedName, Math.max(100, TIMEOUT_MS - (Date.now() - startTime))),
      checkX(normalizedName, Math.max(100, TIMEOUT_MS - (Date.now() - startTime))),
    ]);
    const instagramResult = getInstagramResult(normalizedName);

    const results = [githubResult, xResult, instagramResult];

    // A2 Social Trust Logic:
    // - Instagram is ALWAYS manual_check_required (not counted in trusted calculation)
    // - X is trusted per A1 results (all 3 taken -> taken, all 3 random -> available)
    // - GitHub is trusted
    // - Category status: any trusted platform taken -> taken; else all trusted available -> available; else unverified
    // - confidence = min over trusted platforms
    // - Never return available when no platform was verifiable

    const trustedResults = [githubResult, xResult];

    const trustedTaken = trustedResults.filter((r) => r.status === "taken");
    const trustedVerifiable = trustedResults.filter((r) => r.status === "taken" || r.status === "available");

    let overallStatus: "available" | "taken" | "unverified" = "unverified";

    if (trustedTaken.length > 0) {
      overallStatus = "taken";
    } else if (trustedResults.length > 0 && trustedResults.every((r) => r.status === "available")) {
      overallStatus = "available";
    } else {
      overallStatus = "unverified";
    }

    const overallConfidence =
      trustedVerifiable.length > 0
        ? Math.min(...trustedVerifiable.map((r) => r.confidence))
        : 0;

    const hasErrorsOrUnverified = trustedResults.some(
      (r) => r.status === "unverified" || r.error !== null
    );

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
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({
      category: "social",
      query: normalizedName,
      status: "unverified",
      confidence: 0,
      cached: false,
      details: { social: [] },
      error: errorMsg || `Timeout of ${TIMEOUT_MS}ms exceeded`,
    });
  }
}
