import {
  type Severity,
  type TriageTicket,
  formatTicketAsMarkdown,
} from "@triage/shared";
import { Check, Clipboard, X } from "lucide-react";
import { useState } from "react";

interface TicketQueueDrawerProps {
  open: boolean;
  onClose: () => void;
  tickets: TriageTicket[];
}

const BADGE_CLASS: Record<Severity, string> = {
  P1: "border-rose-500/40 bg-rose-500/15 text-rose-300",
  P2: "border-amber-500/40 bg-amber-500/15 text-amber-300",
  P3: "border-sky-500/40 bg-sky-500/15 text-sky-300",
  P4: "border-zinc-700 bg-zinc-800 text-zinc-300",
};

export function TicketQueueDrawer({
  open,
  onClose,
  tickets,
}: TicketQueueDrawerProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (!open) return null;

  const copyTicket = async (ticket: TriageTicket) => {
    await navigator.clipboard.writeText(formatTicketAsMarkdown(ticket));
    setCopiedId(ticket.id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm">
      <aside className="flex h-full w-full max-w-md flex-col border-l border-zinc-800 bg-zinc-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              Submitted Triage Queue ({tickets.length})
            </h2>
            <p className="text-xs text-zinc-400">
              Persisted in local JSON store (.data/tickets.json)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-400 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          {tickets.length === 0 ? (
            <p className="text-xs text-zinc-500">
              No tickets submitted yet. Submit a triage draft to inspect the structured
              TSE handoff record here.
            </p>
          ) : (
            tickets.map((ticket) => (
              <div
                key={ticket.id}
                className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${BADGE_CLASS[ticket.severity]}`}
                    >
                      {ticket.severity}
                    </span>
                    <span className="font-mono text-[11px] text-zinc-400">
                      {ticket.id}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyTicket(ticket)}
                    className="rounded-md border border-zinc-700 bg-zinc-800 p-1 text-zinc-300 hover:bg-zinc-700"
                    title="Copy Markdown handoff"
                  >
                    {copiedId === ticket.id ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Clipboard className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>

                <h3 className="mt-2 text-sm font-medium text-zinc-100">
                  {ticket.title}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                  {ticket.summary}
                </p>

                <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                  <span className="rounded bg-zinc-950 px-2 py-0.5 text-zinc-300">
                    {ticket.assignedQueue}
                  </span>
                  <span className="rounded bg-zinc-950 px-2 py-0.5 text-zinc-400">
                    {ticket.productArea}
                  </span>
                  <span className="rounded bg-zinc-950 px-2 py-0.5 text-zinc-400">
                    {ticket.environment}
                  </span>
                  {ticket.errorCode && (
                    <span className="rounded bg-zinc-950 px-2 py-0.5 font-mono text-zinc-300">
                      {ticket.errorCode}
                    </span>
                  )}
                </div>

                {ticket.postCallAnalysis && (
                  <div className="mt-3 rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-2.5 text-[11px] text-emerald-200">
                    <p className="font-medium">
                      Post-call webhook attached (
                      {ticket.postCallAnalysis.callSuccessful ?? "unknown"})
                    </p>
                    {ticket.postCallAnalysis.transcriptSummary && (
                      <p className="mt-1 text-emerald-200/80">
                        {ticket.postCallAnalysis.transcriptSummary}
                      </p>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </aside>
    </div>
  );
}
