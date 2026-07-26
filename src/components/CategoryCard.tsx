import React from 'react';
import { EndpointState } from '@/hooks/useCheckAvailability';
import { CheckCircle2, XCircle, AlertTriangle, Loader2, ExternalLink } from 'lucide-react';

interface CategoryCardProps {
  category: string;
  state: EndpointState;
}

export function CategoryCard({ category, state }: CategoryCardProps) {
  const formatCategory = (cat: string) => {
    switch(cat) {
      case 'appstore': return 'App Store';
      case 'playstore': return 'Play Store';
      case 'github': return 'GitHub';
      default: return cat.charAt(0).toUpperCase() + cat.slice(1);
    }
  };

  const getStatusIcon = (status: string) => {
    if (status === 'available' || status === 'clear') return <CheckCircle2 className="w-5 h-5 text-emerald-500" />;
    if (status === 'taken' || status === 'flagged') return <XCircle className="w-5 h-5 text-rose-500" />;
    if (status === 'manual_check_required') return <AlertTriangle className="w-5 h-5 text-amber-500" />;
    return <AlertTriangle className="w-5 h-5 text-gray-500" />;
  };

  const getStatusColor = (status: string) => {
    if (status === 'available' || status === 'clear') return 'text-emerald-500 bg-emerald-500/10 border-emerald-500/20';
    if (status === 'taken' || status === 'flagged') return 'text-rose-500 bg-rose-500/10 border-rose-500/20';
    if (status === 'manual_check_required') return 'text-amber-500 bg-amber-500/10 border-amber-500/20';
    return 'text-gray-400 bg-gray-800/50 border-gray-700';
  };

  return (
    <div className="bg-gray-900/40 border border-gray-800 rounded-2xl p-6 backdrop-blur-xl hover:bg-gray-900/60 transition-all duration-300">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-semibold text-white tracking-wide">{formatCategory(category)}</h3>
        {state.status === 'loading' && <Loader2 className="w-5 h-5 text-indigo-500 animate-spin" />}
        {(state.status === 'resolved' || state.status === 'error') && state.data?.status && (
           <div className={`px-3 py-1 rounded-full text-xs font-medium border flex items-center gap-2 ${getStatusColor(state.data.status)}`}>
             {getStatusIcon(state.data.status)}
             {state.data.status.replace(/_/g, ' ').toUpperCase()}
           </div>
        )}
        {state.status === 'error' && !state.data?.status && (
           <div className="px-3 py-1 rounded-full text-xs font-medium border text-gray-400 bg-gray-800/50 border-gray-700">
             <AlertTriangle className="w-4 h-4 inline-block mr-1" />
             UNVERIFIED
           </div>
        )}
      </div>

      <div className="min-h-[80px]">
        {state.status === 'idle' && (
          <p className="text-gray-500 text-sm">Ready to check.</p>
        )}
        
        {state.status === 'loading' && (
          <div className="space-y-3 animate-pulse">
            <div className="h-4 bg-gray-800 rounded w-3/4"></div>
            <div className="h-4 bg-gray-800 rounded w-1/2"></div>
          </div>
        )}

        {(state.status === 'resolved' || state.status === 'error') && state.data && (
          <div className="space-y-4">
            {/* 1. AVAILABILITY SHAPE */}
            {(state.data.status === 'available' || state.data.status === 'taken') && state.data.details?.items && (
              <ul className="space-y-2">
                {state.data.details.items.map((item: any, i: number) => (
                  <li key={i} className="flex justify-between items-center text-sm">
                    <span className="text-gray-300">{item.platform || item.tld || item.id || 'Platform'}</span>
                    <span className={item.available ? 'text-emerald-400' : 'text-rose-400'}>
                      {item.available ? 'Available' : 'Taken'}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {/* 2. RISK SHAPE (Linguistic) */}
            {(state.data.status === 'flagged' || state.data.status === 'clear') && (
              <div className="space-y-3">
                {state.data.status === 'flagged' && state.data.details?.findings && (
                  <ul className="space-y-3">
                    {state.data.details.findings.map((f: any, i: number) => (
                      <li key={i} className="bg-rose-500/10 border border-rose-500/20 p-3 rounded-lg text-sm">
                        <div className="flex justify-between items-center mb-1">
                          <span className="font-semibold text-rose-400">{f.language}</span>
                          <span className="text-xs uppercase px-2 py-0.5 rounded bg-rose-500/20 text-rose-300">{f.severity}</span>
                        </div>
                        <p className="text-gray-300 text-xs leading-relaxed">{f.concern}</p>
                      </li>
                    ))}
                  </ul>
                )}
                {state.data.status === 'clear' && state.data.details?.findings?.length === 0 && (
                  <p className="text-emerald-400/80 text-sm">No significant risks detected across checked regions.</p>
                )}
                {typeof state.data.confidence === 'number' && (
                  <p className="text-xs text-gray-500 text-right mt-2">
                    Confidence: {Math.round(state.data.confidence * 100)}%
                  </p>
                )}
              </div>
            )}

            {/* 3. TRADEMARK SHAPE (Static Deep-link) */}
            {state.data.status === 'manual_check_required' && state.data.details?.searchUrl && (
              <div className="space-y-3">
                <p className="text-sm text-gray-400">{state.data.details.note}</p>
                <a 
                  href={state.data.details.searchUrl} 
                  target="_blank" 
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 text-sm text-indigo-400 hover:text-indigo-300 transition-colors"
                >
                  Search USPTO Database <ExternalLink className="w-4 h-4" />
                </a>
              </div>
            )}

            {/* Fallback for unverified */}
            {state.data.status === 'unverified' && (
              <p className="text-gray-500 text-sm">Check could not be completed reliably.</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
