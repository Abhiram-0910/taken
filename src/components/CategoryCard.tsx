import React, { useState, useEffect } from 'react';
import { EndpointState } from '@/hooks/useCheckAvailability';
import { CheckCircle2, XCircle, AlertTriangle, Loader2, ExternalLink, Settings, RotateCcw } from 'lucide-react';
import { translateError } from '@/lib/errorTranslator';
import { useBYOK } from './BYOKContext';

interface CategoryCardProps {
  category: string;
  state: EndpointState;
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

export function CategoryCard({ category, state }: CategoryCardProps) {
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

  return (
    <div className="bg-paper border border-[#e5dfd3] shadow-md rounded-sm p-6 relative transition-shadow hover:shadow-lg">
      <div className="flex items-start justify-between mb-6">
        <h3 className="text-lg font-bold text-ink tracking-tight">{formatCategory(category)}</h3>
        
        {state.status === 'loading' && <Loader2 className="w-5 h-5 text-brass animate-spin" />}
        
        {/* The Stamp Badge */}
        {(state.status === 'resolved' || state.status === 'error') && state.data?.status && (
           <div 
             className={`px-3 py-1 font-bold tracking-widest border-2 border-current text-sm uppercase animate-stamp stamp-texture ${getStatusColor(state.data.status)}`}
             style={{ '--stamp-rotate': `${rotation}deg` } as React.CSSProperties}
           >
             {state.data.status.replace(/_/g, ' ')}
           </div>
        )}
        
        {state.status === 'error' && !state.data?.status && (
           <div 
             className="px-3 py-1 font-bold tracking-widest border-2 border-current text-sm uppercase animate-stamp stamp-texture text-stamp-gray"
             style={{ '--stamp-rotate': `${rotation}deg` } as React.CSSProperties}
           >
             UNVERIFIED
           </div>
        )}
      </div>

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

        {(state.status === 'resolved' || state.status === 'error') && state.data && (
          <div className="space-y-4">
            {/* 1. AVAILABILITY SHAPE */}
            {(state.data.status === 'available' || state.data.status === 'taken') && state.data.details?.items && (
              <ul className="space-y-2 border-t border-[#e5dfd3] pt-3 mt-3">
                {state.data.details.items.map((item: any, i: number) => (
                  <li key={i} className="flex justify-between items-center">
                    <span className="text-ink/80">{item.platform || item.tld || item.id || 'Platform'}</span>
                    <span className={`font-semibold ${item.available ? 'text-stamp-green' : 'text-stamp-red'}`}>
                      {item.available ? 'Available' : 'Taken'}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {/* 2. RISK SHAPE (Linguistic) */}
            {(state.data.status === 'flagged' || state.data.status === 'clear') && (
              <div className="space-y-3 border-t border-[#e5dfd3] pt-3 mt-3">
                {state.data.status === 'flagged' && state.data.details?.findings && (
                  <ul className="space-y-3">
                    {state.data.details.findings.map((f: any, i: number) => (
                      <li key={i} className="border-l-2 border-stamp-red pl-3 text-xs">
                        <div className="flex justify-between items-center mb-1 font-archivo font-bold text-ink">
                          <span>{f.language}</span>
                          <span className="text-stamp-red uppercase">{f.severity}</span>
                        </div>
                        <p className="text-ink/80 leading-relaxed font-archivo">{f.concern}</p>
                      </li>
                    ))}
                  </ul>
                )}
                {state.data.status === 'clear' && state.data.details?.findings?.length === 0 && (
                  <p className="text-stamp-green/90">No significant risks detected across checked regions.</p>
                )}
                {typeof state.data.confidence === 'number' && (
                  <p className="text-xs text-ink/50 text-right mt-2">
                    Confidence: {Math.round(state.data.confidence * 100)}%
                  </p>
                )}
              </div>
            )}

            {/* 3. TRADEMARK SHAPE (Static Deep-link) */}
            {state.data.status === 'manual_check_required' && state.data.details?.searchUrl && (
              <div className="space-y-3 border-t border-[#e5dfd3] pt-3 mt-3">
                <p className="text-ink/70">{state.data.details.note}</p>
                <a 
                  href={state.data.details.searchUrl} 
                  target="_blank" 
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 text-brass hover:text-brass/80 transition-colors font-bold font-archivo"
                >
                  Search USPTO Database <ExternalLink className="w-4 h-4" />
                </a>
              </div>
            )}

            {/* Fallback for unverified */}
            {state.data.status === 'unverified' && (() => {
              const errorCode = state.data?.errorCode;
              const source = state.data?.source;
              const translatedError = translateError(
                state.error || state.data.error,
                errorCode,
                resetAt,
                countdown,
                source
              );
              return (
                <div className="space-y-3 border-t border-[#e5dfd3] pt-3 mt-3">
                  <p className="text-stamp-red font-bold font-archivo">{translatedError?.message}</p>
                  
                  {isZero && state.retry ? (
                    <button
                      onClick={() => state.retry?.()}
                      className="inline-flex items-center gap-2 text-xs font-archivo text-brass hover:text-[#c29d63] transition-colors bg-brass/10 hover:bg-brass/20 px-3 py-1.5 rounded-sm uppercase tracking-wide font-bold"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Retry Check
                    </button>
                  ) : translatedError?.actionType === 'openSettings' ? (
                    <button 
                      onClick={() => setSettingsOpen(true)}
                      className="inline-flex items-center gap-2 text-xs font-archivo text-brass hover:text-[#c29d63] transition-colors bg-brass/10 hover:bg-brass/20 px-3 py-1.5 rounded-sm uppercase tracking-wide font-bold"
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
          </div>
        )}
      </div>
    </div>
  );
}
