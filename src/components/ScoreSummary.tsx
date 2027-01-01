import React, { useState, useRef } from 'react';
import { OrchestrationState } from '@/hooks/useCheckAvailability';
import { buildReport } from '@/lib/evidence';
import { Copy, Check } from 'lucide-react';

interface ScoreSummaryProps {
  results: OrchestrationState;
  isChecking: boolean;
  /** The original query name, used for the report */
  queryName?: string;
}

export function ScoreSummary({ results, isChecking, queryName }: ScoreSummaryProps) {
  const isIdle = Object.values(results).every(r => r.status === 'idle');
  const [copied, setCopied] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  if (isIdle) return null;

  // Calculate score based on resolved networked endpoints
  const weights = {
    domains: 25,
    social: 25,
    appstore: 15,
    playstore: 15,
    github: 10,
    linguistic: 10
  };

  let totalWeight = 0;
  let earnedScore = 0;
  const isLoading = isChecking;
  const unverifiedCategories: string[] = [];

  const formatCategoryLabel = (k: string) => {
    switch (k) {
      case 'appstore': return 'App Store';
      case 'playstore': return 'Play Store';
      case 'github': return 'GitHub';
      default: return k.charAt(0).toUpperCase() + k.slice(1);
    }
  };

  Object.entries(weights).forEach(([key, weight]) => {
    const state = results[key as keyof OrchestrationState];
    if (state.status === 'resolved' && state.data) {
       // Exclude unverified from the denominator completely
       if (state.data.status !== 'unverified') {
         totalWeight += weight;
         if (state.data.status === 'available' || state.data.status === 'clear') {
           earnedScore += weight;
         }
       } else {
         unverifiedCategories.push(formatCategoryLabel(key));
       }
    } else if (state.status === 'error') {
      unverifiedCategories.push(formatCategoryLabel(key));
    }
  });

  const rawScore = totalWeight > 0 ? Math.round((earnedScore / totalWeight) * 100) : 0;
  const verifiedCount = Object.entries(weights).filter(([key]) => {
    const state = results[key as keyof OrchestrationState];
    return state.status === 'resolved' && state.data?.status !== 'unverified';
  }).length;

  // Trademark separate badge
  const tmState = results.trademark;
  // Fix A6: show "Unavailable" when trademark status is not manual_check_required and not loading
  const tmIsLoading = tmState.status === 'loading' || (isLoading && tmState.status === 'idle');
  const tmStatus = tmState.status === 'resolved' || tmState.status === 'error'
    ? tmState.data?.status
    : null;

  // A8: Copy report
  const handleCopyReport = async () => {
    const report = buildReport(
      results,
      queryName ?? '',
      new Date()
    );
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(report);
      } else {
        // Textarea fallback
        const ta = textareaRef.current;
        if (ta) {
          ta.value = report;
          ta.select();
          document.execCommand('copy');
        }
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Silently fail — user can manually copy the hidden textarea
    }
  };

  return (
    <div className="w-full bg-paper border border-[#e5dfd3] shadow-lg rounded-sm p-8 mb-12 relative overflow-hidden">
      {/* Hidden textarea for clipboard fallback */}
      <textarea
        ref={textareaRef}
        className="sr-only"
        aria-hidden="true"
        readOnly
        tabIndex={-1}
      />

      <div className="relative z-10 flex flex-col md:flex-row items-center justify-between gap-8">
        <div className="flex-1 min-w-0">
          <h2 className="text-3xl font-bold text-ink mb-2 tracking-tight font-archivo uppercase">
            Availability Score
          </h2>
          <p className="text-ink/60 max-w-md font-ibm-plex-mono text-sm">
            Aggregated metric across domains, social, stores, and linguistics.
          </p>
          {/* A6: Based on N of 6 checks + excluded list */}
          {!isLoading && (
            <div className="mt-3 space-y-1">
              <p className="text-xs font-ibm-plex-mono text-ink/50">
                Based on {verifiedCount} of 6 checks
              </p>
              {unverifiedCategories.length > 0 && (
                <p className="text-xs font-ibm-plex-mono text-ink/40">
                  Excluded: {unverifiedCategories.join(', ')}
                </p>
              )}
            </div>
          )}

          {/* A8: Copy report button */}
          {queryName && !isLoading && (
            <button
              onClick={handleCopyReport}
              className="mt-4 inline-flex items-center gap-2 text-xs font-archivo text-brass hover:text-brass/80 transition-colors bg-brass/10 hover:bg-brass/20 px-3 py-2 rounded-sm uppercase tracking-wide font-bold min-h-[44px]"
            >
              {copied ? (
                <>
                  <Check className="w-3 h-3" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" />
                  Copy report
                </>
              )}
            </button>
          )}
        </div>

        <div className="flex items-center gap-8">
          {/* Trademark Badge — A6: show "Unavailable" when not loading and not manual_check_required */}
          <div className="flex flex-col items-end font-ibm-plex-mono">
            <span className="text-xs text-ink/50 mb-2 uppercase tracking-widest font-bold">Trademark Status</span>
            {tmIsLoading ? (
              <span className="text-ink/40 text-sm font-bold uppercase tracking-widest animate-pulse">
                Checking...
              </span>
            ) : tmStatus === 'manual_check_required' ? (
              <span className="px-3 py-1 border-2 border-brass text-brass uppercase font-bold text-sm stamp-texture rotate-1 inline-block">
                Manual Review Needed
              </span>
            ) : (
              <span className="text-ink/40 text-sm font-bold uppercase tracking-widest">
                Unavailable
              </span>
            )}
          </div>

          <div className="h-16 w-px bg-[#e5dfd3] hidden md:block"></div>

          {/* Main Score */}
          <div className="text-center">
            <div className="relative inline-flex items-center justify-center">
              <svg className="w-24 h-24 transform -rotate-90">
                <circle cx="48" cy="48" r="40" stroke="currentColor" strokeWidth="6" fill="transparent" className="text-[#e5dfd3]" />
                <circle
                  cx="48"
                  cy="48"
                  r="40"
                  stroke="currentColor"
                  strokeWidth="6"
                  fill="transparent"
                  strokeDasharray={251.2}
                  strokeDashoffset={251.2 - (251.2 * rawScore) / 100}
                  className={`${isLoading ? 'text-ink/20' : (totalWeight === 0 ? 'text-stamp-gray' : rawScore > 75 ? 'text-stamp-green' : rawScore > 40 ? 'text-brass' : 'text-stamp-red')} transition-all duration-1000 ease-out`}
                />
              </svg>
              <span className={`absolute ${totalWeight === 0 && !isLoading ? 'text-4xl' : 'text-5xl'} font-black font-fraunces text-ink`}>
                {totalWeight === 0 && !isLoading ? 'N/A' : rawScore}
              </span>
            </div>
            <div className="mt-2 text-xs font-ibm-plex-mono text-ink/50 uppercase tracking-widest font-bold">
              {totalWeight === 0 && !isLoading ? 'Unverified' : 'Score'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
