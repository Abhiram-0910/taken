import { NextRequest, NextResponse } from "next/server";
import net from "net";
import { cacheGet, cacheSet } from "@/lib/redis";
import { rateLimit, getClientIp } from "@/lib/rateLimit";
import { parseWhoisAvailability } from "@/lib/whois";
import { publicError } from "@/lib/publicError";

export const runtime = "nodejs";

const TIMEOUT_MS = 4000;

interface DomainCheckResult {
  tld: string;
  domain: string;
  status: "available" | "taken" | "unverified";
  method: "rdap" | "whois" | "timeout";
  rdapAttempted?: boolean;
  rdapError?: string | null;
  whoisHint?: string;
  error: string | null;
}

function extractWhoisHint(text: string): string {
  for (const rawLine of text.split(/\r?\n/)) {
    const cleaned = rawLine.replace(/[\u0000-\u001F\u007F-\u009F]/g, "").trim();
    if (cleaned.length > 0) {
      return cleaned.slice(0, 80);
    }
  }
  return "";
}

// Only TLDs verified working via RDAP in A0 (200 = taken, 404 = available).
// .co has no working RDAP endpoint here and uses WHOIS directly.
const RDAP_SERVERS: Record<string, string> = {
  com: "https://rdap.verisign.com/com/v1/domain/",
  io: "https://rdap.identitydigital.services/rdap/domain/",
  ai: "https://rdap.identitydigital.services/rdap/domain/",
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
 * Check a single domain using RDAP primary (where proven) + WHOIS fallback
 */
async function checkDomain(tld: string, normalizedName: string, remainingTimeMs: number): Promise<DomainCheckResult> {
  const domain = `${normalizedName}.${tld}`;
  const rdapBase = RDAP_SERVERS[tld];

  // If no working RDAP server for this TLD (e.g. .co), query WHOIS directly
  if (!rdapBase) {
    try {
      const whoisText = await queryWhois(domain, WHOIS_SERVERS[tld], Math.min(remainingTimeMs, 3000));
      const status = parseWhoisAvailability(whoisText, domain);
      return {
        tld,
        domain,
        status,
        method: "whois",
        rdapAttempted: false,
        ...(status === "unverified" ? { whoisHint: extractWhoisHint(whoisText) } : {}),
        error: status === "unverified" ? "Unparseable WHOIS response" : null,
      };
    } catch (err: unknown) {
      console.error("[Domains WHOIS Error]", tld, err instanceof Error ? err.message : String(err));
      return {
        tld,
        domain,
        status: "unverified",
        method: "whois",
        rdapAttempted: false,
        error: publicError(err),
      };
    }
  }

  // RDAP primary check
  const controller = new AbortController();
  const rdapTimeout = setTimeout(() => controller.abort(), Math.min(remainingTimeMs, 2500));
  let rdapErr: string | null = null;

  try {
    const rdapUrl = `${rdapBase}${domain}`;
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
  } catch (err: unknown) {
    clearTimeout(rdapTimeout);
    console.error("[Domains RDAP Error]", tld, err instanceof Error ? err.message : String(err));
    rdapErr = publicError(err);
  }

  // WHOIS fallback if RDAP fails or returns non-definitive status
  try {
    const whoisText = await queryWhois(domain, WHOIS_SERVERS[tld], Math.min(remainingTimeMs, 2500));
    const status = parseWhoisAvailability(whoisText, domain);
    return {
      tld,
      domain,
      status,
      method: "whois",
      rdapAttempted: true,
      rdapError: rdapErr,
      ...(status === "unverified" ? { whoisHint: extractWhoisHint(whoisText) } : {}),
      error: status === "unverified" ? "Unparseable WHOIS output" : null,
    };
  } catch (err: unknown) {
    console.error("[Domains WHOIS Fallback Error]", tld, err instanceof Error ? err.message : String(err));
    return {
      tld,
      domain,
      status: "unverified",
      method: "whois",
      rdapAttempted: true,
      rdapError: rdapErr,
      error: publicError(err),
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
      details: { primaryTld: "com", domains: timedOutDomains },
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

    const comResult = results.find((r) => r.tld === "com");
    const comVerified = comResult !== undefined && comResult.status !== "unverified";
    const overallStatus: "available" | "taken" | "unverified" = comResult
      ? comResult.status
      : "unverified";

    const verifiedCount = results.filter((r) => r.status !== "unverified").length;
    const confidence = comVerified ? verifiedCount / tlds.length : 0;

    const responseBody = {
      category: "domains",
      query: normalizedName,
      status: overallStatus,
      confidence: Math.round(confidence * 100) / 100,
      cached: false,
      details: { primaryTld: "com", domains: results },
      error: comVerified
        ? null
        : comResult?.error || "Primary .com domain check could not be verified",
    };

    // Cache only when .com was verified
    if (comVerified) {
      await cacheSet("domains", normalizedName, responseBody, 3600);
    }

    return NextResponse.json(responseBody);
  } catch (err: unknown) {
    console.error("[Domains Check Error]", err instanceof Error ? err.message : String(err));
    const safeErr = publicError(err);
    return NextResponse.json({
      category: "domains",
      query: normalizedName,
      status: "unverified",
      confidence: 0.0,
      cached: false,
      details: {
        primaryTld: "com",
        domains: tlds.map((tld) => ({
          tld,
          domain: `${normalizedName}.${tld}`,
          status: "unverified",
          method: "timeout",
          error: safeErr,
        })),
      },
      error: safeErr,
    });
  }
}
