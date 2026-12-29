import {
  type Severity,
  type TicketStatus,
  type TriageTicket,
  computeTicketInsights,
  formatProductGapDigest,
  formatTicketAsMarkdown,
} from "@triage/shared";
import {
  AlertTriangle,
  BarChart3,
  Check,
  Clipboard,
  Inbox,
  Shield,
  Trash2,
  Webhook,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { deleteTicket, updateTicket } from "../api.js";

interface TicketQueueDrawerProps {
  open: boolean;
  onClose: () => void;
  tickets: TriageTicket[];
  onTicketUpdated: (ticket: TriageTicket) => void;
  onTicketDeleted: (id: string) => void;
  onOpenWebhookForTicket: (conversationId?: string) => void;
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
  onTicketUpdated,
  onTicketDeleted,
  onOpenWebhookForTicket,
}: TicketQueueDrawerProps) {
  const [activeTab, setActiveTab] = useState<"queue" | "insights">("queue");
  const [severityFilter, setSeverityFilter] = useState<"ALL" | Severity>("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | TicketStatus>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [digestCopied, setDigestCopied] = useState(false);
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});
  const [expandedNotes, setExpandedNotes] = useState<Record<string, boolean>>(
    {},
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const insights = useMemo(() => computeTicketInsights(tickets), [tickets]);
  const digestMarkdown = useMemo(
    () => formatProductGapDigest(insights),
    [insights],
  );

  const filteredTickets = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return tickets.filter((ticket) => {
      if (severityFilter !== "ALL" && ticket.severity !== severityFilter) {
        return false;
      }
      if (statusFilter !== "ALL" && ticket.status !== statusFilter) {
        return false;
      }
      if (!query) return true;
      const haystack = [
        ticket.id,
        ticket.title,
        ticket.summary,
        ticket.productArea,
        ticket.issueCategory,
        ticket.errorCode ?? "",
        ticket.conversationId ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [tickets, severityFilter, statusFilter, searchQuery]);

  if (!open) return null;

  const copyTicket = async (ticket: TriageTicket) => {
    await navigator.clipboard.writeText(formatTicketAsMarkdown(ticket));
    setCopiedId(ticket.id);
    window.setTimeout(() => setCopiedId(null), 1500);
  };

  const copyDigest = async () => {
    await navigator.clipboard.writeText(digestMarkdown);
    setDigestCopied(true);
    window.setTimeout(() => setDigestCopied(false), 1500);
  };

  const handleStatusChange = async (
    ticket: TriageTicket,
    status: TicketStatus,
  ) => {
    setActionError(null);
    setBusyId(ticket.id);
    try {
      const updated = await updateTicket(ticket.id, { status });
      onTicketUpdated(updated);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to update ticket status",
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveNotes = async (ticket: TriageTicket) => {
    setActionError(null);
    setBusyId(ticket.id);
    const resolutionNotes = notesDraft[ticket.id] ?? ticket.resolutionNotes ?? "";
    try {
      const updated = await updateTicket(ticket.id, { resolutionNotes });
      onTicketUpdated(updated);
      setNotesDraft((prev) => ({
        ...prev,
        [ticket.id]: updated.resolutionNotes ?? "",
      }));
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to save resolution notes",
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (ticket: TriageTicket) => {
    setActionError(null);
    setBusyId(ticket.id);
    try {
      await deleteTicket(ticket.id);
      onTicketDeleted(ticket.id);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to delete ticket",
      );
    } finally {
      setBusyId(null);
    }
  };

  const productAreaEntries = Object.entries(insights.byProductArea).sort(
    (a, b) => (b[1] ?? 0) - (a[1] ?? 0),
  );

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm"
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Submitted Triage Queue"
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-2xl flex-col border-l border-zinc-800 bg-zinc-950 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              TSE Queue &amp; Pattern Insights ({tickets.length})
            </h2>
            <p className="text-xs text-zinc-400">
              Persisted in local JSON store (.data/tickets.json)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close ticket queue"
            className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-400 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex gap-1 border-b border-zinc-800 px-5 pt-3">
          <button
            type="button"
            onClick={() => setActiveTab("queue")}
            className={`inline-flex items-center gap-1.5 rounded-t-lg border-x border-t px-3 py-2 text-xs font-medium transition ${
              activeTab === "queue"
                ? "border-zinc-700 bg-zinc-900 text-zinc-100"
                : "border-transparent text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Inbox className="h-3.5 w-3.5" />
            Queue ({tickets.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("insights")}
            className={`inline-flex items-center gap-1.5 rounded-t-lg border-x border-t px-3 py-2 text-xs font-medium transition ${
              activeTab === "insights"
                ? "border-zinc-700 bg-zinc-900 text-zinc-100"
                : "border-transparent text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            TSE Insights &amp; Product Gaps
            {insights.productGaps.length > 0 && (
              <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                {insights.productGaps.length}
              </span>
            )}
          </button>
        </div>

        {activeTab === "queue" ? (
          <>
            <div className="grid gap-2 border-b border-zinc-800 bg-zinc-900/40 px-5 py-3 sm:grid-cols-4">
              <input
                type="search"
                aria-label="Search tickets"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search ID, title, error..."
                className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-indigo-500 sm:col-span-2"
              />
              <select
                aria-label="Filter by severity"
                value={severityFilter}
                onChange={(e) =>
                  setSeverityFilter(e.target.value as "ALL" | Severity)
                }
                className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-indigo-500"
              >
                <option value="ALL">All severities</option>
                <option value="P1">P1</option>
                <option value="P2">P2</option>
                <option value="P3">P3</option>
                <option value="P4">P4</option>
              </select>
              <select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as "ALL" | TicketStatus)
                }
                className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-indigo-500"
              >
                <option value="ALL">All statuses</option>
                <option value="open">open</option>
                <option value="in_progress">in_progress</option>
                <option value="resolved">resolved</option>
              </select>
            </div>

            {actionError && (
              <div
                role="alert"
                className="mx-5 mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
              >
                {actionError}
              </div>
            )}

            <div className="flex-1 space-y-3 overflow-y-auto p-5">
              {filteredTickets.length === 0 ? (
                <p className="text-xs text-zinc-500">
                  {tickets.length === 0
                    ? "No tickets submitted yet. Submit a triage draft to inspect the structured TSE handoff record here."
                    : "No tickets match the current filters."}
                </p>
              ) : (
                filteredTickets.map((ticket) => {
                  const isNotesOpen =
                    expandedNotes[ticket.id] ?? Boolean(ticket.resolutionNotes);
                  const noteValue =
                    notesDraft[ticket.id] ?? ticket.resolutionNotes ?? "";
                  const isBusy = busyId === ticket.id;

                  return (
                    <div
                      key={ticket.id}
                      data-testid={`ticket-card-${ticket.id}`}
                      className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${BADGE_CLASS[ticket.severity]}`}
                          >
                            {ticket.severity}
                          </span>
                          <span className="font-mono text-[11px] text-zinc-400">
                            {ticket.id}
                          </span>
                          <select
                            aria-label={`Status for ${ticket.id}`}
                            value={ticket.status}
                            disabled={isBusy}
                            onChange={(e) =>
                              void handleStatusChange(
                                ticket,
                                e.target.value as TicketStatus,
                              )
                            }
                            className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-[11px] text-zinc-200 outline-none focus:border-indigo-500 disabled:opacity-50"
                          >
                            <option value="open">open</option>
                            <option value="in_progress">in_progress</option>
                            <option value="resolved">resolved</option>
                          </select>
                          {ticket.secretsRedacted && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                              <Shield className="h-3 w-3" />
                              secretsRedacted
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              onOpenWebhookForTicket(ticket.conversationId)
                            }
                            title="Test Webhook"
                            className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1 text-[11px] text-zinc-200 hover:bg-zinc-700"
                          >
                            <Webhook className="h-3 w-3" />
                            Test Webhook
                          </button>
                          <button
                            type="button"
                            onClick={() => void copyTicket(ticket)}
                            className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1 text-[11px] text-zinc-200 hover:bg-zinc-700"
                            title="Copy Markdown handoff"
                          >
                            {copiedId === ticket.id ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-400" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Clipboard className="h-3 w-3" />
                                Copy MD
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDelete(ticket)}
                            aria-label={`Delete ${ticket.id}`}
                            title="Delete ticket"
                            className="rounded-md border border-zinc-700 bg-zinc-800 p-1 text-zinc-400 hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300 disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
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
                          {ticket.issueCategory}
                        </span>
                        <span className="rounded bg-zinc-950 px-2 py-0.5 text-zinc-400">
                          {ticket.environment}
                        </span>
                        {ticket.errorCode && (
                          <span className="rounded bg-zinc-950 px-2 py-0.5 font-mono text-zinc-300">
                            {ticket.errorCode}
                          </span>
                        )}
                        {ticket.conversationId && (
                          <span className="rounded bg-zinc-950 px-2 py-0.5 font-mono text-indigo-300">
                            {ticket.conversationId}
                          </span>
                        )}
                      </div>

                      {ticket.postCallAnalysis && (
                        <div className="mt-3 rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-2.5 text-[11px] text-emerald-200">
                          <div className="flex flex-wrap items-center gap-2 font-medium">
                            <span>
                              Webhook:{" "}
                              {ticket.postCallAnalysis.eventType ??
                                "post_call_transcription"}
                            </span>
                            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px]">
                              {ticket.postCallAnalysis.callSuccessful ??
                                "unknown"}
                            </span>
                          </div>
                          {ticket.postCallAnalysis.failureReason && (
                            <p className="mt-1 font-mono text-rose-200">
                              failureReason:{" "}
                              {ticket.postCallAnalysis.failureReason}
                            </p>
                          )}
                          {ticket.postCallAnalysis.transcriptSummary && (
                            <p className="mt-1 text-emerald-200/80">
                              {ticket.postCallAnalysis.transcriptSummary}
                            </p>
                          )}
                          {ticket.postCallAnalysis.evaluations.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {ticket.postCallAnalysis.evaluations.map((ev) => (
                                <span
                                  key={ev.criteriaId}
                                  className={`rounded-full border px-2 py-0.5 text-[10px] ${
                                    ev.result === "success"
                                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                                      : ev.result === "failure"
                                        ? "border-rose-500/30 bg-rose-500/10 text-rose-300"
                                        : "border-zinc-600 bg-zinc-800 text-zinc-300"
                                  }`}
                                >
                                  {ev.criteriaId}: {ev.result}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      <div className="mt-3 border-t border-zinc-800/80 pt-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedNotes((prev) => ({
                              ...prev,
                              [ticket.id]: !isNotesOpen,
                            }))
                          }
                          className="text-[11px] font-medium text-indigo-300 hover:text-indigo-200"
                        >
                          {isNotesOpen
                            ? "Hide Resolution Notes"
                            : "Add / Edit Resolution Notes"}
                        </button>
                        {isNotesOpen && (
                          <div className="mt-2 space-y-2">
                            <textarea
                              aria-label={`Resolution notes for ${ticket.id}`}
                              value={noteValue}
                              onChange={(e) =>
                                setNotesDraft((prev) => ({
                                  ...prev,
                                  [ticket.id]: e.target.value,
                                }))
                              }
                              rows={2}
                              placeholder="Document root cause, fix, or engineering handoff notes..."
                              className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-indigo-500"
                            />
                            <div className="flex justify-end">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleSaveNotes(ticket)}
                                className="rounded-md bg-indigo-600 px-3 py-1 text-[11px] font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
                              >
                                Save Notes
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </>
        ) : (
          <div className="flex-1 space-y-5 overflow-y-auto p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-300">
                  Executive Snapshot
                </h3>
                <p className="text-[11px] text-zinc-500">
                  Deterministic clustering over (productArea, issueCategory)
                </p>
              </div>
              <button
                type="button"
                onClick={() => void copyDigest()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-600/20 px-3 py-1.5 text-xs font-medium text-indigo-200 transition hover:bg-indigo-600/30"
              >
                {digestCopied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    Digest Copied
                  </>
                ) : (
                  <>
                    <Clipboard className="h-3.5 w-3.5" />
                    Copy Engineering Gap Digest
                  </>
                )}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-3">
                <p className="text-[10px] uppercase text-zinc-400">Total</p>
                <p className="mt-1 text-lg font-semibold text-zinc-100">
                  {insights.totalTickets}
                </p>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-3">
                <p className="text-[10px] uppercase text-zinc-400">Open</p>
                <p className="mt-1 text-lg font-semibold text-amber-300">
                  {insights.openCount}
                </p>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-3">
                <p className="text-[10px] uppercase text-zinc-400">P1 Count</p>
                <p className="mt-1 text-lg font-semibold text-rose-300">
                  {insights.bySeverity.P1}
                </p>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-3">
                <p className="text-[10px] uppercase text-zinc-400">
                  Post-Call Enriched
                </p>
                <p className="mt-1 text-lg font-semibold text-emerald-300">
                  {insights.postCallEnrichedCount}
                </p>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5">
                <h4 className="text-[11px] font-semibold uppercase tracking-wide text-zinc-300">
                  Product Area Breakdown
                </h4>
                {productAreaEntries.length === 0 ? (
                  <p className="mt-2 text-xs text-zinc-500">No data yet.</p>
                ) : (
                  <ul className="mt-2 space-y-1.5 text-xs">
                    {productAreaEntries.map(([area, count]) => (
                      <li
                        key={area}
                        className="flex items-center justify-between text-zinc-300"
                      >
                        <span className="font-mono text-[11px]">{area}</span>
                        <span className="rounded bg-zinc-950 px-2 py-0.5 text-[11px] font-medium text-zinc-200">
                          {count}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5">
                <h4 className="text-[11px] font-semibold uppercase tracking-wide text-zinc-300">
                  Top Error Codes
                </h4>
                {insights.topErrorCodes.length === 0 ? (
                  <p className="mt-2 text-xs text-zinc-500">
                    No error codes recorded.
                  </p>
                ) : (
                  <ul className="mt-2 space-y-1.5 text-xs">
                    {insights.topErrorCodes.map((entry) => (
                      <li
                        key={entry.code}
                        className="flex items-center justify-between text-zinc-300"
                      >
                        <span className="font-mono text-[11px]">
                          {entry.code}
                        </span>
                        <span className="rounded bg-zinc-950 px-2 py-0.5 text-[11px] font-medium text-zinc-200">
                          {entry.count}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div>
              <h4 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-300">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                Product Gap Candidates ({insights.productGaps.length})
              </h4>
              {insights.productGaps.length === 0 ? (
                <p className="mt-2 text-xs text-zinc-500">
                  No recurring clusters (count ≥ 2) or P1 incidents detected.
                </p>
              ) : (
                <div className="mt-2.5 space-y-3">
                  {insights.productGaps.map((gap) => (
                    <div
                      key={gap.key}
                      data-testid={`product-gap-${gap.key}`}
                      className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${BADGE_CLASS[gap.highestSeverity]}`}
                          >
                            {gap.highestSeverity}
                          </span>
                          <span className="text-xs font-semibold text-zinc-100">
                            {gap.productArea} / {gap.issueCategory}
                          </span>
                        </div>
                        <span className="rounded-full bg-zinc-950 px-2 py-0.5 text-[11px] text-zinc-300">
                          {gap.count} {gap.count === 1 ? "ticket" : "tickets"}
                        </span>
                      </div>

                      <p className="mt-2 text-xs text-zinc-300">{gap.reason}</p>
                      <p className="mt-1.5 text-xs text-indigo-200/90">
                        <strong>Recommended Action:</strong>{" "}
                        {gap.recommendedAction}
                      </p>

                      <div className="mt-2.5 flex flex-wrap gap-1.5 text-[10px]">
                        {gap.ticketIds.map((id) => (
                          <span
                            key={id}
                            className="rounded bg-zinc-950 px-1.5 py-0.5 font-mono text-zinc-300"
                          >
                            {id}
                          </span>
                        ))}
                        {gap.errorCodes.map((code) => (
                          <span
                            key={code}
                            className="rounded border border-amber-500/20 bg-amber-500/10 px-1.5 py-0.5 font-mono text-amber-200"
                          >
                            {code}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
