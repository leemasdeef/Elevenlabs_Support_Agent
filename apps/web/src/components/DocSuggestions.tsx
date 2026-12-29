import type { DocSuggestion } from "@triage/shared";
import { BookOpen, ExternalLink, Search } from "lucide-react";
import { type FormEvent, useState } from "react";
import { searchKb } from "../api.js";

export interface SuggestedDocItem extends DocSuggestion {
  note?: string;
}

interface DocSuggestionsProps {
  docs: SuggestedDocItem[];
  onReplaceDocs: (docs: SuggestedDocItem[]) => void;
}

export function DocSuggestions({ docs, onReplaceDocs }: DocSuggestionsProps) {
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);

  const handleSearch = async (event: FormEvent) => {
    event.preventDefault();
    setSearching(true);
    try {
      const results = await searchKb(query);
      onReplaceDocs(
        results.map((r) => ({
          id: r.id,
          title: r.title,
          url: r.url,
          summary: r.summary,
          category: r.category,
        })),
      );
    } finally {
      setSearching(false);
    }
  };

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5 shadow-xl">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-indigo-400" />
          <h2 className="text-sm font-semibold text-zinc-100">
            KB &amp; Doc Suggestions
          </h2>
        </div>
      </div>

      <form onSubmit={handleSearch} className="mt-3 flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-500" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search runbooks (e.g., 429, signed url, hmac)..."
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-2 pl-8 pr-3 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={searching}
          className="rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-xs text-zinc-200 transition hover:bg-zinc-700"
        >
          Search
        </button>
      </form>

      <div className="mt-3 space-y-2.5">
        {docs.length === 0 ? (
          <p className="text-xs text-zinc-500">
            Relevant ElevenLabs troubleshooting docs appear here when the agent calls{" "}
            <code className="rounded bg-zinc-950 px-1 text-zinc-400">
              suggest_doc_link
            </code>{" "}
            or when you search above.
          </p>
        ) : (
          docs.map((doc) => (
            <a
              key={doc.id}
              href={doc.url}
              target="_blank"
              rel="noreferrer"
              className="group block rounded-xl border border-zinc-800 bg-zinc-950 p-3 transition hover:border-indigo-500/50"
            >
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-xs font-medium text-zinc-100 group-hover:text-indigo-300">
                  {doc.title}
                </h3>
                <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-500 group-hover:text-indigo-400" />
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
                {doc.note ?? doc.summary}
              </p>
            </a>
          ))
        )}
      </div>
    </section>
  );
}
