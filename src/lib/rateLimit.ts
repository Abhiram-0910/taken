import { NextRequest } from "next/server";
import { redis, prefixKey } from "@/lib/redis";

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  resetAt: number; // epoch ms of window end
  degraded: boolean;
}

export interface RedisLike {
  incr: (key: string) => Promise<number>;
  expire: (key: string, seconds: number) => Promise<unknown>;
  ttl?: (key: string) => Promise<number>;
}

export interface RateLimitOptions {
  failClosed?: boolean;
  redis?: RedisLike | null;
}

export async function rateLimit(
  key: string,
  limit: number,
  windowSec: number,
  options?: RateLimitOptions
): Promise<RateLimitResult> {
  const failClosed = Boolean(options?.failClosed);
  const client: RedisLike | null = options?.redis !== undefined ? options.redis : redis;
  const prefixedKey = prefixKey(key);

  if (!client) {
    return {
      allowed: !failClosed,
      count: 0,
      resetAt: 0,
      degraded: true,
    };
  }

  try {
    const count = await client.incr(prefixedKey);
    if (count === 1) {
      await client.expire(prefixedKey, windowSec);
    }

    let resetAt = Date.now() + windowSec * 1000;
    if (count > 1 && typeof client.ttl === "function") {
      try {
        const remainingTtl = await client.ttl(prefixedKey);
        if (remainingTtl === -1) {
          await client.expire(prefixedKey, windowSec);
        } else if (typeof remainingTtl === "number" && remainingTtl > 0) {
          resetAt = Date.now() + remainingTtl * 1000;
        }
      } catch {
        // Fall back to windowSec calculation
      }
    }

    const allowed = count <= limit;
    return {
      allowed,
      count,
      resetAt,
      degraded: false,
    };
  } catch {
    return {
      allowed: !failClosed,
      count: 0,
      resetAt: 0,
      degraded: true,
    };
  }
}

export function getClientIp(req: NextRequest | Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0];
    if (first) {
      const trimmed = first.trim();
      if (trimmed) return trimmed;
    }
  }
  return "127.0.0.1";
}
