"use client";

import React, { createContext, useContext, useState, ReactNode } from 'react';
import { ProviderName } from '@/lib/providers';

export interface BYOKState {
  key: string;
  enabled: boolean;
}

export type BYOKConfig = Record<ProviderName, BYOKState>;

interface BYOKContextType {
  config: BYOKConfig;
  updateKey: (provider: ProviderName, key: string) => void;
  toggleEnabled: (provider: ProviderName, enabled: boolean) => void;
  isSettingsOpen: boolean;
  setSettingsOpen: (isOpen: boolean) => void;
}

const initialConfig: BYOKConfig = {
  openai: { key: '', enabled: false },
  anthropic: { key: '', enabled: false },
  grok: { key: '', enabled: false },
  openrouter: { key: '', enabled: false },
  gemini: { key: '', enabled: false },
};

const BYOKContext = createContext<BYOKContextType | undefined>(undefined);

export function BYOKProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<BYOKConfig>(initialConfig);
  const [isSettingsOpen, setSettingsOpen] = useState(false);

  const updateKey = (provider: ProviderName, key: string) => {
    setConfig(prev => ({
      ...prev,
      [provider]: { ...prev[provider], key }
    }));
  };

  const toggleEnabled = (provider: ProviderName, enabled: boolean) => {
    setConfig(prev => ({
      ...prev,
      [provider]: { ...prev[provider], enabled }
    }));
  };

  return (
    <BYOKContext.Provider value={{ config, updateKey, toggleEnabled, isSettingsOpen, setSettingsOpen }}>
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
