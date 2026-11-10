import { useState, useCallback, useRef, useEffect } from 'react';
import { useBYOK } from '@/components/BYOKContext';
import { ProviderAdapter } from '@/lib/providers';

export type Category = 'domains' | 'social' | 'appstore' | 'playstore' | 'github' | 'linguistic' | 'trademark';

export interface CheckResponseData {
  category: string;
  status: 'available' | 'taken' | 'unverified' | 'clear' | 'flagged' | 'manual_check_required';
  confidence: number | null;
  cached?: boolean;
  details?: Record<string, unknown>;
  error?: string | null;
  errorCode?: string;
  resetAt?: string;
  source?: 'byok' | 'server';
}

export type EndpointState = {
  status: 'idle' | 'loading' | 'resolved' | 'error';
  data: any | null;
  error: string | null;
  retry?: () => void;
};

export type OrchestrationState = Record<Category, EndpointState>;

const initialState: OrchestrationState = {
  domains: { status: 'idle', data: null, error: null },
  social: { status: 'idle', data: null, error: null },
  appstore: { status: 'idle', data: null, error: null },
  playstore: { status: 'idle', data: null, error: null },
  github: { status: 'idle', data: null, error: null },
  linguistic: { status: 'idle', data: null, error: null },
  trademark: { status: 'idle', data: null, error: null },
};

export function useCheckAvailability() {
  const [results, setResults] = useState<OrchestrationState>(initialState);
  const [isChecking, setIsChecking] = useState(false);
  const [currentQuery, setCurrentQuery] = useState('');
  const currentQueryRef = useRef('');
  
  const { config } = useBYOK();
  const checkCategoryRef = useRef<(category: Category, name: string) => Promise<void>>(async () => {});

  useEffect(() => {
    currentQueryRef.current = currentQuery;
  }, [currentQuery]);

  const checkCategory = useCallback(async (category: Category, name: string) => {
    setResults(prev => ({
      ...prev,
      [category]: {
        status: 'loading',
        data: null,
        error: null,
        retry: () => {
          void checkCategoryRef.current(category, currentQueryRef.current);
        }
      }
    }));

    const isByok = category === 'linguistic' && Boolean(config.gemini.enabled && config.gemini.key);

    try {
      let data: CheckResponseData | null = null;
      
      if (isByok) {
        data = await ProviderAdapter.checkLinguistic('gemini', config.gemini.key, name);
        if (data) {
          data.source = 'byok';
        }
      } else {
        const res = await fetch(`/api/check/${category}?name=${encodeURIComponent(name)}`);
        try {
          data = (await res.json()) as CheckResponseData;
        } catch {
          data = null;
        }

        if (!res.ok || !data || !data.status) {
          const errObj = new Error(data?.error || `HTTP ${res.status} or invalid JSON`);
          Object.assign(errObj, { responseData: data, httpStatus: res.status });
          throw errObj;
        }
      }

      setResults(prev => ({
        ...prev,
        [category]: {
          status: 'resolved',
          data,
          error: null,
          retry: () => {
            void checkCategoryRef.current(category, currentQueryRef.current);
          }
        }
      }));
    } catch (err: any) {
      const responseData = (err?.responseData as CheckResponseData | undefined);
      const syntheticData: CheckResponseData = {
        category,
        status: responseData?.status || 'unverified',
        confidence: responseData?.confidence ?? 0,
        details: responseData?.details || {},
        error: responseData?.error || (err instanceof Error ? err.message : 'Fetch failed'),
        errorCode: responseData?.errorCode,
        resetAt: responseData?.resetAt,
        source: isByok ? 'byok' : undefined,
      };
      
      setResults(prev => ({
        ...prev,
        [category]: {
          status: 'error',
          data: syntheticData,
          error: syntheticData.error || 'Fetch failed',
          retry: () => {
            void checkCategoryRef.current(category, currentQueryRef.current);
          }
        }
      }));
    }
  }, [config]);

  useEffect(() => {
    checkCategoryRef.current = checkCategory;
  }, [checkCategory]);

  const check = useCallback(async (name: string) => {
    currentQueryRef.current = name;
    setIsChecking(true);
    setCurrentQuery(name);
    
    // Reset to loading state for all
    const loadingState = (Object.keys(initialState) as Category[]).reduce((acc, cat) => {
      acc[cat] = {
        status: 'loading',
        data: null,
        error: null,
        retry: () => {
          void checkCategoryRef.current(cat, name);
        }
      };
      return acc;
    }, {} as OrchestrationState);
    
    setResults(loadingState);

    const categories: Category[] = ['domains', 'social', 'appstore', 'playstore', 'github', 'linguistic', 'trademark'];
    const promises = categories.map((cat) => checkCategory(cat, name));

    await Promise.allSettled(promises);
    setIsChecking(false);
  }, [checkCategory]);

  return { results, check, isChecking, currentQuery };
}
