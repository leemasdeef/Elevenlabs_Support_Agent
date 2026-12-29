import type { DocSuggestion } from "@triage/shared";
import { BookOpen, ExternalLink, FileText, Search } from "lucide-react";
import { type FormEvent, useState } from "react";
import { type KbDocFull, fetchKbDoc, searchKb } from "../api.js";
import { RunbookModal } from "./RunbookModal.js";

export interface SuggestedDocItem extends DocSuggestion {
  note?: string;
  snippet?: string;
}

interface DocSuggestionsProps {
  docs: SuggestedDocItem[];
  onReplaceDocs: (docs: SuggestedDocItem[]) => void;
}

export function DocSuggestions({ docs, onReplaceDocs }: DocSuggestionsProps) {
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [activeMeta, setActiveMeta] = useState<SuggestedDocItem | null>(null);
  const [activeDoc, setActiveDoc] = useState<KbDocFull | null>(null);
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);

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
          snippet: r.snippet,
        })),
      );
    } finally {
      setSearching(false);
    }
  };

  const handleOpenRunbook = async (doc: SuggestedDocItem) => {
    setActiveMeta(doc);
    setActiveDoc(null);
    setDocError(null);
    setLoadingDoc(true);
    setModalOpen(true);

    try {
      const fullDoc = await fetchKbDoc(doc.id);
      setActiveDoc(fullDoc);
    } catch (err) {
      setDocError(
        err instanceof Error ? err.message : "Failed to load runbook",
      );
    } finally {
      setLoadingDoc(false);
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
            placeholder="Search runbooks (e.g., twilio, ulaw, custom llm, hmac)..."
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
            <article
              key={doc.id}
              className="rounded-xl border border-zinc-800 bg-zinc-950 p-3 transition hover:border-indigo-500/50"
            >
              <h3 className="text-xs font-medium text-zinc-100">{doc.title}</h3>
              <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
                {doc.note ?? doc.snippet ?? doc.summary}
              </p>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleOpenRunbook(doc)}
                  className="inline-flex items-center gap-1 rounded-md border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-1 text-[11px] font-medium text-indigo-200 transition hover:bg-indigo-500/20"
                >
                  <FileText className="h-3 w-3" />
                  Read Runbook
                </button>
                <a
                  href={doc.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-300 transition hover:bg-zinc-800 hover:text-zinc-100"
                >
                  Official Docs
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </article>
          ))
        )}
      </div>

      <RunbookModal
        open={modalOpen}
        doc={activeDoc}
        loading={loadingDoc}
        error={docError}
        fallbackTitle={activeMeta?.title}
        fallbackUrl={activeMeta?.url}
        onClose={() => setModalOpen(false)}
      />
    </section>
  );
}
