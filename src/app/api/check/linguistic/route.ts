import { NextRequest, NextResponse } from "next/server";
import { cacheGet, cacheSet, redis } from "@/lib/redis";
import { GoogleGenAI, Type } from "@google/genai";

export const runtime = "edge";

const TIMEOUT_MS = 5000;
const GLOBAL_DAILY_LIMIT = 500; // max gemini calls per day
const IP_HOURLY_LIMIT = 10; // max calls per IP per hour

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const name = searchParams.get("name");

  if (!name) {
    return NextResponse.json(
      {
        category: "linguistic",
        query: "",
        status: "unverified",
        confidence: 0,
        details: { findings: [] },
        disclaimer: "Not legal advice. Shown for informational risk screening only.",
        error: "Missing required query parameter 'name'",
      },
      { status: 400 }
    );
  }

  const normalizedName = name.toLowerCase().replace(/[^a-z0-9- ]/g, "");

  if (!normalizedName) {
    return NextResponse.json(
      {
        category: "linguistic",
        query: name,
        status: "unverified",
        confidence: 0,
        details: { findings: [] },
        disclaimer: "Not legal advice. Shown for informational risk screening only.",
        error: "Invalid query name after normalization",
      },
      { status: 400 }
    );
  }

  // 1. Check response cache
  const cachedData = await cacheGet<any>("linguistic", normalizedName);
  if (cachedData) {
    return NextResponse.json({ ...cachedData, cached: true });
  }

  // 2. Strict Rate Limiting (fail closed if Redis is unreachable)
  const ip = req.headers.get("x-forwarded-for") || "unknown";
  // Compute today's date in Pacific Time so the quota key rolls over at
  // midnight PT — matching Gemini's actual daily reset and the reset
  // timestamp shown to users via getNextMidnightPT() in errorTranslator.ts.
  const dateStr = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
  }).format(new Date()); // yields "YYYY-MM-DD" (en-CA locale uses ISO date format)
  const globalKey = `quota:linguistic:daily:${dateStr}`;
  const ipKey = `quota:linguistic:ip:${ip}`;

  try {
    if (!redis) {
      throw new Error("Upstash Redis client not initialized");
    }

    const [globalCount, ipCount] = await Promise.all([
      redis.incr(globalKey),
      redis.incr(ipKey)
    ]);

    if (globalCount === 1) await redis.expire(globalKey, 86400);
    if (ipCount === 1) await redis.expire(ipKey, 3600);

    if (globalCount > GLOBAL_DAILY_LIMIT) {
      throw new Error(`Global daily quota exceeded for linguistic checks (Key: ${globalKey})`);
    }
    if (ipCount > IP_HOURLY_LIMIT) {
      throw new Error("IP hourly rate limit exceeded");
    }
  } catch (err: any) {
    return NextResponse.json({
      category: "linguistic",
      query: normalizedName,
      status: "unverified",
      confidence: 0,
      cached: false,
      details: { findings: [] },
      disclaimer: "Not legal advice. Shown for informational risk screening only.",
      error: `Rate limit check failed or exceeded: ${err.message}`
    });
  }

  // 3. Call Gemini
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return NextResponse.json({
      category: "linguistic",
      query: normalizedName,
      status: "unverified",
      confidence: 0,
      cached: false,
      details: { findings: [] },
      disclaimer: "Not legal advice. Shown for informational risk screening only.",
      error: "Missing GEMINI_API_KEY environment variable"
    });
  }

  // TODO(TECH-DEBT): The prompt and response schema below are duplicated in 
  // src/lib/providers/index.ts for direct client-side BYOK calls. 
  // If this schema changes, it MUST be updated in both places to prevent BYOK users 
  // from getting a different structural result than shared-key users.
  const prompt = `Analyze the term "${normalizedName}" for offensive, vulgar, or heavily negative associations in Spanish, French, German, Mandarin, Hindi, and Arabic. Return "clear" if there are no concerns, or "flagged" if there are issues, along with the findings. Provide a confidence score from 0.0 to 1.0.`;

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      status: {
        type: Type.STRING,
        description: "Must be exactly 'clear' or 'flagged'",
      },
      confidence: {
        type: Type.NUMBER,
        description: "Confidence score from 0.0 to 1.0 about whether this is a genuine linguistic risk or clear",
      },
      findings: {
        type: Type.ARRAY,
        description: "List of concerns found. Empty array if status is 'clear'.",
        items: {
          type: Type.OBJECT,
          properties: {
            language: {
              type: Type.STRING,
              description: "The language where the concern was found",
            },
            concern: {
              type: Type.STRING,
              description: "Description of the offensive or negative meaning",
            },
            severity: {
              type: Type.STRING,
              description: "Must be exactly 'low', 'medium', or 'high'",
            },
          },
          required: ["language", "concern", "severity"],
        },
      },
    },
    required: ["status", "confidence", "findings"],
  };

  const ai = new GoogleGenAI({ apiKey });

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const result = await ai.models.generateContent({
      model: "gemini-2.0-flash-lite-001",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: responseSchema,
        temperature: 0,
      }
    });
    
    clearTimeout(timeoutId);

    const content = result.text;
    if (!content) {
       throw new Error("Empty response from Gemini");
    }
    
    // Log for test visibility
    if (process.env.NODE_ENV !== "production") {
      console.log(`[Gemini Raw Response for ${normalizedName}]:\n${content}`);
    }
    
    // Parse JSON
    let parsed: any;
    try {
      parsed = JSON.parse(content);
    } catch (parseError) {
      throw new Error("Failed to parse Gemini JSON response");
    }

    const isFlagged = parsed.status === "flagged" && parsed.findings && parsed.findings.length > 0;
    const finalStatus = isFlagged ? "flagged" : "clear";
    const confidence = parsed.confidence ?? 0.8;

    const responseBody = {
      category: "linguistic",
      query: normalizedName,
      status: finalStatus,
      confidence,
      cached: false,
      details: {
        findings: parsed.findings || []
      },
      disclaimer: "Not legal advice. Shown for informational risk screening only.",
      error: null
    };

    // Cache success response
    await cacheSet("linguistic", normalizedName, responseBody, 3600);
    return NextResponse.json(responseBody);

  } catch (err: any) {
    clearTimeout(timeoutId);
    return NextResponse.json({
      category: "linguistic",
      query: normalizedName,
      status: "unverified",
      confidence: 0,
      cached: false,
      details: { findings: [] },
      disclaimer: "Not legal advice. Shown for informational risk screening only.",
      error: err.name === "AbortError" ? `Timeout of ${TIMEOUT_MS}ms exceeded` : err.message
    });
  }
}
