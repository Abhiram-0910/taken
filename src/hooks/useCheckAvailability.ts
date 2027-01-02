import { useState, useCallback, useRef, useEffect } from 'react';
import { useBYOK, type BYOKState } from '@/components/BYOKContext';
import { ProviderAdapter, type ProviderName } from '@/lib/providers';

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
  byokProvider?: ProviderName;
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
  const searchIdRef = useRef(0);
  const inFlightNameRef = useRef<string | null>(null);
  const searchAbortControllerRef = useRef<AbortController | null>(null);
  const checkCategoryRef = useRef<
    (category: Category, name: string, searchId: number, searchSignal?: AbortSignal) => Promise<void>
  >(async () => {});

  useEffect(() => {
    currentQueryRef.current = currentQuery;
  }, [currentQuery]);

  useEffect(() => {
    return () => {
      searchAbortControllerRef.current?.abort();
    };
  }, []);

  const checkCategory = useCallback(
    async (category: Category, name: string, searchId: number, searchSignal?: AbortSignal) => {
      if (searchId !== searchIdRef.current || searchSignal?.aborted) {
        return;
      }

      const makeRetry = () => () => {
        void checkCategoryRef.current(
          category,
          currentQueryRef.current,
          searchIdRef.current,
          searchAbortControllerRef.current?.signal
        );
      };

      setResults(prev => {
        if (searchId !== searchIdRef.current) return prev;
        return {
          ...prev,
          [category]: {
            status: 'loading',
            data: null,
            error: null,
            retry: makeRetry(),
          }
        };
      });

      const activeByokEntry =
        category === 'linguistic'
          ? (Object.entries(config) as [ProviderName, BYOKState][]).find(
              ([, s]) => s.enabled && s.status === 'verified' && Boolean(s.key)
            )
          : undefined;
      const isByok = Boolean(activeByokEntry);
      const byokProvider = activeByokEntry?.[0];
      const byokState = activeByokEntry?.[1];

      const timeoutController = new AbortController();
      let timedOut = false;

      const onSearchAbort = () => {
        timeoutController.abort();
      };
      searchSignal?.addEventListener('abort', onSearchAbort, { once: true });

      const timeoutId = setTimeout(() => {
        timedOut = true;
        timeoutController.abort();
      }, isByok ? 25_000 : 12_000);

      try {
        let data: CheckResponseData | null = null;

        if (isByok && byokProvider && byokState) {
          const abortPromise = new Promise<never>((_, reject) => {
            if (timeoutController.signal.aborted) {
              reject(new DOMException('Aborted', 'AbortError'));
              return;
            }
            timeoutController.signal.addEventListener(
              'abort',
              () => reject(new DOMException('Aborted', 'AbortError')),
              { once: true }
            );
          });

          data = await Promise.race([
            ProviderAdapter.checkLinguistic(byokProvider, byokState.key, name, {
              ladder: byokState.ladder,
              signal: timeoutController.signal,
            }),
            abortPromise,
          ]);
          if (data) {
            data.source = 'byok';
            data.byokProvider = byokProvider;
          }
        } else {
          const res = await fetch(`/api/check/${category}?name=${encodeURIComponent(name)}`, {
            signal: timeoutController.signal,
          });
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

        if (searchId !== searchIdRef.current || searchSignal?.aborted) {
          return;
        }

        setResults(prev => {
          if (searchId !== searchIdRef.current) return prev;
          return {
            ...prev,
            [category]: {
              status: 'resolved',
              data,
              error: null,
              retry: makeRetry(),
            }
          };
        });
      } catch (err: unknown) {
        if (searchId !== searchIdRef.current || (searchSignal?.aborted && !timedOut)) {
          return;
        }

        const errWithResponse = err as { responseData?: CheckResponseData } | null;
        const responseData = timedOut ? undefined : errWithResponse?.responseData;
        const errorMessage = timedOut
          ? 'Timeout'
          : responseData?.error || (err instanceof Error ? err.message : 'Fetch failed');

        const syntheticData: CheckResponseData = {
          category,
          status: responseData?.status || 'unverified',
          confidence: responseData?.confidence ?? 0,
          details: responseData?.details || {},
          error: errorMessage,
          errorCode: responseData?.errorCode,
          resetAt: responseData?.resetAt,
          source: isByok ? 'byok' : undefined,
          byokProvider: isByok ? byokProvider : undefined,
        };

        setResults(prev => {
          if (searchId !== searchIdRef.current) return prev;
          return {
            ...prev,
            [category]: {
              status: 'error',
              data: syntheticData,
              error: syntheticData.error || 'Fetch failed',
              retry: makeRetry(),
            }
          };
        });
      } finally {
        clearTimeout(timeoutId);
        searchSignal?.removeEventListener('abort', onSearchAbort);
      }
    },
    [config]
  );

  useEffect(() => {
    checkCategoryRef.current = checkCategory;
  }, [checkCategory]);

  const check = useCallback(async (name: string) => {
    const normalizedName = name.trim().toLowerCase();
    if (inFlightNameRef.current !== null && normalizedName === inFlightNameRef.current) {
      return;
    }

    inFlightNameRef.current = normalizedName;
    searchIdRef.current += 1;
    const currentSearchId = searchIdRef.current;

    searchAbortControllerRef.current?.abort();
    const searchController = new AbortController();
    searchAbortControllerRef.current = searchController;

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
          void checkCategoryRef.current(
            cat,
            currentQueryRef.current,
            searchIdRef.current,
            searchAbortControllerRef.current?.signal
          );
        }
      };
      return acc;
    }, {} as OrchestrationState);

    setResults(loadingState);

    const categories: Category[] = ['domains', 'social', 'appstore', 'playstore', 'github', 'linguistic', 'trademark'];
    const promises = categories.map((cat) =>
      checkCategory(cat, name, currentSearchId, searchController.signal)
    );

    try {
      await Promise.allSettled(promises);
    } finally {
      if (searchIdRef.current === currentSearchId) {
        inFlightNameRef.current = null;
        setIsChecking(false);
      }
    }
  }, [checkCategory]);

  return { results, check, isChecking, currentQuery };
}
