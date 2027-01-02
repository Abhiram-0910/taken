import { callGemini, type LinguisticFinding } from '@/lib/linguistic';
import { callLinguisticLLM } from './llm';
import { buildLadder } from './rank';

export type ProviderName = 'openai' | 'anthropic' | 'grok' | 'openrouter' | 'gemini';

export interface ProviderMeta {
  label: string;
  placeholder: string;
  consoleName: string;
  experimental: boolean;
}

export const PROVIDER_META: Record<ProviderName, ProviderMeta> = {
  gemini: {
    label: 'Google Gemini',
    placeholder: 'AIza...',
    consoleName: 'Google AI Studio',
    experimental: false,
  },
  openrouter: {
    label: 'OpenRouter',
    placeholder: 'sk-or-v1-...',
    consoleName: 'OpenRouter',
    experimental: true,
  },
  anthropic: {
    label: 'Anthropic',
    placeholder: 'sk-ant-...',
    consoleName: 'the Anthropic Console',
    experimental: true,
  },
  openai: {
    label: 'OpenAI',
    placeholder: 'sk-...',
    consoleName: 'the OpenAI dashboard',
    experimental: true,
  },
  grok: {
    label: 'xAI Grok',
    placeholder: 'xai-...',
    consoleName: 'the xAI console',
    experimental: true,
  },
};

export const PROVIDER_BROWSER_OK: Record<ProviderName, boolean> = {
  openai: true,
  anthropic: true,
  grok: true,
  openrouter: true,
  gemini: true,
};

export interface ModelInfo {
  id: string;
  name: string;
  created?: number;
  promptPrice?: number;
  textOnly?: boolean;
}

export interface TrustReceiptInfo {
  timestamp: string;
  targetUrl: string;
  routing: 'Direct Client-Side' | 'Server-Proxy';
  httpStatus: number;
  responseTimeMs: number;
  provider: ProviderName;
}

export type FetchModelsErrorCode =
  | 'AUTH_FAILED'
  | 'QUOTA_EXHAUSTED'
  | 'UPSTREAM_ERROR'
  | 'NETWORK_OR_CORS'
  | 'TIMEOUT';

export interface FetchModelsResponse {
  models: ModelInfo[];
  error?: string;
  errorCode?: FetchModelsErrorCode;
  provider: ProviderName;
  receipt?: TrustReceiptInfo;
}

export interface LinguisticCheckResponse {
  category: 'linguistic';
  query: string;
  status: 'clear' | 'flagged';
  confidence: number;
  cached: boolean;
  details: { findings: LinguisticFinding[] };
  disclaimer: string;
  source?: 'byok' | 'server';
}

const FETCH_MODELS_TIMEOUT_MS = 8000;
const ERROR_LABELS: Record<FetchModelsErrorCode, string> = {
  AUTH_FAILED: 'Key rejected',
  QUOTA_EXHAUSTED: 'Quota used up',
  NETWORK_OR_CORS: 'Provider unreachable',
  TIMEOUT: 'Request timed out',
  UPSTREAM_ERROR: 'Provider error',
};

function mapHttpStatusToErrorCode(status: number, provider?: ProviderName): FetchModelsErrorCode {
  if (status === 400 && provider === 'grok') return 'AUTH_FAILED';
  if (status === 401 || status === 403) return 'AUTH_FAILED';
  if (status === 429) return 'QUOTA_EXHAUSTED';
  return 'UPSTREAM_ERROR';
}

function mapThrownToErrorCode(err: unknown, aborted: boolean): FetchModelsErrorCode {
  if (aborted) return 'TIMEOUT';
  if (typeof err === 'object' && err !== null) {
    const name = (err as { name?: unknown }).name;
    if (name === 'AbortError' || name === 'TimeoutError') return 'TIMEOUT';
    if (name === 'TypeError') return 'NETWORK_OR_CORS';
  }
  return err instanceof TypeError ? 'NETWORK_OR_CORS' : 'UPSTREAM_ERROR';
}

function buildErrorResult(
  provider: ProviderName,
  errorCode: FetchModelsErrorCode,
  receipt?: TrustReceiptInfo
): FetchModelsResponse {
  return {
    models: [],
    error: ERROR_LABELS[errorCode],
    errorCode,
    provider,
    ...(receipt ? { receipt } : {}),
  };
}

function parseTimestamp(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const ms = Date.parse(val);
    if (Number.isFinite(ms)) return Math.floor(ms / 1000);
  }
  return undefined;
}

function mapProviderModels(provider: ProviderName, data: unknown): ModelInfo[] | null {
  const root = data as Record<string, unknown> | null;
  if (provider === 'gemini') {
    if (!Array.isArray(root?.models)) return null;
    return root.models
      .filter(
        (m: Record<string, unknown>) =>
          Array.isArray(m?.supportedGenerationMethods) &&
          m.supportedGenerationMethods.includes('generateContent')
      )
      .map((m: Record<string, unknown>) => {
        const id = String(m?.name ?? '');
        const name = typeof m?.displayName === 'string' && m.displayName ? m.displayName : id;
        return { id, name };
      });
  }

  if (!Array.isArray(root?.data)) return null;
  return root.data.map((m: Record<string, unknown>) => {
    const id = String(m?.id ?? '');
    const display =
      provider === 'anthropic' ? m?.display_name : provider === 'openrouter' ? m?.name : undefined;
    const name = typeof display === 'string' && display ? display : id;
    const info: ModelInfo = { id, name };

    const created = parseTimestamp(provider === 'anthropic' ? m?.created_at : m?.created);
    if (created !== undefined) info.created = created;

    if (provider === 'openrouter') {
      const pricing = m?.pricing as Record<string, unknown> | undefined;
      if (pricing && pricing.prompt !== undefined && pricing.prompt !== null && pricing.prompt !== '') {
        const price = Number(pricing.prompt);
        if (Number.isFinite(price)) info.promptPrice = price;
      }
      const arch = m?.architecture as Record<string, unknown> | undefined;
      if (arch && Array.isArray(arch.output_modalities)) {
        info.textOnly =
          arch.output_modalities.length > 0 &&
          arch.output_modalities.every((mod) => mod === 'text');
      }
    }
    return info;
  });
}

type SafeGetResult =
  | { ok: true; data: unknown; receipt: TrustReceiptInfo }
  | { ok: false; response: FetchModelsResponse };

export class ProviderAdapter {
  static async fetchModels(provider: ProviderName, apiKey: string): Promise<FetchModelsResponse> {
    try {
      switch (provider) {
        case 'openai':
          return await this.fetchSingleEndpoint(
            'openai',
            '/api/proxy/openai/v1/models',
            { 'x-openai-key': apiKey },
            'Server-Proxy',
            'https://api.openai.com/v1/models (Proxied)'
          );
        case 'anthropic':
          return await this.fetchSingleEndpoint(
            'anthropic',
            'https://api.anthropic.com/v1/models',
            {
              'x-api-key': apiKey,
              'anthropic-version': '2023-06-01',
              'anthropic-dangerous-direct-browser-access': 'true',
            },
            'Direct Client-Side'
          );
        case 'grok':
          return await this.fetchSingleEndpoint(
            'grok',
            'https://api.x.ai/v1/models',
            { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
            'Direct Client-Side'
          );
        case 'openrouter':
          return await this.fetchOpenRouterModels(apiKey);
        case 'gemini':
          return await this.fetchSingleEndpoint(
            'gemini',
            'https://generativelanguage.googleapis.com/v1beta/models',
            { 'x-goog-api-key': apiKey },
            'Direct Client-Side'
          );
        default:
          return buildErrorResult(provider, 'UPSTREAM_ERROR');
      }
    } catch (err: unknown) {
      return buildErrorResult(provider, mapThrownToErrorCode(err, false));
    }
  }

  static async checkLinguistic(
    provider: ProviderName,
    apiKey: string,
    name: string,
    opts?: { ladder?: string[]; signal?: AbortSignal }
  ): Promise<LinguisticCheckResponse> {
    let result;
    if (provider === 'gemini') {
      result = await callGemini(apiKey, name);
    } else {
      let ladder = opts?.ladder;
      if (ladder === undefined) {
        const modelsRes = await this.fetchModels(provider, apiKey);
        if (modelsRes.errorCode) {
          const mapped =
            modelsRes.errorCode === 'NETWORK_OR_CORS' ? 'UPSTREAM_ERROR' : modelsRes.errorCode;
          throw new Error(mapped);
        }
        ladder = buildLadder(provider, modelsRes.models);
      }
      result = await callLinguisticLLM(provider, apiKey, ladder, name, opts?.signal);
    }

    if (!result.ok) throw new Error(result.errorCode);

    return {
      category: 'linguistic',
      query: name,
      status: result.value.status,
      confidence: result.value.confidence,
      cached: false,
      details: { findings: result.value.findings },
      disclaimer: 'Not legal advice. Shown for informational risk screening only.',
    };
  }

  private static sanitizeUrlForReceipt(urlStr: string): string {
    try {
      const isRelative = urlStr.startsWith('/');
      const url = new URL(urlStr, isRelative ? 'http://localhost' : undefined);
      url.search = '';
      return isRelative ? url.pathname : url.toString();
    } catch {
      return urlStr.split('?')[0];
    }
  }

  private static async executeGetJson(
    provider: ProviderName,
    targetUrl: string,
    headers: Record<string, string>,
    routing: TrustReceiptInfo['routing'],
    receiptTargetUrl?: string
  ): Promise<SafeGetResult> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), FETCH_MODELS_TIMEOUT_MS);
    const startTime = performance.now();

    let res: Response;
    try {
      res = await fetch(targetUrl, { method: 'GET', headers, signal: controller.signal });
    } catch (err: unknown) {
      clearTimeout(timeoutId);
      return {
        ok: false,
        response: buildErrorResult(provider, mapThrownToErrorCode(err, controller.signal.aborted)),
      };
    }

    const receipt: TrustReceiptInfo = {
      timestamp: new Date().toISOString(),
      targetUrl: receiptTargetUrl ?? this.sanitizeUrlForReceipt(targetUrl),
      routing,
      httpStatus: res.status,
      responseTimeMs: Math.round(performance.now() - startTime),
      provider,
    };

    if (!res.ok) {
      clearTimeout(timeoutId);
      return {
        ok: false,
        response: buildErrorResult(provider, mapHttpStatusToErrorCode(res.status, provider), receipt),
      };
    }

    try {
      const data: unknown = await res.json();
      return { ok: true, data, receipt };
    } catch (err: unknown) {
      const isTimeout =
        controller.signal.aborted ||
        (typeof err === 'object' && err !== null && (err as { name?: unknown }).name === 'AbortError');
      return {
        ok: false,
        response: buildErrorResult(provider, isTimeout ? 'TIMEOUT' : 'UPSTREAM_ERROR', receipt),
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  private static async fetchSingleEndpoint(
    provider: ProviderName,
    targetUrl: string,
    headers: Record<string, string>,
    routing: TrustReceiptInfo['routing'],
    receiptTargetUrl?: string
  ): Promise<FetchModelsResponse> {
    const outcome = await this.executeGetJson(
      provider,
      targetUrl,
      headers,
      routing,
      receiptTargetUrl
    );
    if (!outcome.ok) return outcome.response;
    const models = mapProviderModels(provider, outcome.data);
    return models
      ? { provider, models, receipt: outcome.receipt }
      : buildErrorResult(provider, 'UPSTREAM_ERROR', outcome.receipt);
  }

  private static async fetchOpenRouterModels(apiKey: string): Promise<FetchModelsResponse> {
    const headers: Record<string, string> = { Authorization: `Bearer ${apiKey}` };
    if (typeof window !== 'undefined') {
      headers['HTTP-Referer'] = window.location.origin;
      headers['X-Title'] = 'TAKEN';
    }
    // /api/v1/models is public; verify the key via /api/v1/key first.
    const keyCheck = await this.executeGetJson(
      'openrouter',
      'https://openrouter.ai/api/v1/key',
      headers,
      'Direct Client-Side'
    );
    if (!keyCheck.ok) return keyCheck.response;

    return this.fetchSingleEndpoint(
      'openrouter',
      'https://openrouter.ai/api/v1/models',
      headers,
      'Direct Client-Side'
    );
  }
}
