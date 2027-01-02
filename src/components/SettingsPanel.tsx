"use client";

import React, { useEffect, useRef } from 'react';
import { X, Key, Info } from 'lucide-react';
import { useBYOK, BYOKErrorCode } from './BYOKContext';
import { PROVIDER_BROWSER_OK, PROVIDER_META, ProviderMeta, ProviderName } from '@/lib/providers';
import { TrustReceipt } from './TrustReceipt';

const PROVIDER_ORDER: ProviderName[] = ['gemini', 'openrouter', 'anthropic', 'openai', 'grok'];

const INFO_BANNER_TEXT =
  "Keys live only in this tab's memory and are never written to storage. Your key is used only for the language check. Gemini, OpenRouter, Anthropic and xAI requests go straight from your browser to the provider. OpenAI requests pass through our server for that single call because of OpenAI's browser restrictions; the key is not stored or logged.";

function getVerifyErrorMessage(errorCode: BYOKErrorCode | undefined, meta: ProviderMeta): string {
  switch (errorCode) {
    case 'AUTH_FAILED':
      return `Key rejected. Check it in ${meta.consoleName}.`;
    case 'QUOTA_EXHAUSTED':
      return 'Your quota on this key is used up.';
    case 'NETWORK_OR_CORS':
      return `Could not reach ${meta.label} from your browser.`;
    case 'TIMEOUT':
      return `${meta.label} took too long to answer.`;
    case 'MODEL_UNAVAILABLE':
      return 'No suitable text model found on this key.';
    case 'UPSTREAM_ERROR':
    default:
      return `${meta.label} returned an error.`;
  }
}

export function SettingsPanel() {
  const { isSettingsOpen, setSettingsOpen, config, updateKey, toggleEnabled, verifyKey, clearKey } = useBYOK();
  const dialogRef = useRef<HTMLDivElement>(null);
  const firstFieldRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  const visibleProviders = PROVIDER_ORDER.filter((id) => PROVIDER_BROWSER_OK[id]);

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
            'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'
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
        className="bg-paper text-ink w-full max-w-lg rounded-sm shadow-2xl overflow-hidden border border-brass/30 flex flex-col max-h-[calc(100dvh-2rem)]"
      >
        
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-brass/20 bg-[#e8e0d0] shrink-0">
          <h2 id="settings-dialog-title" className="text-xl font-bold text-ink uppercase tracking-wide flex items-center gap-2">
            <Key className="w-5 h-5 text-brass shrink-0" />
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
        <div className="p-3.5 bg-brass/10 border-b border-brass/20 text-xs sm:text-sm flex gap-3 shrink-0">
          <Info className="w-5 h-5 text-brass shrink-0 mt-0.5" />
          <p className="leading-relaxed text-ink/85">
            {INFO_BANNER_TEXT}
          </p>
        </div>

        {/* Provider List */}
        <div className="p-4 space-y-5 flex-1 min-h-0 overflow-y-auto">
          {visibleProviders.map((providerId, index) => {
            const meta = PROVIDER_META[providerId];
            const state = config[providerId];
            const isVerifying = state.status === 'verifying';
            const isVerified = state.status === 'verified';
            const isError = state.status === 'error';

            return (
              <div
                key={providerId}
                data-provider={providerId}
                className="space-y-2 pb-4 border-b border-[#e5dfd3] last:border-b-0 last:pb-0"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <label
                      htmlFor={`key-${providerId}`}
                      className="font-semibold text-sm text-ink uppercase tracking-wide"
                    >
                      {meta.label}
                    </label>
                    {meta.experimental && (
                      <span className="px-1.5 py-0.5 text-[10px] font-ibm-plex-mono uppercase tracking-wider border border-brass/60 text-ink/80 rounded-sm">
                        Experimental
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    ref={index === 0 ? firstFieldRef : undefined}
                    id={`key-${providerId}`}
                    name={`byok-${providerId}-not-saved`}
                    type="password"
                    autoComplete="new-password"
                    spellCheck={false}
                    autoCapitalize="off"
                    autoCorrect="off"
                    data-1p-ignore
                    data-lpignore="true"
                    data-form-type="other"
                    placeholder={meta.placeholder}
                    className="flex-1 min-w-0 p-2 bg-[#fdfaf5] text-ink placeholder:text-[#6b655c] border border-[#d6cfbe] rounded-sm font-mono text-sm focus:outline-none focus:border-brass focus:ring-1 focus:ring-brass disabled:opacity-50"
                    value={state.key}
                    onChange={(e) => updateKey(providerId, e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => void verifyKey(providerId)}
                    disabled={!state.key.trim() || isVerifying}
                    className="px-3 py-2 bg-brass text-ink font-bold uppercase text-xs rounded-sm hover:bg-[#c29d63] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink transition-colors disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                  >
                    {isVerifying ? 'Verifying...' : 'Verify'}
                  </button>
                  {state.key.length > 0 && (
                    <button
                      type="button"
                      onClick={() => clearKey(providerId)}
                      className="px-3 py-2 border border-[#d6cfbe] text-ink font-bold uppercase text-xs rounded-sm hover:bg-brass/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brass transition-colors shrink-0"
                    >
                      Clear
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between gap-3 pt-1">
                  <label
                    className={`inline-flex items-center gap-2.5 text-xs text-ink/85 select-none ${
                      isVerified ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'
                    }`}
                  >
                    <span className="relative inline-flex items-center shrink-0">
                      <input
                        type="checkbox"
                        className="sr-only peer"
                        checked={state.enabled}
                        onChange={(e) => toggleEnabled(providerId, e.target.checked)}
                        disabled={!isVerified}
                      />
                      <span className="w-9 h-5 bg-[#d6cfbe] peer-focus:outline-none peer-focus-visible:ring-2 peer-focus-visible:ring-brass rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-stamp-green"></span>
                    </span>
                    <span>Use this key for the language check</span>
                  </label>
                </div>

                {isVerifying && (
                  <p className="text-xs font-ibm-plex-mono text-ink/70">
                    Checking key...
                  </p>
                )}

                {isVerified && (
                  <p className="text-xs font-ibm-plex-mono text-stamp-green break-words">
                    {providerId === 'gemini'
                      ? 'Key accepted.'
                      : `Key accepted. Using ${state.model} (automatic choice)`}
                  </p>
                )}

                {isError && (
                  <p className="text-xs font-ibm-plex-mono text-stamp-red break-words">
                    {getVerifyErrorMessage(state.errorCode, meta)}
                  </p>
                )}

                {state.receipt && (isVerified || isError) && (
                  <details className="pt-1">
                    <summary className="cursor-pointer text-xs font-ibm-plex-mono text-ink/75 hover:text-ink select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brass rounded-sm">
                      Transparency receipt
                    </summary>
                    <TrustReceipt receipt={state.receipt} />
                  </details>
                )}
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-brass/20 bg-[#e8e0d0] flex justify-end shrink-0">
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
