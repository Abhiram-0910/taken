import { useState, useCallback } from 'react';
import { useBYOK } from '@/components/BYOKContext';
import { ProviderAdapter } from '@/lib/providers';

export type Category = 'domains' | 'social' | 'appstore' | 'playstore' | 'github' | 'linguistic' | 'trademark';

export type EndpointState = {
  status: 'idle' | 'loading' | 'resolved' | 'error';
  data: any | null;
  error: string | null;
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
  
  const { config } = useBYOK();

  const check = useCallback(async (name: string) => {
    setIsChecking(true);
    setCurrentQuery(name);
    
    // Reset to loading state for all
    const loadingState = (Object.keys(initialState) as Category[]).reduce((acc, cat) => {
      acc[cat] = { status: 'loading', data: null, error: null };
      return acc;
    }, {} as OrchestrationState);
    
    setResults(loadingState);

    const categories: Category[] = ['domains', 'social', 'appstore', 'playstore', 'github', 'linguistic', 'trademark'];

    const promises = categories.map(async (category) => {
      try {
        let data;
        
        if (category === 'linguistic' && config.gemini.enabled && config.gemini.key) {
          // Client-side direct call using user's key
          data = await ProviderAdapter.checkLinguistic('gemini', config.gemini.key, name);
        } else {
          // Standard server proxy call
          const res = await fetch(`/api/check/${category}?name=${encodeURIComponent(name)}`);
          try {
            data = await res.json();
          } catch {
            data = null;
          }

          if (!res.ok || !data || !data.status) {
            throw new Error(data?.error || `HTTP ${res.status} or invalid JSON`);
          }
        }

        setResults(prev => ({
          ...prev,
          [category]: { status: 'resolved', data, error: null }
        }));
      } catch (err: any) {
        // Build a synthetic unverified state so CategoryCard has the expected shape
        const syntheticData = {
          category,
          status: 'unverified',
          confidence: 0,
          details: {},
          error: err.message || 'Fetch failed'
        };
        
        setResults(prev => ({
          ...prev,
          [category]: { status: 'error', data: syntheticData, error: err.message }
        }));
      }
    });

    // Wait for all to settle before changing isChecking, but they render independently because of setResults in map
    await Promise.allSettled(promises);
    setIsChecking(false);
  }, [config]);

  return { results, check, isChecking, currentQuery };
}
