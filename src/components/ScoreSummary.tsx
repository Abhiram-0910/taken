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
    <div className="w-full bg-gradient-to-br from-indigo-900/40 to-purple-900/40 border border-indigo-500/30 rounded-3xl p-8 mb-12 backdrop-blur-xl relative overflow-hidden">
      <div className="absolute top-0 right-0 w-64 h-64 bg-indigo-500/10 blur-3xl rounded-full translate-x-1/2 -translate-y-1/2" />
      
      <div className="relative z-10 flex flex-col md:flex-row items-center justify-between gap-8">
        <div>
          <h2 className="text-4xl font-bold text-white mb-2 tracking-tight">
            Availability Score
          </h2>
          <p className="text-indigo-200/80 max-w-md">
            Aggregated metric across domains, social, stores, and linguistics.
          </p>
        </div>

        <div className="flex items-center gap-8">
          {/* Trademark Badge */}
          <div className="flex flex-col items-end">
            <span className="text-sm text-gray-400 mb-2 uppercase tracking-wider font-semibold">Trademark Status</span>
            {tmStatus === 'manual_check_required' ? (
              <span className="px-4 py-2 bg-amber-500/20 text-amber-400 border border-amber-500/30 rounded-xl text-sm font-medium flex items-center gap-2">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
                </span>
                Manual Review Needed
              </span>
            ) : (
               <span className="px-4 py-2 bg-gray-800 text-gray-400 rounded-xl text-sm font-medium animate-pulse">
                Checking...
              </span>
            )}
          </div>

          <div className="h-16 w-px bg-white/10 hidden md:block"></div>

          {/* Main Score */}
          <div className="text-center">
            <div className="relative inline-flex items-center justify-center">
              <svg className="w-24 h-24 transform -rotate-90">
                <circle cx="48" cy="48" r="40" stroke="currentColor" strokeWidth="8" fill="transparent" className="text-gray-800" />
                <circle 
                  cx="48" 
                  cy="48" 
                  r="40" 
                  stroke="currentColor" 
                  strokeWidth="8" 
                  fill="transparent" 
                  strokeDasharray={251.2} 
                  strokeDashoffset={251.2 - (251.2 * rawScore) / 100}
                  className={`${isLoading ? 'text-gray-500' : (rawScore > 75 ? 'text-emerald-500' : rawScore > 40 ? 'text-amber-500' : 'text-rose-500')} transition-all duration-1000 ease-out`} 
                />
              </svg>
              <span className="absolute text-3xl font-black text-white">
                {isLoading ? '--' : rawScore}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
