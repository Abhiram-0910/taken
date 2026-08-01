import React, { useState } from 'react';
import { Search } from 'lucide-react';

interface SearchInputProps {
  onSearch: (name: string) => void;
  isLoading: boolean;
}

export function SearchInput({ onSearch, isLoading }: SearchInputProps) {
  const [query, setQuery] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim()) {
      onSearch(query.trim());
    }
  };

  return (
    <form onSubmit={handleSubmit} className="w-full max-w-2xl mx-auto relative group">
      <div className="absolute inset-y-0 left-4 flex items-center pointer-events-none">
        <Search className="h-5 w-5 text-ink/40 group-focus-within:text-brass transition-colors" />
      </div>
      <input
        type="text"
        className="w-full pl-12 pr-32 py-4 bg-paper border border-[#e5dfd3] rounded-sm text-lg text-ink placeholder-ink/40 focus:outline-none focus:ring-2 focus:ring-brass focus:border-transparent transition-all shadow-md font-archivo"
        placeholder="Enter a brand name to check..."
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        disabled={isLoading}
      />
      <button
        type="submit"
        disabled={isLoading || !query.trim()}
        className="absolute inset-y-2 right-2 px-6 bg-brass hover:bg-[#c29d63] disabled:bg-[#d6cfbe] disabled:text-ink/40 text-ink font-bold rounded-sm transition-all font-archivo tracking-wide uppercase text-sm"
      >
        {isLoading ? 'Checking...' : 'Check'}
      </button>
    </form>
  );
}
