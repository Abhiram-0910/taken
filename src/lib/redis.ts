import { Redis } from "@upstash/redis";

const redisUrl = process.env.UPSTASH_REDIS_REST_URL;
const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;

export const redis =
  redisUrl && redisToken
    ? new Redis({
        url: redisUrl,
        token: redisToken,
      })
    : null;

// In-memory fallback cache for local dev when Upstash env vars are not set
const memoryCache = new Map<string, { value: any; expiresAt: number }>();

/**
 * Retrieve cached check result from Upstash Redis (or memory fallback).
 * Key format: cache:{endpoint}:{normalizedName}
 */
export async function cacheGet<T>(
  endpoint: string,
  normalizedName: string
): Promise<T | null> {
  const key = `cache:${endpoint}:${normalizedName}`;

  if (redis) {
    try {
      const cached = await redis.get<T>(key);
      if (cached) return cached;
    } catch (error) {
      console.warn("[Redis Cache Get Error]", key, ":", error);
    }
  }

  // Memory fallback if Redis unavailable or missing env
  const item = memoryCache.get(key);
  if (item) {
    if (Date.now() < item.expiresAt) {
      return item.value as T;
    }
    memoryCache.delete(key);
  }

  return null;
}

/**
 * Store check result in Upstash Redis (or memory fallback) with TTL.
 * Key format: cache:{endpoint}:{normalizedName}
 */
export async function cacheSet<T>(
  endpoint: string,
  normalizedName: string,
  data: T,
  ttlSeconds: number = 3600
): Promise<void> {
  const key = `cache:${endpoint}:${normalizedName}`;

  if (redis) {
    try {
      await redis.set(key, data, { ex: ttlSeconds });
      return;
    } catch (error) {
      console.warn("[Redis Cache Set Error]", key, ":", error);
    }
  }

  // Memory fallback
  memoryCache.set(key, {
    value: data,
    expiresAt: Date.now() + ttlSeconds * 1000,
  });
}
