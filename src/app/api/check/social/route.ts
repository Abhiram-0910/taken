import { NextRequest, NextResponse } from "next/server";
import { cacheGet, cacheSet } from "@/lib/redis";
import { rateLimit, getClientIp } from "@/lib/rateLimit";
import { publicError } from "@/lib/publicError";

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
    console.error("[Social GitHub Probe Error]", err instanceof Error ? err.message : String(err));
    return { platform: "github", url, status: "unverified", confidence: 0, error: publicError(err) };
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
 * X/Twitter is always manual_check_required — never auto-probed (slice 4A)
 */
function getXResult(normalizedName: string): SocialCheckResult {
  return {
    platform: "x",
    url: `https://x.com/${normalizedName}`,
    status: "manual_check_required",
    confidence: 0,
    error: null,
  };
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
          status: platform === "github" ? "unverified" : "manual_check_required",
          confidence: 0,
          error: platform === "github" ? `Forced timeout of ${TIMEOUT_MS}ms exceeded` : null,
        })),
      },
      error: `Timeout of ${TIMEOUT_MS}ms exceeded`,
    });
  }

  const startTime = Date.now();
  
  try {
    const githubResult = await checkGitHub(
      normalizedName,
      Math.max(100, TIMEOUT_MS - (Date.now() - startTime))
    );
    const xResult = getXResult(normalizedName);
    const instagramResult = getInstagramResult(normalizedName);

    const results = [githubResult, xResult, instagramResult];

    // Slice 4A Social Trust Logic:
    // - X and Instagram are ALWAYS manual_check_required (no auto-probe for either)
    // - Category status and confidence come strictly from GitHub
    // - Never return available unless GitHub was verified available
    const overallStatus: "available" | "taken" | "unverified" =
      githubResult.status === "manual_check_required"
        ? "unverified"
        : githubResult.status;
    const overallConfidence = githubResult.confidence;
    const hasErrorsOrUnverified =
      githubResult.status === "unverified" || githubResult.error !== null;

    const responseBody = {
      category: "social",
      query: normalizedName,
      status: overallStatus,
      confidence: Math.round(overallConfidence * 100) / 100,
      cached: false,
      details: { social: results },
      error: hasErrorsOrUnverified
        ? githubResult.error || "GitHub social check could not be verified"
        : null,
    };

    if (!hasErrorsOrUnverified) {
      await cacheSet("social", normalizedName, responseBody, 3600);
    }

    return NextResponse.json(responseBody);
  } catch (err: unknown) {
    console.error("[Social Check Error]", err instanceof Error ? err.message : String(err));
    return NextResponse.json({
      category: "social",
      query: normalizedName,
      status: "unverified",
      confidence: 0,
      cached: false,
      details: { social: [] },
      error: publicError(err),
    });
  }
}
