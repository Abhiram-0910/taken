import {
  buildLinguisticPrompt,
  validateLinguistic,
  type CallGeminiResult,
  type LinguisticErrorCode,
} from '@/lib/linguistic';
import { COMPAT_PRESETS, type CompatPresetId } from './compat';
import type { ProviderName } from './index';

const PER_ATTEMPT_TIMEOUT_MS = 10_000;

const JSON_SUFFIX =
  'Respond with ONLY a JSON object, no markdown, exactly: {"status":"clear"|"flagged","confidence":0.0-1.0,"findings":[{"language":"","concern":"","severity":"low"|"medium"|"high"}]}. findings must be [] when status is clear.';

type NonGeminiProvider = Exclude<ProviderName, 'gemini'>;

interface ProviderRequestSpec {
  url: string;
  headers: Record<string, string>;
  body: string;
  extractText: (data: unknown) => unknown;
}

/**
 * Strip markdown code fences, slice from first `{` to last `}`, and JSON.parse safely.
 */
export function extractJson(text: string): { ok: true; value: unknown } | { ok: false } {
  const withoutFences = text.replace(/```(?:json)?/gi, '');
  const firstBrace = withoutFences.indexOf('{');
  const lastBrace = withoutFences.lastIndexOf('}');

  if (firstBrace === -1 || lastBrace === -1 || lastBrace < firstBrace) {
    return { ok: false };
  }

  const candidate = withoutFences.slice(firstBrace, lastBrace + 1);
  try {
    return { ok: true, value: JSON.parse(candidate) };
  } catch {
    return { ok: false };
  }
}

function buildRequestSpec(
  provider: NonGeminiProvider,
  apiKey: string,
  model: string,
  content: string,
  preset?: CompatPresetId
): ProviderRequestSpec | null {
  if (provider === 'openai') {
    return {
      url: '/api/proxy/openai/v1/chat/completions',
      headers: {
        'Content-Type': 'application/json',
        'x-openai-key': apiKey,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content }],
        max_completion_tokens: 2048,
      }),
      extractText: (data: unknown) =>
        (data as { choices?: Array<{ message?: { content?: unknown } }> })
          ?.choices?.[0]?.message?.content,
    };
  }

  if (provider === 'anthropic') {
    return {
      url: 'https://api.anthropic.com/v1/messages',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model,
        max_tokens: 1024,
        messages: [{ role: 'user', content }],
      }),
      extractText: (data: unknown) =>
        (data as { content?: Array<{ text?: unknown }> })?.content?.[0]?.text,
    };
  }

  if (provider === 'openrouter') {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    };
    if (typeof window !== 'undefined') {
      headers['HTTP-Referer'] = window.location.origin;
      headers['X-Title'] = 'TAKEN';
    }
    return {
      url: 'https://openrouter.ai/api/v1/chat/completions',
      headers,
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content }],
        max_tokens: 1024,
      }),
      extractText: (data: unknown) =>
        (data as { choices?: Array<{ message?: { content?: unknown } }> })
          ?.choices?.[0]?.message?.content,
    };
  }

  if (provider === 'compat') {
    const presetConfig =
      preset && Object.prototype.hasOwnProperty.call(COMPAT_PRESETS, preset)
        ? COMPAT_PRESETS[preset]
        : undefined;
    if (!presetConfig) {
      return null;
    }
    const isProxy = presetConfig.routing === 'proxy';
    return {
      url: isProxy
        ? `/api/proxy/compat/${presetConfig.id}/chat/completions`
        : `${presetConfig.baseUrl}/chat/completions`,
      headers: isProxy
        ? {
            'Content-Type': 'application/json',
            'x-compat-key': apiKey,
          }
        : {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content }],
        max_tokens: 1024,
      }),
      extractText: (data: unknown) =>
        (data as { choices?: Array<{ message?: { content?: unknown } }> })
          ?.choices?.[0]?.message?.content,
    };
  }

  // grok (xAI)
  return {
    url: 'https://api.x.ai/v1/chat/completions',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content }],
      max_tokens: 1024,
    }),
    extractText: (data: unknown) =>
      (data as { choices?: Array<{ message?: { content?: unknown } }> })
        ?.choices?.[0]?.message?.content,
  };
}

function isAbortError(err: unknown, controller: AbortController): boolean {
  if (controller.signal.aborted) {
    return true;
  }
  if (typeof err === 'object' && err !== null) {
    const name = (err as { name?: unknown }).name;
    return name === 'AbortError' || name === 'TimeoutError';
  }
  return false;
}

function mapHttpFailure(status: number): LinguisticErrorCode {
  if (status === 401 || status === 403) {
    return 'AUTH_FAILED';
  }
  if (status === 402 || status === 429) {
    return 'QUOTA_EXHAUSTED';
  }
  return 'UPSTREAM_ERROR';
}

async function runSingleAttempt(
  provider: NonGeminiProvider,
  apiKey: string,
  model: string,
  content: string,
  externalSignal?: AbortSignal,
  preset?: CompatPresetId
): Promise<CallGeminiResult | 'TRY_NEXT_MODEL'> {
  if (externalSignal?.aborted) {
    return { ok: false, errorCode: 'TIMEOUT' };
  }

  const spec = buildRequestSpec(provider, apiKey, model, content, preset);
  if (!spec) {
    return { ok: false, errorCode: 'UPSTREAM_ERROR' };
  }
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), PER_ATTEMPT_TIMEOUT_MS);
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

  const cleanupSignals = () => {
    clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  };

  let res: Response;
  try {
    res = await fetch(spec.url, {
      method: 'POST',
      headers: spec.headers,
      body: spec.body,
      signal: controller.signal,
    });
  } catch (err: unknown) {
    cleanupSignals();
    if (isAbortError(err, controller)) {
      return { ok: false, errorCode: 'TIMEOUT' };
    }
    return { ok: false, errorCode: 'UPSTREAM_ERROR' };
  }

  if (res.status === 404) {
    cleanupSignals();
    return 'TRY_NEXT_MODEL';
  }

  if (!res.ok) {
    cleanupSignals();
    return { ok: false, errorCode: mapHttpFailure(res.status) };
  }

  let data: unknown;
  try {
    data = await res.json();
  } catch (err: unknown) {
    if (isAbortError(err, controller)) {
      return { ok: false, errorCode: 'TIMEOUT' };
    }
    return { ok: false, errorCode: 'AI_MALFORMED_OUTPUT' };
  } finally {
    cleanupSignals();
  }

  const rawText = spec.extractText(data);
  if (typeof rawText !== 'string' || rawText.trim().length === 0) {
    return { ok: false, errorCode: 'AI_MALFORMED_OUTPUT' };
  }

  const extracted = extractJson(rawText);
  if (!extracted.ok) {
    return { ok: false, errorCode: 'AI_MALFORMED_OUTPUT' };
  }

  const validation = validateLinguistic(extracted.value);
  if (!validation.ok) {
    return { ok: false, errorCode: 'AI_MALFORMED_OUTPUT' };
  }

  return { ok: true, value: validation.value };
}

/**
 * Execute a linguistic check across a ranked model ladder for non-Gemini BYOK providers.
 */
export async function callLinguisticLLM(
  provider: NonGeminiProvider,
  apiKey: string,
  ladder: readonly string[],
  name: string,
  signal?: AbortSignal,
  preset?: CompatPresetId
): Promise<CallGeminiResult> {
  const content = `${buildLinguisticPrompt(name)}\n\n${JSON_SUFFIX}`;

  for (const model of ladder) {
    const attemptResult = await runSingleAttempt(provider, apiKey, model, content, signal, preset);
    if (attemptResult === 'TRY_NEXT_MODEL') {
      continue;
    }
    return attemptResult;
  }

  return { ok: false, errorCode: 'MODEL_UNAVAILABLE' };
}
