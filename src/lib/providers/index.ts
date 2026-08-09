export type ProviderName = 'openai' | 'anthropic' | 'grok' | 'openrouter' | 'gemini';

export interface ModelInfo {
  id: string;
  name: string;
}

export interface TrustReceiptInfo {
  timestamp: string;
  targetUrl: string;
  routing: 'Direct Client-Side' | 'Server-Proxy';
  httpStatus: number;
  responseTimeMs: number;
  provider: ProviderName;
}

export interface FetchModelsResponse {
  models: ModelInfo[];
  error?: string;
  provider: ProviderName;
  receipt?: TrustReceiptInfo;
}

export class ProviderAdapter {
  /**
   * Fetches the live list of models for a provider using the user's BYOK.
   */
  static async fetchModels(provider: ProviderName, apiKey: string): Promise<FetchModelsResponse> {
    try {
      switch (provider) {
        case 'openai':
          return await this.fetchOpenAIModels(apiKey);
        case 'anthropic':
          return await this.fetchAnthropicModels(apiKey);
        case 'grok':
          return await this.fetchGrokModels(apiKey);
        case 'openrouter':
          return await this.fetchOpenRouterModels(apiKey);
        case 'gemini':
          return await this.fetchGeminiModels(apiKey);
        default:
          throw new Error(`Unsupported provider: ${provider}`);
      }
    } catch (err: any) {
      // In case of a hard network error where fetch itself throws (like CORS block)
      return { models: [], error: err.message || 'Failed to fetch models', provider };
    }
  }

  /**
   * Performs a linguistic check using the provided BYOK API key.
   */
  static async checkLinguistic(provider: ProviderName, apiKey: string, name: string): Promise<any> {
    if (provider !== 'gemini') {
      throw new Error(`Linguistic checks are currently only supported for Gemini.`);
    }
    
    // TODO(TECH-DEBT): The prompt and response schema below are duplicated from 
    // src/app/api/check/linguistic/route.ts to bypass the server for BYOK calls. 
    // If the main schema changes, it MUST be updated here to prevent BYOK users 
    // from getting a different structural result.
    
    // Direct Client-Side Call to Gemini for Linguistic Check
    const prompt = `Analyze the term "${name}" for offensive, vulgar, or heavily negative associations in Spanish, French, German, Mandarin, Hindi, and Arabic. Return "clear" if there are no concerns, or "flagged" if there are issues, along with the findings. Provide a confidence score from 0.0 to 1.0.`;

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash-lite-001:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: "application/json",
            responseSchema: {
              type: "OBJECT",
              properties: {
                status: { type: "STRING", description: "Must be exactly 'clear' or 'flagged'" },
                confidence: { type: "NUMBER", description: "Confidence score from 0.0 to 1.0" },
                findings: {
                  type: "ARRAY",
                  items: {
                    type: "OBJECT",
                    properties: {
                      language: { type: "STRING" },
                      concern: { type: "STRING" },
                      severity: { type: "STRING", description: "Must be exactly 'low', 'medium', or 'high'" }
                    },
                    required: ["language", "concern", "severity"]
                  }
                }
              },
              required: ["status", "confidence", "findings"]
            }
          }
        })
      }
    );

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error?.message || `Gemini API error ${res.status}`);
    }

    const data = await res.json();
    const resultText = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!resultText) throw new Error("AI_MALFORMED_OUTPUT: No valid text returned");

    let parsed;
    try {
      parsed = JSON.parse(resultText);
    } catch {
      throw new Error("AI_MALFORMED_OUTPUT: Response is not valid JSON");
    }

    return {
      category: "linguistic",
      query: name,
      status: parsed.status,
      confidence: parsed.confidence,
      cached: false,
      details: { findings: parsed.findings || [] },
      disclaimer: "Not legal advice. Shown for informational risk screening only."
    };
  }

  /**
   * Defensive sanitization: strips all query parameters from URLs before
   * exposing them in the Trust UI, ensuring no keys are accidentally leaked
   * if we ever switch from header-based auth to query-param auth.
   */
  private static sanitizeUrlForReceipt(urlStr: string): string {
    try {
      // If it's a relative URL (like our proxy), dummy base it
      const isRelative = urlStr.startsWith('/');
      const url = new URL(urlStr, isRelative ? 'http://localhost' : undefined);
      // Strip all search params to be absolutely safe
      url.search = '';
      return isRelative ? url.pathname : url.toString();
    } catch (e) {
      return urlStr.split('?')[0]; // fallback crude split
    }
  }

  // --- OpenAI (Server Proxy) ---
  private static async fetchOpenAIModels(apiKey: string): Promise<FetchModelsResponse> {
    const startTime = performance.now();
    const targetUrl = '/api/proxy/openai/v1/models';
    const res = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        'x-openai-key': apiKey
      }
    });
    const endTime = performance.now();
    
    const receipt: TrustReceiptInfo = {
      timestamp: new Date().toISOString(),
      targetUrl: 'https://api.openai.com/v1/models (Proxied)', // Hardcoded display for proxy
      routing: 'Server-Proxy',
      httpStatus: res.status,
      responseTimeMs: Math.round(endTime - startTime),
      provider: 'openai'
    };

    if (!res.ok) {
      // Try to parse error body if possible, fallback to status text
      let errorMsg = `[API Error ${res.status}] OpenAI API error: ${res.statusText}`;
      try {
         const errData = await res.json();
         if (errData.error?.message) errorMsg = `[API Error ${res.status}] ${errData.error.message}`;
      } catch (e) {}
      
      return { models: [], error: errorMsg, provider: 'openai', receipt };
    }

    const data = await res.json();
    return {
      provider: 'openai',
      models: data.data.map((m: any) => ({ id: m.id, name: m.id })),
      receipt
    };
  }

  // --- Anthropic (Direct Client-Side) ---
  private static async fetchAnthropicModels(apiKey: string): Promise<FetchModelsResponse> {
    const startTime = performance.now();
    const targetUrl = 'https://api.anthropic.com/v1/models';
    const res = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      }
    });
    const endTime = performance.now();

    const receipt: TrustReceiptInfo = {
      timestamp: new Date().toISOString(),
      targetUrl: this.sanitizeUrlForReceipt(targetUrl),
      routing: 'Direct Client-Side',
      httpStatus: res.status,
      responseTimeMs: Math.round(endTime - startTime),
      provider: 'anthropic'
    };

    if (!res.ok) {
      let errorMsg = `[API Error ${res.status}] Anthropic API error: ${res.statusText}`;
      try {
         const errData = await res.json();
         if (errData.error?.message) errorMsg = `[API Error ${res.status}] ${errData.error.message}`;
      } catch (e) {}
      return { models: [], error: errorMsg, provider: 'anthropic', receipt };
    }
    const data = await res.json();
    return {
      provider: 'anthropic',
      models: data.data.map((m: any) => ({ id: m.id, name: m.display_name || m.id })),
      receipt
    };
  }

  // --- Grok (xAI) (Direct Client-Side) ---
  private static async fetchGrokModels(apiKey: string): Promise<FetchModelsResponse> {
    const startTime = performance.now();
    const targetUrl = 'https://api.x.ai/v1/models';
    const res = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      }
    });
    const endTime = performance.now();

    const receipt: TrustReceiptInfo = {
      timestamp: new Date().toISOString(),
      targetUrl: this.sanitizeUrlForReceipt(targetUrl),
      routing: 'Direct Client-Side',
      httpStatus: res.status,
      responseTimeMs: Math.round(endTime - startTime),
      provider: 'grok'
    };

    if (!res.ok) {
      let errorMsg = `[API Error ${res.status}] Grok API error: ${res.statusText}`;
      try {
         const errData = await res.json();
         if (errData.error) errorMsg = `[API Error ${res.status}] ${errData.error}`;
      } catch (e) {}
      return { models: [], error: errorMsg, provider: 'grok', receipt };
    }
    const data = await res.json();
    return {
      provider: 'grok',
      models: data.data.map((m: any) => ({ id: m.id, name: m.id })),
      receipt
    };
  }

  // --- OpenRouter (Direct Client-Side) ---
  private static async fetchOpenRouterModels(apiKey: string): Promise<FetchModelsResponse> {
    const headers: Record<string, string> = {
      'Authorization': `Bearer ${apiKey}`
    };
    if (typeof window !== 'undefined') {
      headers['HTTP-Referer'] = window.location.origin;
      headers['X-Title'] = 'TAKEN';
    }

    const startTime = performance.now();
    const targetUrl = 'https://openrouter.ai/api/v1/models';
    const res = await fetch(targetUrl, {
      method: 'GET',
      headers
    });
    const endTime = performance.now();

    const receipt: TrustReceiptInfo = {
      timestamp: new Date().toISOString(),
      targetUrl: this.sanitizeUrlForReceipt(targetUrl),
      routing: 'Direct Client-Side',
      httpStatus: res.status,
      responseTimeMs: Math.round(endTime - startTime),
      provider: 'openrouter'
    };

    if (!res.ok) {
      let errorMsg = `[API Error ${res.status}] OpenRouter API error: ${res.statusText}`;
      try {
         const errData = await res.json();
         if (errData.error?.message) errorMsg = `[API Error ${res.status}] ${errData.error.message}`;
      } catch (e) {}
      return { models: [], error: errorMsg, provider: 'openrouter', receipt };
    }
    const data = await res.json();
    return {
      provider: 'openrouter',
      models: data.data.map((m: any) => ({ id: m.id, name: m.name || m.id })),
      receipt
    };
  }

  // --- Gemini (Direct Client-Side) ---
  private static async fetchGeminiModels(apiKey: string): Promise<FetchModelsResponse> {
    const startTime = performance.now();
    const targetUrl = `https://generativelanguage.googleapis.com/v1beta/models`;
    const res = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        'x-goog-api-key': apiKey
      }
    });
    const endTime = performance.now();

    const receipt: TrustReceiptInfo = {
      timestamp: new Date().toISOString(),
      targetUrl: this.sanitizeUrlForReceipt(targetUrl),
      routing: 'Direct Client-Side',
      httpStatus: res.status,
      responseTimeMs: Math.round(endTime - startTime),
      provider: 'gemini'
    };

    if (!res.ok) {
      let errorMsg = `[API Error ${res.status}] Gemini API error: ${res.statusText}`;
      try {
         const errData = await res.json();
         if (errData.error?.message) errorMsg = `[API Error ${res.status}] ${errData.error.message}`;
      } catch (e) {}
      return { models: [], error: errorMsg, provider: 'gemini', receipt };
    }
    const data = await res.json();
    return {
      provider: 'gemini',
      models: data.models
        .filter((m: any) => m.supportedGenerationMethods?.includes('generateContent'))
        .map((m: any) => ({ 
          id: m.name, 
          name: m.displayName || m.name 
        })),
      receipt
    };
  }
}
