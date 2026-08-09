import React from 'react';
import { OrchestrationState } from '@/hooks/useCheckAvailability';

interface ScoreSummaryProps {
  results: OrchestrationState;
  isChecking: boolean;
}

export function ScoreSummary({ results, isChecking }: ScoreSummaryProps) {
  const isIdle = Object.values(results).every(r => r.status === 'idle');
  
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
  let isLoading = isChecking;

  Object.entries(weights).forEach(([key, weight]) => {
    const state = results[key as keyof OrchestrationState];
    if (state.status === 'resolved' && state.data) {
       // Exclude unverified from the denominator completely
       if (state.data.status !== 'unverified') {
         totalWeight += weight;
         if (state.data.status === 'available' || state.data.status === 'clear') {
           earnedScore += weight;
         }
       }
    }
  });

  const rawScore = totalWeight > 0 ? Math.round((earnedScore / totalWeight) * 100) : 0;
  
  // Trademark separate badge
  const tmState = results.trademark;
  const tmStatus = tmState.status === 'resolved' ? tmState.data?.status : 'loading';

  return (
    <div className="w-full bg-paper border border-[#e5dfd3] shadow-lg rounded-sm p-8 mb-12 relative overflow-hidden">
      <div className="relative z-10 flex flex-col md:flex-row items-center justify-between gap-8">
        <div>
          <h2 className="text-3xl font-bold text-ink mb-2 tracking-tight font-archivo uppercase">
            Availability Score
          </h2>
          <p className="text-ink/60 max-w-md font-ibm-plex-mono text-sm">
            Aggregated metric across domains, social, stores, and linguistics.
          </p>
        </div>

        <div className="flex items-center gap-8">
          {/* Trademark Badge */}
          <div className="flex flex-col items-end font-ibm-plex-mono">
            <span className="text-xs text-ink/50 mb-2 uppercase tracking-widest font-bold">Trademark Status</span>
            {tmStatus === 'manual_check_required' ? (
              <span className="px-3 py-1 border-2 border-brass text-brass uppercase font-bold text-sm stamp-texture rotate-1 inline-block">
                Manual Review Needed
              </span>
            ) : (
               <span className="text-ink/40 text-sm font-bold uppercase tracking-widest animate-pulse">
                Checking...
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
