"use client";

import { useCheckAvailability, Category } from '@/hooks/useCheckAvailability';
import { SearchInput } from '@/components/SearchInput';
import { CategoryCard } from '@/components/CategoryCard';
import { ScoreSummary } from '@/components/ScoreSummary';

export default function Home() {
  const { results, check, isChecking, currentQuery } = useCheckAvailability();
  
  const categories = Object.keys(results) as Category[];

  return (
    <main className="min-h-screen bg-gray-950 text-white selection:bg-indigo-500/30">
      <div className="max-w-6xl mx-auto px-6 py-24">
        {/* Header Section */}
        <div className="text-center mb-16 space-y-6">
          <h1 className="text-6xl font-black tracking-tighter bg-gradient-to-r from-white via-indigo-200 to-indigo-500 bg-clip-text text-transparent">
            Is it Taken?
          </h1>
          <p className="text-xl text-gray-400 max-w-2xl mx-auto leading-relaxed">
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
