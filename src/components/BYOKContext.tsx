"use client";

import React, { createContext, useContext, useRef, useState, ReactNode } from 'react';
import {
  ProviderAdapter,
  ProviderName,
  FetchModelsErrorCode,
  TrustReceiptInfo,
} from '@/lib/providers';
import { buildLadder } from '@/lib/providers/rank';

export type BYOKStatus = 'idle' | 'verifying' | 'verified' | 'error';
export type BYOKErrorCode = FetchModelsErrorCode | 'MODEL_UNAVAILABLE';

export interface BYOKState {
  key: string;
  enabled: boolean;
  status: BYOKStatus;
  errorCode?: BYOKErrorCode;
  ladder?: string[];
  model?: string;
  receipt?: TrustReceiptInfo;
}

export type BYOKConfig = Record<ProviderName, BYOKState>;

interface BYOKContextType {
  config: BYOKConfig;
  updateKey: (provider: ProviderName, key: string) => void;
  toggleEnabled: (provider: ProviderName, enabled: boolean) => void;
  verifyKey: (provider: ProviderName) => Promise<void>;
  clearKey: (provider: ProviderName) => void;
  isSettingsOpen: boolean;
  setSettingsOpen: (isOpen: boolean) => void;
}

const makeEmptyState = (): BYOKState => ({
  key: '',
  enabled: false,
  status: 'idle',
});

const initialConfig: BYOKConfig = {
  openai: makeEmptyState(),
  anthropic: makeEmptyState(),
  grok: makeEmptyState(),
  openrouter: makeEmptyState(),
  gemini: makeEmptyState(),
  compat: makeEmptyState(),
};

const BYOKContext = createContext<BYOKContextType | undefined>(undefined);

export function BYOKProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<BYOKConfig>(initialConfig);
  const [isSettingsOpen, setSettingsOpen] = useState(false);
  const configRef = useRef<BYOKConfig>(initialConfig);
  const verifySeqRef = useRef<Record<ProviderName, number>>({
    openai: 0,
    anthropic: 0,
    grok: 0,
    openrouter: 0,
    gemini: 0,
    compat: 0,
  });

  const commitConfig = (updater: (prev: BYOKConfig) => BYOKConfig) => {
    setConfig((prev) => {
      const next = updater(prev);
      configRef.current = next;
      return next;
    });
  };

  const updateKey = (provider: ProviderName, key: string) => {
    verifySeqRef.current[provider] += 1;
    commitConfig((prev) => ({
      ...prev,
      [provider]: {
        key,
        enabled: false,
        status: 'idle',
      },
    }));
  };

  const clearKey = (provider: ProviderName) => {
    verifySeqRef.current[provider] += 1;
    commitConfig((prev) => ({
      ...prev,
      [provider]: makeEmptyState(),
    }));
  };

  const toggleEnabled = (provider: ProviderName, enabled: boolean) => {
    commitConfig((prev) => {
      if (enabled) {
        if (prev[provider].status !== 'verified') {
          return prev;
        }
        const next = { ...prev };
        (Object.keys(next) as ProviderName[]).forEach((id) => {
          next[id] = { ...next[id], enabled: id === provider };
        });
        return next;
      }
      return {
        ...prev,
        [provider]: { ...prev[provider], enabled: false },
      };
    });
  };

  const verifyKey = async (provider: ProviderName) => {
    const keyToVerify = configRef.current[provider].key;
    if (!keyToVerify.trim()) {
      return;
    }

    verifySeqRef.current[provider] += 1;
    const seq = verifySeqRef.current[provider];

    commitConfig((prev) => ({
      ...prev,
      [provider]: {
        key: keyToVerify,
        enabled: false,
        status: 'verifying',
      },
    }));

    const res = await ProviderAdapter.fetchModels(provider, keyToVerify);

    if (verifySeqRef.current[provider] !== seq || configRef.current[provider].key !== keyToVerify) {
      return;
    }

    if (res.errorCode) {
      commitConfig((prev) => ({
        ...prev,
        [provider]: {
          key: keyToVerify,
          enabled: false,
          status: 'error',
          errorCode: res.errorCode,
          receipt: res.receipt,
        },
      }));
      return;
    }

    if (provider === 'gemini') {
      commitConfig((prev) => ({
        ...prev,
        [provider]: {
          key: keyToVerify,
          enabled: false,
          status: 'verified',
          receipt: res.receipt,
        },
      }));
      return;
    }

    const ladder = buildLadder(provider, res.models);
    if (ladder.length === 0) {
      commitConfig((prev) => ({
        ...prev,
        [provider]: {
          key: keyToVerify,
          enabled: false,
          status: 'error',
          errorCode: 'MODEL_UNAVAILABLE',
          receipt: res.receipt,
        },
      }));
      return;
    }

    commitConfig((prev) => ({
      ...prev,
      [provider]: {
        key: keyToVerify,
        enabled: false,
        status: 'verified',
        ladder,
        model: ladder[0],
        receipt: res.receipt,
      },
    }));
  };

  return (
    <BYOKContext.Provider
      value={{
        config,
        updateKey,
        toggleEnabled,
        verifyKey,
        clearKey,
        isSettingsOpen,
        setSettingsOpen,
      }}
    >
      {children}
    </BYOKContext.Provider>
  );
}

export function useBYOK() {
  const context = useContext(BYOKContext);
  if (context === undefined) {
    throw new Error('useBYOK must be used within a BYOKProvider');
  }
  return context;
}
