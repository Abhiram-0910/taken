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
        category: "github",
        query: "",
        status: "unverified",
        confidence: 0,
        cached: false,
        details: { userTaken: false, repoMatches: [] },
        error: "Missing required query parameter 'name'",
      },
      { status: 400 }
    );
  }

  const normalizedName = name.toLowerCase().replace(/[^a-z0-9-]/g, "");

  if (!normalizedName) {
    return NextResponse.json(
      {
        category: "github",
        query: name,
        status: "unverified",
        confidence: 0,
        cached: false,
        details: { userTaken: false, repoMatches: [] },
        error: "Invalid query name after normalization",
      },
      { status: 400 }
    );
  }

  if (normalizedName.length > 63) {
    return NextResponse.json(
      {
        category: "github",
        query: normalizedName,
        status: "unverified",
        confidence: 0,
        cached: false,
        details: { userTaken: false, repoMatches: [] },
        error: "Query name exceeds maximum length of 63 characters",
        errorCode: "NAME_TOO_LONG",
      },
      { status: 400 }
    );
  }

  if (!forceTimeout) {
    const cachedData = await cacheGet<any>("github", normalizedName);
    if (cachedData) {
      return NextResponse.json({ ...cachedData, cached: true });
    }
  }

  const ip = getClientIp(req);
  const rl = await rateLimit(`limit:github:${ip}`, 30, 60);
  if (!rl.allowed) {
    return NextResponse.json(
      {
        category: "github",
        query: normalizedName,
        status: "unverified",
        confidence: 0,
        cached: false,
        details: { userTaken: false, repoMatches: [] },
        error: "Rate limit exceeded for this IP",
        errorCode: "RATE_LIMITED_IP",
        resetAt: new Date(rl.resetAt).toISOString(),
      },
      { status: 429 }
    );
  }

  if (forceTimeout) {
    return NextResponse.json({
      category: "github",
      query: normalizedName,
      status: "unverified",
      confidence: 0.0,
      cached: false,
      details: { userTaken: false, repoMatches: [] },
      error: `Forced timeout of ${TIMEOUT_MS}ms exceeded`,
    });
  }

  const pat = process.env.GITHUB_PAT;
  if (!pat) {
    return NextResponse.json({
      category: "github",
      query: normalizedName,
      status: "unverified",
      confidence: 0.0,
      cached: false,
      details: { userTaken: false, repoMatches: [] },
      error: "Missing GITHUB_PAT environment variable",
      errorCode: "SERVER_CREDENTIAL_INVALID",
    });
  }

  const headers: HeadersInit = {
    "Accept": "application/vnd.github.v3+json",
    "User-Agent": "TAKEN-Brand-Checker",
    "Authorization": `token ${pat}`
  };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const [userRes, repoRes] = await Promise.all([
      fetch(`https://api.github.com/users/${encodeURIComponent(normalizedName)}`, { headers, signal: controller.signal }),
      fetch(`https://api.github.com/search/repositories?q=${encodeURIComponent(normalizedName)}+in:name&per_page=3`, { headers, signal: controller.signal })
    ]);

    clearTimeout(timeoutId);

    // HTTP 401 -> invalid server credential
    if (userRes.status === 401 || repoRes.status === 401) {
      return NextResponse.json({
        category: "github",
        query: normalizedName,
        status: "unverified",
        confidence: 0.0,
        cached: false,
        details: { userTaken: false, repoMatches: [] },
        error: "Missing GITHUB_PAT environment variable or invalid credential",
        errorCode: "SERVER_CREDENTIAL_INVALID",
      });
    }

    // HTTP 403/429 or exhausted/retry-after headers -> rate limited / service unavailable
    const isGitHubRateLimited = (res: Response) =>
      res.status === 403 ||
      res.status === 429 ||
      res.headers.get("x-ratelimit-remaining") === "0" ||
      res.headers.has("retry-after");

    if (isGitHubRateLimited(userRes) || isGitHubRateLimited(repoRes)) {
      console.error("[GitHub Rate Limit]", {
        userStatus: userRes.status,
        repoStatus: repoRes.status,
      });
      return NextResponse.json({
        category: "github",
        query: normalizedName,
        status: "unverified",
        confidence: 0.0,
        cached: false,
        details: { userTaken: false, repoMatches: [] },
        error: "GitHub API temporarily unavailable",
        errorCode: "SERVICE_UNAVAILABLE",
      });
    }

    // Other API errors -> unverified
    if (!userRes.ok && userRes.status !== 404) {
      throw new Error(`GitHub User API error: ${userRes.status}`);
    }
    if (!repoRes.ok && repoRes.status !== 404 && repoRes.status !== 422) {
      throw new Error(`GitHub Repo Search API error: ${repoRes.status}`);
    }

    const isUserTaken = userRes.status === 200;
    
    let repoMatches = [];
    if (repoRes.ok) {
      const repoData = await repoRes.json();
      repoMatches = repoData.items || [];
    }
    
    // Exact repo match check
    const hasExactRepo = repoMatches.some((r: any) => r.name.toLowerCase() === normalizedName);

    const isTaken = isUserTaken || hasExactRepo;
    const status = isTaken ? "taken" : "available";
    
    // Confidence is high because this is the official REST API
    const confidence = 0.95;

    const rateLimit = {
      limit: userRes.headers.get("x-ratelimit-limit") || "unknown",
      remaining: userRes.headers.get("x-ratelimit-remaining") || "unknown",
    };

    const responseBody = {
      category: "github",
      query: normalizedName,
      status,
      confidence,
      cached: false,
      details: {
        authenticated: true,
        rateLimit,
        userTaken: isUserTaken,
        repoMatches: repoMatches.map((r: any) => ({
          name: r.full_name,
          url: r.html_url,
          stars: r.stargazers_count
        }))
      },
      error: null,
    };

    await cacheSet("github", normalizedName, responseBody, 3600);
    return NextResponse.json(responseBody);
  } catch (err: unknown) {
    clearTimeout(timeoutId);
    console.error("[GitHub Check Error]", err instanceof Error ? err.message : String(err));
    return NextResponse.json({
      category: "github",
      query: normalizedName,
      status: "unverified",
      confidence: 0,
      cached: false,
      details: { userTaken: false, repoMatches: [] },
      error: publicError(err),
    });
  }
}
