"use client";

import { useCheckAvailability, Category } from '@/hooks/useCheckAvailability';
import { SearchInput } from '@/components/SearchInput';
import { CategoryCard } from '@/components/CategoryCard';
import { ScoreSummary } from '@/components/ScoreSummary';
import { BYOKProvider, useBYOK } from '@/components/BYOKContext';
import { SettingsPanel } from '@/components/SettingsPanel';
import { Settings } from 'lucide-react';

function Header() {
  const { setSettingsOpen, config } = useBYOK();
  const hasActiveKey = Object.values(config).some((s) => s.enabled);
  return (
    <div className="relative text-center mb-16 space-y-4">
      <button 
        onClick={() => setSettingsOpen(true)}
        className="absolute top-0 right-0 p-2 text-paper/70 hover:text-paper hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brass focus-visible:ring-offset-2 focus-visible:ring-offset-[#1C1B19] rounded-full transition-colors"
        aria-label={hasActiveKey ? "Settings (your key is active)" : "Settings"}
      >
        <Settings className="w-6 h-6" />
        {hasActiveKey && (
          <span
            aria-hidden="true"
            className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-brass ring-2 ring-ledger"
          />
        )}
      </button>
      <h1 className="text-6xl font-black tracking-tight font-archivo uppercase text-paper">
        Is it Taken?
      </h1>
      <p className="text-lg text-paper/70 max-w-2xl mx-auto leading-relaxed font-archivo">
        Instantly verify brand name availability across global domains, social platforms, app stores, and linguistic risks.
      </p>
    </div>
  );
}

function MainContent() {
  const { results, check, isChecking, currentQuery } = useCheckAvailability();
  
  const categories = Object.keys(results) as Category[];

  return (
    <div className="max-w-6xl mx-auto px-6 py-24">
      <Header />

      {/* Input Shell */}
      <SearchInput onSearch={check} isLoading={isChecking} />

      {/* Results Area */}
      {currentQuery && (
        <div className="mt-20">
          <ScoreSummary results={results} isChecking={isChecking} queryName={currentQuery} />

          <div
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6"
            aria-live="polite"
            aria-label="Availability check results"
          >
            {categories.map(cat => (
              <CategoryCard key={cat} category={cat} state={results[cat]} queryName={currentQuery} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function Home() {
  return (
    <BYOKProvider>
      <main className="min-h-screen selection:bg-brass/30 text-paper relative">
        <MainContent />
        <SettingsPanel />
      </main>
    </BYOKProvider>
  );
}

