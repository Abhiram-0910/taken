import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { redis } from "@/lib/redis";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    return NextResponse.json({ ok: false }, { status: 503 });
  }

  const authHeader = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${cronSecret}`;
  const authBuf = Buffer.from(authHeader, "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");

  if (
    authBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(authBuf, expectedBuf)
  ) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  if (!redis) {
    console.error("[Keepalive] Redis client unavailable");
    return NextResponse.json({ ok: false }, { status: 500 });
  }

  const key = `keepalive:${process.env.VERCEL_ENV ?? "local"}`;
  try {
    await redis.set(key, Date.now(), { ex: 604800 });
    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    console.error(
      "[Keepalive] Redis write failed:",
      err instanceof Error ? err.name : "unknown"
    );
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
