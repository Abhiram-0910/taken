"use client";

import React from 'react';
import { X, Key, Info } from 'lucide-react';
import { useBYOK } from './BYOKContext';
import { ProviderName } from '@/lib/providers';

const PROVIDERS: { id: ProviderName; label: string }[] = [
  { id: 'gemini', label: 'Google Gemini' },
  // OpenAI, Anthropic, Grok, and OpenRouter are fully supported by BYOKContext and ProviderAdapter infrastructure,
  // but are currently hidden from the UI because the linguistic endpoint is the only shared-key endpoint
  // that currently requires BYOK. The other endpoints do not yet consume BYOK keys.
];

export function SettingsPanel() {
  const { isSettingsOpen, setSettingsOpen, config, updateKey, toggleEnabled } = useBYOK();

  if (!isSettingsOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ledger/80 backdrop-blur-sm p-4 font-archivo">
      <div className="bg-paper text-ink w-full max-w-lg rounded-sm shadow-2xl overflow-hidden border border-brass/30">
        
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-brass/20 bg-[#e8e0d0]">
          <h2 className="text-xl font-bold uppercase tracking-wide flex items-center gap-2">
            <Key className="w-5 h-5 text-brass" />
            Bring Your Own Key
          </h2>
          <button 
            onClick={() => setSettingsOpen(false)}
            className="p-1 hover:bg-brass/20 rounded-sm transition-colors"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        {/* Info Banner */}
        <div className="p-4 bg-brass/10 border-b border-brass/20 text-sm flex gap-3">
          <Info className="w-5 h-5 text-brass shrink-0" />
          <p className="leading-relaxed text-ink/80">
            Keys are stored <strong className="text-ink">only in memory</strong>. They are never saved to localStorage or our servers. Closing the browser or refreshing the page will instantly erase them.
          </p>
        </div>

        {/* Provider List */}
        <div className="p-4 space-y-6 max-h-[60vh] overflow-y-auto">
          {PROVIDERS.map((provider) => {
            const state = config[provider.id];
            
            return (
              <div key={provider.id} className="space-y-2">
                <div className="flex items-center justify-between">
                  <label htmlFor={`key-${provider.id}`} className="font-semibold text-sm uppercase tracking-wide">
                    {provider.label}
                  </label>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input 
                      type="checkbox" 
                      className="sr-only peer"
                      checked={state.enabled}
                      onChange={(e) => toggleEnabled(provider.id, e.target.checked)}
                      disabled={!state.key}
                    />
                    <div className="w-9 h-5 bg-[#d6cfbe] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-stamp-green"></div>
                  </label>
                </div>
                <input
                  id={`key-${provider.id}`}
                  type="password"
                  placeholder={`sk-...`}
                  className="w-full p-2 bg-[#fdfaf5] border border-[#d6cfbe] rounded-sm font-mono text-sm focus:outline-none focus:border-brass focus:ring-1 focus:ring-brass disabled:opacity-50"
                  value={state.key}
                  onChange={(e) => {
                    const val = e.target.value;
                    updateKey(provider.id, val);
                    if (!val && state.enabled) {
                      toggleEnabled(provider.id, false); // Auto-disable if empty
                    }
                  }}
                />
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-brass/20 bg-[#e8e0d0] flex justify-end">
          <button
            onClick={() => setSettingsOpen(false)}
            className="px-6 py-2 bg-brass text-ink font-bold uppercase text-sm rounded-sm hover:bg-[#c29d63] transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
