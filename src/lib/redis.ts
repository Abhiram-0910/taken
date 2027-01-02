import { Redis } from "@upstash/redis";

const redisUrl = process.env.UPSTASH_REDIS_REST_URL;
const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;

// Module-level breaker state
let consecutiveFailures = 0;
let circuitOpenUntil = 0;
let isProbing = false;

function getErrorCode(err: unknown): string {
  if (err instanceof Error) {
    if (err.message === "REDIS_TIMEOUT") return "REDIS_TIMEOUT";
    if (err.message === "REDIS_CIRCUIT_OPEN") return "REDIS_CIRCUIT_OPEN";
    return (err as any).code || err.name || "REDIS_ERROR";
  }
  return "REDIS_UNKNOWN_ERROR";
}

async function executeWithTimeout<T>(op: () => Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error("REDIS_TIMEOUT"));
    }, 1500);
  });

  try {
    return await Promise.race([op(), timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function runRedisOp<T>(op: () => Promise<T>): Promise<T> {
  const now = Date.now();

  if (circuitOpenUntil > 0) {
    if (now < circuitOpenUntil) {
      throw new Error("REDIS_CIRCUIT_OPEN");
    }
    // Cooldown expired: allow one probe request (half-open)
    if (isProbing) {
      throw new Error("REDIS_CIRCUIT_OPEN");
    }
    isProbing = true;
  }

  try {
    const result = await executeWithTimeout(op);
    // Success: reset breaker state
    consecutiveFailures = 0;
    circuitOpenUntil = 0;
    isProbing = false;
    return result;
  } catch (err) {
    isProbing = false;
    consecutiveFailures++;
    if (consecutiveFailures >= 3) {
      circuitOpenUntil = Date.now() + 30000;
    }
    const code = getErrorCode(err);
    console.warn("[Redis Error]", code);
    throw err;
  }
}

const rawRedis =
  redisUrl && redisToken
    ? new Redis({
        url: redisUrl,
        token: redisToken,
        retry: { retries: 0 },
      })
    : null;

export const redis = rawRedis
  ? new Proxy(rawRedis, {
      get(target, prop, receiver) {
        const orig = Reflect.get(target, prop, receiver);
        if (typeof orig === "function") {
          return (...args: any[]) => {
            return runRedisOp(() => orig.apply(target, args));
          };
        }
        return orig;
      },
    })
  : null;

// In-memory fallback cache for local dev when Upstash env vars are not set
const MEMORY_CACHE_MAX_ENTRIES = 500;
const memoryCache = new Map<string, { value: any; expiresAt: number }>();

export function prefixKey(key: string): string {
  const envPrefix = `${process.env.VERCEL_ENV ?? "local"}:`;
  return key.startsWith(envPrefix) ? key : `${envPrefix}${key}`;
}

/**
 * Retrieve cached check result from Upstash Redis (or memory fallback).
 * Key format: {env}:cache:{endpoint}:{normalizedName}
 */
export async function cacheGet<T>(
  endpoint: string,
  normalizedName: string
): Promise<T | null> {
  const key = prefixKey(`cache:${endpoint}:${normalizedName}`);

  if (redis) {
    try {
      const cached = await redis.get<T>(key);
      if (cached) return cached;
    } catch {
      // Failure is a cache miss, never throw
    }
  }

  // Memory fallback if Redis unavailable or missing env
  try {
    const item = memoryCache.get(key);
    if (item) {
      if (Date.now() < item.expiresAt) {
        return item.value as T;
      }
      memoryCache.delete(key);
    }
  } catch {
    // never throw
  }

  return null;
}

/**
 * Store check result in Upstash Redis (or memory fallback) with TTL.
 * Key format: {env}:cache:{endpoint}:{normalizedName}
 */
export async function cacheSet<T>(
  endpoint: string,
  normalizedName: string,
  data: T,
  ttlSeconds: number = 3600
): Promise<void> {
  const key = prefixKey(`cache:${endpoint}:${normalizedName}`);

  if (redis) {
    try {
      await redis.set(key, data, { ex: ttlSeconds });
      return;
    } catch {
      // Failure is a skipped write, never throw
    }
  }

  // Memory fallback
  try {
    const now = Date.now();
    memoryCache.forEach((entry, entryKey) => {
      if (now >= entry.expiresAt) {
        memoryCache.delete(entryKey);
      }
    });
    if (memoryCache.has(key)) {
      memoryCache.delete(key);
    }
    memoryCache.set(key, {
      value: data,
      expiresAt: now + ttlSeconds * 1000,
    });
    while (memoryCache.size > MEMORY_CACHE_MAX_ENTRIES) {
      const oldestKey = memoryCache.keys().next().value;
      if (oldestKey === undefined) break;
      memoryCache.delete(oldestKey);
    }
  } catch {
    // never throw
  }
}
