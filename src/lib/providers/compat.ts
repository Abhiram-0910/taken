export type CompatPresetId = 'aicredits' | 'groq' | 'together' | 'mistral' | 'deepseek';

export interface CompatPreset {
  id: CompatPresetId;
  label: string;
  baseUrl: string;
  consoleName: string;
  placeholder: string;
  authCheckPath?: string;
  routing: 'direct' | 'proxy';
  verifyByChat?: boolean;
}

export const COMPAT_PRESETS: Record<CompatPresetId, CompatPreset> = {
  aicredits: {
    id: 'aicredits',
    label: 'AI Credits',
    baseUrl: 'https://api.aicredits.in/v1',
    consoleName: 'the AI Credits dashboard',
    placeholder: 'sk-live-...',
    authCheckPath: '/credits',
    routing: 'direct',
  },
  groq: {
    id: 'groq',
    label: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    consoleName: 'the Groq console',
    placeholder: 'gsk_...',
    routing: 'direct',
  },
  together: {
    id: 'together',
    label: 'Together AI',
    baseUrl: 'https://api.together.xyz/v1',
    consoleName: 'the Together AI dashboard',
    placeholder: '...',
    routing: 'direct',
  },
  mistral: {
    id: 'mistral',
    label: 'Mistral',
    baseUrl: 'https://api.mistral.ai/v1',
    consoleName: 'the Mistral console',
    placeholder: '...',
    routing: 'direct',
  },
  deepseek: {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    consoleName: 'the DeepSeek platform',
    placeholder: 'sk-...',
    routing: 'direct',
  },
};
