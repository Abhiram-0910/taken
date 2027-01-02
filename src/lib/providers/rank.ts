import type { ModelInfo, ProviderName } from './index';

export type ModelTier = 'small' | 'mid' | 'large';

export interface ModelClassification {
  usable: boolean;
  tier: ModelTier;
}

const EXCLUDED_KEYWORDS = [
  'embed',
  'tts',
  'whisper',
  'audio',
  'realtime',
  'transcribe',
  'image',
  'dall-e',
  'moderation',
  'search',
  'codex',
  'rerank',
  'guard',
  'davinci',
  'babbage',
] as const;

const OPENROUTER_VENDOR_PREFIXES = [
  'openai/',
  'anthropic/',
  'google/',
  'meta-llama/',
  'mistralai/',
  'deepseek/',
  'qwen/',
  'x-ai/',
] as const;

const SMALL_TOKEN_RE = /(?:^|[^a-z])(nano|mini|lite|flash|haiku|small)(?:$|[^a-z])/;
const SMALL_SIZE_RE = /(?:^|[^0-9a-z])(7b|8b)(?:$|[^0-9a-z])/;
const LARGE_TOKEN_RE = /(?:^|[^a-z])(opus|ultra)(?:$|[^a-z])/;
const O_SERIES_RE = /^o[1-9](?:$|[-_.:])/;

/**
 * Strip leading provider/model namespace prefixes (e.g. "openai/", "models/")
 * so prefix-anchored checks like o-series detection work across providers.
 */
function stripNamespacePrefix(modelId: string): string {
  const lower = modelId.toLowerCase();
  const slashIdx = lower.lastIndexOf('/');
  return slashIdx >= 0 ? lower.slice(slashIdx + 1) : lower;
}

/**
 * Classify a model id for linguistic suitability and tier.
 */
export function classify(provider: ProviderName, modelId: string): ModelClassification {
  const lower = modelId.toLowerCase();

  if (provider === 'openrouter' || (provider === 'compat' && lower.includes('/'))) {
    const hasAllowedVendor = OPENROUTER_VENDOR_PREFIXES.some((prefix) =>
      lower.startsWith(prefix)
    );
    if (!hasAllowedVendor) {
      return { usable: false, tier: 'mid' };
    }
  }

  for (const kw of EXCLUDED_KEYWORDS) {
    if (lower.includes(kw)) {
      return { usable: false, tier: 'mid' };
    }
  }

  const bare = stripNamespacePrefix(lower);
  const isLarge =
    LARGE_TOKEN_RE.test(lower) ||
    lower.includes('-pro') ||
    O_SERIES_RE.test(bare);

  if (isLarge) {
    return { usable: true, tier: 'large' };
  }

  const isSmall = SMALL_TOKEN_RE.test(lower) || SMALL_SIZE_RE.test(lower);
  if (isSmall) {
    return { usable: true, tier: 'small' };
  }

  return { usable: true, tier: 'mid' };
}

interface ParsedVersion {
  versions: number[];
  dateStamp: number;
}

/**
 * Extract version numbers (ignoring 8-digit YYYYMMDD and YYYY-MM-DD dates)
 * plus an optional numeric dateStamp for tie-breaking.
 */
function parseModelVersion(modelId: string): ParsedVersion {
  let dateStamp = 0;
  let cleaned = stripNamespacePrefix(modelId);

  cleaned = cleaned.replace(/\b(20\d{2})-(\d{2})-(\d{2})\b/g, (_, y, m, d) => {
    const val = Number(`${y}${m}${d}`);
    if (val > dateStamp) dateStamp = val;
    return ' ';
  });

  cleaned = cleaned.replace(/\b(20\d{6})\b/g, (_, full) => {
    const val = Number(full);
    if (val > dateStamp) dateStamp = val;
    return ' ';
  });

  // Strip parameter counts like 7b, 8b, 70b so they do not masquerade as versions
  cleaned = cleaned.replace(/\b\d+b\b/g, ' ');

  const matches = cleaned.match(/\d+/g) ?? [];
  const versions = matches
    .map((n) => Number(n))
    .filter((n) => Number.isFinite(n) && n < 10000);

  return { versions, dateStamp };
}

function compareNewestFirst(a: ModelInfo, b: ModelInfo): number {
  const aHasCreated = typeof a.created === 'number' && Number.isFinite(a.created);
  const bHasCreated = typeof b.created === 'number' && Number.isFinite(b.created);

  if (aHasCreated && bHasCreated && a.created !== b.created) {
    return (b.created as number) - (a.created as number);
  }

  const va = parseModelVersion(a.id);
  const vb = parseModelVersion(b.id);
  const maxLen = Math.max(va.versions.length, vb.versions.length);

  for (let i = 0; i < maxLen; i++) {
    const numA = va.versions[i] ?? 0;
    const numB = vb.versions[i] ?? 0;
    if (numA !== numB) {
      return numB - numA;
    }
  }

  if (va.dateStamp !== vb.dateStamp) {
    return vb.dateStamp - va.dateStamp;
  }

  if (aHasCreated !== bHasCreated) {
    return aHasCreated ? -1 : 1;
  }

  return a.id.localeCompare(b.id);
}

function compareOpenRouterSmall(a: ModelInfo, b: ModelInfo): number {
  const aHasPrice = typeof a.promptPrice === 'number' && Number.isFinite(a.promptPrice);
  const bHasPrice = typeof b.promptPrice === 'number' && Number.isFinite(b.promptPrice);

  if (aHasPrice && bHasPrice && a.promptPrice !== b.promptPrice) {
    return (a.promptPrice as number) - (b.promptPrice as number);
  }
  if (aHasPrice !== bHasPrice) {
    return aHasPrice ? -1 : 1;
  }

  return compareNewestFirst(a, b);
}

/**
 * Build an ordered fallback ladder of up to 2 model IDs to try for linguistic checks.
 * Prefers small, then mid, and only falls back to large if no small/mid models exist.
 */
export function buildLadder(provider: ProviderName, models: readonly ModelInfo[]): string[] {
  const small: ModelInfo[] = [];
  const mid: ModelInfo[] = [];
  const large: ModelInfo[] = [];
  const isMarket = provider === 'openrouter' || provider === 'compat';

  for (const model of models) {
    if (isMarket && model.textOnly === false) {
      continue;
    }
    const { usable, tier } = classify(provider, model.id);
    if (!usable) {
      continue;
    }
    if (tier === 'small') {
      small.push(model);
    } else if (tier === 'mid') {
      mid.push(model);
    } else {
      large.push(model);
    }
  }

  small.sort(isMarket ? compareOpenRouterSmall : compareNewestFirst);
  if (small.length >= 2) {
    return small.slice(0, 2).map((m) => m.id);
  }

  mid.sort(compareNewestFirst);
  const primaryPool = [...small, ...mid];
  if (primaryPool.length > 0) {
    return primaryPool.slice(0, 2).map((m) => m.id);
  }

  large.sort(compareNewestFirst);
  return large.slice(0, 2).map((m) => m.id);
}
