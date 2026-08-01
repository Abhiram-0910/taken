"use client";

import { useCheckAvailability, Category } from '@/hooks/useCheckAvailability';
import { SearchInput } from '@/components/SearchInput';
import { CategoryCard } from '@/components/CategoryCard';
import { ScoreSummary } from '@/components/ScoreSummary';

export default function Home() {
  const { results, check, isChecking, currentQuery } = useCheckAvailability();
  
  const categories = Object.keys(results) as Category[];

  return (
    <main className="min-h-screen selection:bg-brass/30 text-paper">
      <div className="max-w-6xl mx-auto px-6 py-24">
        {/* Header Section */}
        <div className="text-center mb-16 space-y-4">
          <h1 className="text-6xl font-black tracking-tight font-archivo uppercase text-paper">
            Is it Taken?
          </h1>
          <p className="text-lg text-paper/70 max-w-2xl mx-auto leading-relaxed font-archivo">
            Instantly verify brand name availability across global domains, social platforms, app stores, and linguistic risks.
          </p>
        </div>

        {/* Input Shell */}
        <SearchInput onSearch={check} isLoading={isChecking} />

        {/* Results Area */}
        {currentQuery && (
          <div className="mt-20">
            <ScoreSummary results={results} isChecking={isChecking} />
            
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {categories.map(cat => (
                <CategoryCard key={cat} category={cat} state={results[cat]} />
              ))}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
