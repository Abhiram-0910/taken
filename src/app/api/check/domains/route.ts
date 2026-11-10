import { NextRequest, NextResponse } from "next/server";
import net from "net";
import { cacheGet, cacheSet } from "@/lib/redis";
import { rateLimit, getClientIp } from "@/lib/rateLimit";

export const runtime = "nodejs";

const TIMEOUT_MS = 4000;

interface DomainCheckResult {
  tld: string;
  domain: string;
  status: "available" | "taken" | "unverified";
  method: "rdap" | "whois" | "timeout";
  rdapAttempted?: boolean;
  rdapError?: string | null;
  error: string | null;
}

const RDAP_SERVERS: Record<string, string> = {
  com: "https://rdap.verisign.com/com/v1/domain/",
  io: "https://rdap.identitydigital.services/rdap/domain/",
  co: "https://rdap.nic.co/domain/",
  ai: "https://rdap.nic.ai/domain/",
};

const WHOIS_SERVERS: Record<string, string[]> = {
  com: ["whois.verisign-grs.com"],
  io: ["whois.nic.io"],
  co: ["whois.registry.co", "whois.nic.co"],
  ai: ["whois.nic.ai"],
};

/**
 * Query WHOIS server via TCP port 43
 */
function queryWhois(domain: string, hosts: string[], timeoutMs: number): Promise<string> {
  return new Promise(async (resolve, reject) => {
    let lastError: Error | null = null;

    for (const host of hosts) {
      try {
        const result = await new Promise<string>((res, rej) => {
          let client: net.Socket | null = null;
          let data = "";

          const timer = setTimeout(() => {
            if (client) client.destroy();
            rej(new Error(`WHOIS TCP timeout (${timeoutMs}ms) for ${host}`));
          }, timeoutMs);

          try {
            client = net.createConnection({ host, port: 43 }, () => {
              client?.write(`${domain}\r\n`);
            });

            client.on("data", (chunk) => {
              data += chunk.toString();
            });

            client.on("end", () => {
              clearTimeout(timer);
              res(data);
            });

            client.on("error", (err) => {
              clearTimeout(timer);
              rej(err);
            });
          } catch (err) {
            clearTimeout(timer);
            rej(err);
          }
        });

        if (result && result.trim().length > 0) {
          return resolve(result);
        }
      } catch (err: any) {
        lastError = err;
      }
    }

    reject(lastError || new Error(`WHOIS query failed for ${domain}`));
  });
}

/**
 * Parse raw WHOIS response text to determine domain availability
 */
function parseWhoisAvailability(whoisText: string): "available" | "taken" | "unverified" {
  const lower = whoisText.toLowerCase();

  if (
    lower.includes("domain name:") ||
    lower.includes("registry domain id:") ||
    lower.includes("creation date:") ||
    lower.includes("registrar:") ||
    lower.includes("name server:") ||
    lower.includes("registrant name:") ||
    lower.includes("status: active") ||
    lower.includes("status: clienttransferprohibited")
  ) {
    return "taken";
  }

  if (
    lower.includes("no match for") ||
    lower.includes("not found") ||
    lower.includes("domain status: no object found") ||
    lower.includes("is free") ||
    lower.includes("available") ||
    lower.includes("no data found")
  ) {
    return "available";
  }

  return "unverified";
}

/**
 * Check a single domain using RDAP primary + WHOIS fallback
 */
async function checkDomain(tld: string, normalizedName: string, remainingTimeMs: number): Promise<DomainCheckResult> {
  const domain = `${normalizedName}.${tld}`;

  // For .ai, jump directly to WHOIS since public RDAP is unavailable
  if (tld === "ai") {
    try {
      const whoisText = await queryWhois(domain, WHOIS_SERVERS.ai, Math.min(remainingTimeMs, 3000));
      const status = parseWhoisAvailability(whoisText);
      return {
        tld,
        domain,
        status,
        method: "whois",
        rdapAttempted: false,
        error: status === "unverified" ? "Unparseable WHOIS response" : null,
      };
    } catch (err: any) {
      return {
        tld,
        domain,
        status: "unverified",
        method: "whois",
        rdapAttempted: false,
        error: err.message || "WHOIS failed",
      };
    }
  }

  // RDAP primary check
  const controller = new AbortController();
  const rdapTimeout = setTimeout(() => controller.abort(), Math.min(remainingTimeMs, 2500));
  let rdapErr: string | null = null;

  try {
    const rdapUrl = `${RDAP_SERVERS[tld]}${domain}`;
    const res = await fetch(rdapUrl, {
      signal: controller.signal,
      headers: { Accept: "application/rdap+json, application/json" },
    });
    clearTimeout(rdapTimeout);

    if (res.status === 200) {
      return { tld, domain, status: "taken", method: "rdap", rdapAttempted: true, error: null };
    }
    if (res.status === 404) {
      return { tld, domain, status: "available", method: "rdap", rdapAttempted: true, error: null };
    }
    rdapErr = `RDAP HTTP ${res.status}`;
  } catch (err: any) {
    clearTimeout(rdapTimeout);
    rdapErr = err.name === "AbortError" ? `RDAP timeout (${remainingTimeMs}ms)` : err.message || String(err);
  }

  // WHOIS fallback if RDAP fails or returns non-definitive status
  try {
    const whoisText = await queryWhois(domain, WHOIS_SERVERS[tld], Math.min(remainingTimeMs, 2500));
    const status = parseWhoisAvailability(whoisText);
    return {
      tld,
      domain,
      status,
      method: "whois",
      rdapAttempted: true,
      rdapError: rdapErr,
      error: status === "unverified" ? "Unparseable WHOIS output" : null,
    };
  } catch (err: any) {
    return {
      tld,
      domain,
      status: "unverified",
      method: "whois",
      rdapAttempted: true,
      rdapError: rdapErr,
      error: err.message || "RDAP and WHOIS probes failed",
    };
  }
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const name = searchParams.get("name");

  // Fix #1: Gate force_timeout strictly to non-production environments
  const isDevMode = process.env.NODE_ENV !== "production";
  const forceTimeout = isDevMode && searchParams.get("force_timeout") === "true";

  if (!name) {
    return NextResponse.json(
      {
        category: "domains",
        query: "",
        status: "unverified",
        confidence: 0,
        cached: false,
        details: { domains: [] },
        error: "Missing required query parameter 'name'",
      },
      { status: 400 }
    );
  }

  const normalizedName = name.toLowerCase().replace(/[^a-z0-9-]/g, "");

  if (!normalizedName) {
    return NextResponse.json(
      {
        category: "domains",
        query: name,
        status: "unverified",
        confidence: 0,
        cached: false,
        details: { domains: [] },
        error: "Invalid domain query name after normalization",
      },
      { status: 400 }
    );
  }

  if (normalizedName.length > 63) {
    return NextResponse.json(
      {
        category: "domains",
        query: normalizedName,
        status: "unverified",
        confidence: 0,
        cached: false,
        details: { domains: [] },
        error: "Query name exceeds maximum length of 63 characters",
        errorCode: "NAME_TOO_LONG",
      },
      { status: 400 }
    );
  }

  // Fix #3: Read from cache before RDAP/WHOIS calls
  if (!forceTimeout) {
    const cachedData = await cacheGet<any>("domains", normalizedName);
    if (cachedData) {
      return NextResponse.json({ ...cachedData, cached: true });
    }
  }

  const ip = getClientIp(req);
  const rl = await rateLimit(`limit:domains:${ip}`, 30, 60);
  if (!rl.allowed) {
    return NextResponse.json(
      {
        category: "domains",
        query: normalizedName,
        status: "unverified",
        confidence: 0,
        cached: false,
        details: { domains: [] },
        error: "Rate limit exceeded for this IP",
        errorCode: "RATE_LIMITED_IP",
        resetAt: new Date(rl.resetAt).toISOString(),
      },
      { status: 429 }
    );
  }

  // Forced timeout testing route (development mode only)
  if (forceTimeout) {
    const timedOutDomains: DomainCheckResult[] = ["com", "io", "ai", "co"].map((tld) => ({
      tld,
      domain: `${normalizedName}.${tld}`,
      status: "unverified",
      method: "timeout",
      error: `Forced timeout of ${TIMEOUT_MS}ms exceeded`,
    }));

    return NextResponse.json({
      category: "domains",
      query: normalizedName,
      status: "unverified",
      confidence: 0.0,
      cached: false,
      details: { domains: timedOutDomains },
      error: `Timeout of ${TIMEOUT_MS}ms exceeded`,
    });
  }

  const startTime = Date.now();
  const tlds = ["com", "io", "ai", "co"];

  try {
    const domainCheckPromises = tlds.map((tld) => {
      const elapsed = Date.now() - startTime;
      const remainingTime = Math.max(100, TIMEOUT_MS - elapsed);
      return checkDomain(tld, normalizedName, remainingTime);
    });

    const results = await Promise.all(domainCheckPromises);

    const hasErrorsOrUnverified = results.some((r) => r.status === "unverified" || r.error !== null);
    const availableCount = results.filter((r) => r.status === "available").length;
    const verifiedCount = results.filter((r) => r.status !== "unverified").length;

    let overallStatus: "available" | "taken" | "unverified" = "taken";
    if (hasErrorsOrUnverified) {
      overallStatus = "unverified";
    } else if (availableCount > 0) {
      overallStatus = "available";
    }

    const confidence = verifiedCount / tlds.length;

    const responseBody = {
      category: "domains",
      query: normalizedName,
      status: overallStatus,
      confidence: Math.round(confidence * 100) / 100,
      cached: false,
      details: { domains: results },
      error: hasErrorsOrUnverified ? "One or more TLD checks could not be verified" : null,
    };

    // Fix #3: Write to cache after successful check
    if (!hasErrorsOrUnverified) {
      await cacheSet("domains", normalizedName, responseBody, 3600);
    }

    return NextResponse.json(responseBody);
  } catch (err: any) {
    return NextResponse.json({
      category: "domains",
      query: normalizedName,
      status: "unverified",
      confidence: 0.0,
      cached: false,
      details: {
        domains: tlds.map((tld) => ({
          tld,
          domain: `${normalizedName}.${tld}`,
          status: "unverified",
          method: "timeout",
          error: err.message || "Endpoint execution error",
        })),
      },
      error: err.message || `Timeout of ${TIMEOUT_MS}ms exceeded`,
    });
  }
}
