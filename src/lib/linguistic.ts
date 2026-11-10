export const LINGUISTIC_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
] as const;

export type LinguisticStatus = "clear" | "flagged";
export type LinguisticSeverity = "low" | "medium" | "high";

export interface LinguisticFinding {
  language: string;
  concern: string;
  severity: LinguisticSeverity;
}

export interface LinguisticValue {
  status: LinguisticStatus;
  confidence: number;
  findings: LinguisticFinding[];
}

export type ValidationResult =
  | { ok: true; value: LinguisticValue }
  | { ok: false };

export type LinguisticErrorCode =
  | "MODEL_UNAVAILABLE"
  | "AUTH_FAILED"
  | "QUOTA_EXHAUSTED"
  | "TIMEOUT"
  | "UPSTREAM_ERROR"
  | "AI_MALFORMED_OUTPUT";

export type CallGeminiResult =
  | { ok: true; value: LinguisticValue }
  | { ok: false; errorCode: LinguisticErrorCode };

export function buildLinguisticPrompt(name: string): string {
  return `Analyze the term "${name}" for offensive, vulgar, or heavily negative associations in Spanish, French, German, Mandarin, Hindi, and Arabic. Return "clear" if there are no concerns, or "flagged" if there are issues, along with the findings. List ONLY languages with an actual concern; omit languages with none. Provide a confidence score from 0.0 to 1.0.`;
}

export const buildPrompt = buildLinguisticPrompt;

export const responseSchema = {
  type: "OBJECT",
  properties: {
    status: {
      type: "STRING",
      enum: ["clear", "flagged"],
      description: "Must be exactly 'clear' or 'flagged'",
    },
    confidence: {
      type: "NUMBER",
      description: "Confidence score from 0.0 to 1.0 about whether this is a genuine linguistic risk or clear",
    },
    findings: {
      type: "ARRAY",
      description: "List of concerns found. Empty array if status is 'clear'.",
      items: {
        type: "OBJECT",
        properties: {
          language: {
            type: "STRING",
            description: "The language where the concern was found",
          },
          concern: {
            type: "STRING",
            description: "Description of the offensive or negative meaning",
          },
          severity: {
            type: "STRING",
            enum: ["low", "medium", "high"],
            description: "Must be exactly 'low', 'medium', or 'high'",
          },
        },
        required: ["language", "concern", "severity"],
      },
    },
  },
  required: ["status", "confidence", "findings"],
};

export function validateLinguistic(raw: unknown): ValidationResult {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false };
  }

  const r = raw as Record<string, unknown>;

  const status = r.status;
  if (status !== "clear" && status !== "flagged") {
    return { ok: false };
  }

  const confidence = r.confidence;
  if (
    typeof confidence !== "number" ||
    !Number.isFinite(confidence) ||
    confidence < 0 ||
    confidence > 1
  ) {
    return { ok: false };
  }

  const findings = r.findings;
  if (!Array.isArray(findings)) {
    return { ok: false };
  }

  const validatedFindings: LinguisticFinding[] = [];
  for (const item of findings) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      return { ok: false };
    }
    const finding = item as Record<string, unknown>;

    if (
      typeof finding.language !== "string" ||
      finding.language.trim().length === 0
    ) {
      return { ok: false };
    }

    if (
      typeof finding.concern !== "string" ||
      finding.concern.trim().length === 0
    ) {
      return { ok: false };
    }

    const severity = finding.severity;
    if (severity !== "low" && severity !== "medium" && severity !== "high") {
      return { ok: false };
    }

    validatedFindings.push({
      language: finding.language,
      concern: finding.concern,
      severity,
    });
  }

  if (status === "flagged" && validatedFindings.length < 1) {
    return { ok: false };
  }

  if (status === "clear" && validatedFindings.length !== 0) {
    return { ok: false };
  }

  return {
    ok: true,
    value: {
      status,
      confidence,
      findings: validatedFindings,
    },
  };
}

export async function callGemini(
  apiKey: string,
  name: string,
  options?: { models?: readonly string[] | string[] }
): Promise<CallGeminiResult> {
  const prompt = buildLinguisticPrompt(name);
  const body = JSON.stringify({
    contents: [
      {
        parts: [{ text: prompt }],
      },
    ],
    generationConfig: {
      temperature: 0,
      maxOutputTokens: 1024,
      responseMimeType: "application/json",
      responseSchema,
    },
  });

  const modelsToTry =
    options?.models && options.models.length > 0
      ? options.models
      : LINGUISTIC_MODELS;

  for (const model of modelsToTry) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body,
        signal: controller.signal,
      });
    } catch (fetchErr: any) {
      clearTimeout(timeoutId);
      if (fetchErr?.name === "AbortError" || controller.signal.aborted) {
        return { ok: false, errorCode: "TIMEOUT" };
      }
      return { ok: false, errorCode: "UPSTREAM_ERROR" };
    }

    if (res.status === 404) {
      // Move to next model ONLY on HTTP 404
      clearTimeout(timeoutId);
      continue;
    }

    if (res.status === 400 || res.status === 401 || res.status === 403) {
      clearTimeout(timeoutId);
      return { ok: false, errorCode: "AUTH_FAILED" };
    }

    if (res.status === 429) {
      clearTimeout(timeoutId);
      return { ok: false, errorCode: "QUOTA_EXHAUSTED" };
    }

    if (!res.ok) {
      clearTimeout(timeoutId);
      return { ok: false, errorCode: "UPSTREAM_ERROR" };
    }

    let data: any;
    try {
      data = await res.json();
    } catch (readErr: any) {
      clearTimeout(timeoutId);
      if (readErr?.name === "AbortError" || controller.signal.aborted) {
        return { ok: false, errorCode: "TIMEOUT" };
      }
      return { ok: false, errorCode: "AI_MALFORMED_OUTPUT" };
    } finally {
      clearTimeout(timeoutId);
    }

    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (typeof text !== "string" || text.trim().length === 0) {
      return { ok: false, errorCode: "AI_MALFORMED_OUTPUT" };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return { ok: false, errorCode: "AI_MALFORMED_OUTPUT" };
    }

    const validation = validateLinguistic(parsed);
    if (!validation.ok) {
      return { ok: false, errorCode: "AI_MALFORMED_OUTPUT" };
    }

    return { ok: true, value: validation.value };
  }

  // All models returned 404
  return { ok: false, errorCode: "MODEL_UNAVAILABLE" };
}
