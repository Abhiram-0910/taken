"use client";

import React, { useEffect, useRef } from 'react';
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
  const dialogRef = useRef<HTMLDivElement>(null);
  const firstFieldRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (isSettingsOpen && !wasOpenRef.current) {
      previousFocusRef.current = document.activeElement as HTMLElement | null;
      wasOpenRef.current = true;
      firstFieldRef.current?.focus();
    } else if (!isSettingsOpen && wasOpenRef.current) {
      wasOpenRef.current = false;
      const opener = previousFocusRef.current;
      previousFocusRef.current = null;
      opener?.focus();
    }
  }, [isSettingsOpen]);

  useEffect(() => {
    if (!isSettingsOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setSettingsOpen(false);
        return;
      }

      if (e.key === 'Tab' && dialogRef.current) {
        const focusable = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => el.offsetParent !== null || el.getClientRects().length > 0);

        if (focusable.length === 0) {
          e.preventDefault();
          return;
        }

        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (e.shiftKey) {
          if (active === first || !dialogRef.current.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (active === last || !dialogRef.current.contains(active)) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isSettingsOpen, setSettingsOpen]);

  if (!isSettingsOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ledger/80 backdrop-blur-sm p-4 font-archivo">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-dialog-title"
        className="bg-paper text-ink w-full max-w-lg rounded-sm shadow-2xl overflow-hidden border border-brass/30"
      >
        
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-brass/20 bg-[#e8e0d0]">
          <h2 id="settings-dialog-title" className="text-xl font-bold text-ink uppercase tracking-wide flex items-center gap-2">
            <Key className="w-5 h-5 text-brass" />
            Bring Your Own Key
          </h2>
          <button
            type="button"
            aria-label="Close settings"
            onClick={() => setSettingsOpen(false)}
            className="p-1 text-ink hover:bg-brass/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brass rounded-sm transition-colors"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        {/* Info Banner */}
        <div className="p-4 bg-brass/10 border-b border-brass/20 text-sm flex gap-3">
          <Info className="w-5 h-5 text-brass shrink-0" />
          <p className="leading-relaxed text-ink/85">
            Keys are stored <strong className="text-ink">only in memory</strong>. They are never saved to localStorage or our servers. Closing the browser or refreshing the page will instantly erase them.
          </p>
        </div>

        {/* Provider List */}
        <div className="p-4 space-y-6 max-h-[60vh] overflow-y-auto">
          {PROVIDERS.map((provider, index) => {
            const state = config[provider.id];
            
            return (
              <div key={provider.id} className="space-y-2">
                <div className="flex items-center justify-between">
                  <label htmlFor={`key-${provider.id}`} className="font-semibold text-sm text-ink uppercase tracking-wide">
                    {provider.label}
                  </label>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input 
                      type="checkbox"
                      aria-label={`Enable ${provider.label} key`}
                      className="sr-only peer"
                      checked={state.enabled}
                      onChange={(e) => toggleEnabled(provider.id, e.target.checked)}
                      disabled={!state.key}
                    />
                    <div className="w-9 h-5 bg-[#d6cfbe] peer-focus:outline-none peer-focus-visible:ring-2 peer-focus-visible:ring-brass rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-stamp-green"></div>
                  </label>
                </div>
                <input
                  ref={index === 0 ? firstFieldRef : undefined}
                  id={`key-${provider.id}`}
                  name="byok-key-not-saved"
                  type="password"
                  autoComplete="new-password"
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                  data-1p-ignore
                  data-lpignore="true"
                  data-form-type="other"
                  placeholder="sk-..."
                  className="w-full p-2 bg-[#fdfaf5] text-ink placeholder:text-[#6b655c] border border-[#d6cfbe] rounded-sm font-mono text-sm focus:outline-none focus:border-brass focus:ring-1 focus:ring-brass disabled:opacity-50"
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
            type="button"
            onClick={() => setSettingsOpen(false)}
            className="px-6 py-2 bg-brass text-ink font-bold uppercase text-sm rounded-sm hover:bg-[#c29d63] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
