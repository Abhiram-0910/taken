import React, { useState, useEffect } from 'react';
import { EndpointState } from '@/hooks/useCheckAvailability';
import { Loader2, Settings, RotateCcw } from 'lucide-react';
import { translateError } from '@/lib/errorTranslator';
import { useBYOK } from './BYOKContext';
import { EvidenceBody } from '@/components/EvidenceBody';
import { reason } from '@/lib/evidence';
import { PROVIDER_META, type ProviderName } from '@/lib/providers';

interface CategoryCardProps {
  category: string;
  state: EndpointState;
  /** The original query name, used for profile links in evidence */
  queryName?: string;
}

function useCountdown(resetAt?: string | number | null) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!resetAt) return;
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [resetAt]);

  if (!resetAt) {
    return { formatted: null, isZero: false, secondsLeft: null };
  }

  const target = typeof resetAt === 'number' ? resetAt : new Date(resetAt).getTime();
  if (isNaN(target) || target <= 0) {
    return { formatted: null, isZero: false, secondsLeft: null };
  }

  const secondsLeft = Math.max(0, Math.ceil((target - now) / 1000));
  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;
  const formatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  return {
    formatted,
    isZero: secondsLeft <= 0,
    secondsLeft,
  };
}

export function CategoryCard({ category, state, queryName }: CategoryCardProps) {
  const { setSettingsOpen } = useBYOK();
  const resetAt = state.data?.resetAt;
  const { formatted: countdown, isZero } = useCountdown(resetAt);

  const formatCategory = (cat: string) => {
    switch(cat) {
      case 'appstore': return 'App Store';
      case 'playstore': return 'Play Store';
      case 'github': return 'GitHub';
      default: return cat.charAt(0).toUpperCase() + cat.slice(1);
    }
  };

  const getStatusColor = (status: string) => {
    if (status === 'available' || status === 'clear') return 'text-stamp-green';
    if (status === 'taken' || status === 'flagged') return 'text-stamp-red';
    if (status === 'manual_check_required') return 'text-brass';
    return 'text-stamp-gray';
  };

  // Generate a fixed rotation based on category name length so it's consistent but looks organic
  const rotation = -3 + (category.length % 7);

  const isResolved = state.status === 'resolved' || state.status === 'error';
  const hasStatus = isResolved && state.data?.status;
  const dataStatus: string | undefined = state.data?.status;

  // Reason line: under every Taken/Flagged/Available stamp (and clear)
  const reasonLine =
    isResolved && dataStatus && ['taken', 'available', 'flagged', 'clear'].includes(dataStatus)
      ? reason(category, state.data)
      : null;

  return (
    <section
      aria-labelledby={`card-heading-${category}`}
      className="bg-paper border border-[#e5dfd3] shadow-md rounded-sm p-6 relative transition-shadow hover:shadow-lg"
    >
      <div className="flex items-start justify-between mb-4 flex-wrap gap-2">
        <h3
          id={`card-heading-${category}`}
          className="text-lg font-bold text-ink tracking-tight shrink-0"
        >
          {formatCategory(category)}
        </h3>

        {state.status === 'loading' && <Loader2 className="w-5 h-5 text-brass animate-spin shrink-0" />}

        {/* The Stamp Badge */}
        {hasStatus && dataStatus && (
          <div
            className={`px-3 py-1 font-bold tracking-widest border-2 border-current text-sm uppercase animate-stamp stamp-texture shrink-0 ${getStatusColor(dataStatus)}`}
            style={{ '--stamp-rotate': `${rotation}deg` } as React.CSSProperties}
          >
            {dataStatus.replace(/_/g, ' ')}
          </div>
        )}

        {state.status === 'error' && !state.data?.status && (
          <div
            className="px-3 py-1 font-bold tracking-widest border-2 border-current text-sm uppercase animate-stamp stamp-texture text-stamp-gray shrink-0"
            style={{ '--stamp-rotate': `${rotation}deg` } as React.CSSProperties}
          >
            UNVERIFIED
          </div>
        )}
      </div>

      {/* One-line reason */}
      {reasonLine && (
        <p className="text-xs text-ink/60 font-ibm-plex-mono mb-3 -mt-1 leading-relaxed">
          {reasonLine}
        </p>
      )}

      <div className="min-h-[80px] font-ibm-plex-mono text-sm">
        {state.status === 'idle' && (
          <p className="text-ink/60">Awaiting check initialization...</p>
        )}

        {state.status === 'loading' && (
          <div className="space-y-3 animate-pulse">
            <div className="h-4 bg-[#e5dfd3] rounded w-3/4"></div>
            <div className="h-4 bg-[#e5dfd3] rounded w-1/2"></div>
          </div>
        )}

        {isResolved && state.data && (
          <div className="space-y-1">
            {/* Unverified error state */}
            {dataStatus === 'unverified' && (() => {
              const errorCode = state.data?.errorCode;
              const source = state.data?.source;
              const byokProvider = state.data?.byokProvider as ProviderName | undefined;
              const providerLabel =
                byokProvider && byokProvider in PROVIDER_META
                  ? PROVIDER_META[byokProvider].label
                  : 'Gemini';
              const translatedError = translateError(
                state.error || state.data.error,
                errorCode,
                resetAt,
                countdown,
                source,
                providerLabel
              );
              return (
                <div className="space-y-3 border-t border-[#e5dfd3] pt-3 mt-3">
                  <p className="text-stamp-red font-bold font-archivo">{translatedError?.message}</p>

                  {(isZero || (state.data.error === 'Timeout' && !resetAt)) && state.retry ? (
                    <>
                      {translatedError?.nextAction && (
                        <p className="text-ink/60 text-xs font-archivo">{translatedError.nextAction}</p>
                      )}
                      <button
                        type="button"
                        onClick={() => state.retry?.()}
                        className="inline-flex items-center gap-2 text-xs font-archivo text-brass hover:text-[#c29d63] transition-colors bg-brass/10 hover:bg-brass/20 px-3 py-1.5 rounded-sm uppercase tracking-wide font-bold min-h-[44px]"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Retry Check
                      </button>
                    </>
                  ) : translatedError?.actionType === 'openSettings' ? (
                    <button
                      onClick={() => setSettingsOpen(true)}
                      className="inline-flex items-center gap-2 text-xs font-archivo text-brass hover:text-[#c29d63] transition-colors bg-brass/10 hover:bg-brass/20 px-3 py-1.5 rounded-sm uppercase tracking-wide font-bold min-h-[44px]"
                    >
                      <Settings className="w-3 h-3" />
                      Open Settings
                    </button>
                  ) : (
                    <p className="text-ink/60 text-xs font-archivo">{translatedError?.nextAction}</p>
                  )}
                </div>
              );
            })()}

            {/* Evidence body for all other resolved states */}
            {dataStatus !== 'unverified' && (
              <EvidenceBody
                category={category}
                data={state.data}
                name={queryName}
              />
            )}
          </div>
        )}
      </div>
    </section>
  );
}
