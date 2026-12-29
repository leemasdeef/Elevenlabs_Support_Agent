import type { TriageTicket } from "@triage/shared";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Send,
  Webhook,
  X,
  XCircle,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  type DiagnosticsConfig,
  type SimulateWebhookResult,
  fetchDiagnosticsConfig,
  simulateWebhook,
} from "../api.js";

interface WebhookWorkbenchModalProps {
  open: boolean;
  onClose: () => void;
  tickets: TriageTicket[];
  initialConversationId?: string;
  onWebhookSuccess?: (result: SimulateWebhookResult) => void;
}

export function WebhookWorkbenchModal({
  open,
  onClose,
  tickets,
  initialConversationId,
  onWebhookSuccess,
}: WebhookWorkbenchModalProps) {
  const [config, setConfig] = useState<DiagnosticsConfig | null>(null);
  const [conversationId, setConversationId] = useState(
    initialConversationId ?? "",
  );
  const [eventType, setEventType] = useState<
    "post_call_transcription" | "call_initiation_failure"
  >("post_call_transcription");
  const [callSuccessful, setCallSuccessful] = useState<
    "success" | "failure" | "unknown"
  >("success");
  const [transcriptSummary, setTranscriptSummary] = useState("");
  const [failureReason, setFailureReason] = useState("sip_trunk_timeout");
  const [tamperBody, setTamperBody] = useState(false);
  const [wrongSecret, setWrongSecret] = useState(false);
  const [expiredTimestamp, setExpiredTimestamp] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SimulateWebhookResult | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setResult(null);
    if (initialConversationId) {
      setConversationId(initialConversationId);
    } else if (!conversationId) {
      const firstWithConv = tickets.find((t) => Boolean(t.conversationId));
      setConversationId(firstWithConv?.conversationId ?? "conv_demo_p1_outage");
    }

    let cancelled = false;
    void fetchDiagnosticsConfig()
      .then((cfg) => {
        if (!cancelled) setConfig(cfg);
      })
      .catch(() => {
        if (!cancelled) setConfig(null);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialConversationId]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const ticketsWithConv = tickets.filter((t) => Boolean(t.conversationId));
  const simulatorDisabled = config?.webhookSimulatorEnabled === false;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedId = conversationId.trim();
    if (!trimmedId) {
      setError("Conversation ID is required.");
      return;
    }

    setSending(true);
    setError(null);
    try {
      const response = await simulateWebhook({
        conversationId: trimmedId,
        eventType,
        callSuccessful,
        transcriptSummary: transcriptSummary.trim() || undefined,
        failureReason:
          eventType === "call_initiation_failure"
            ? failureReason.trim() || undefined
            : undefined,
        tamperBody,
        wrongSecret,
        expiredTimestamp,
      });
      setResult(response);
      if (response.verified) {
        onWebhookSuccess?.(response);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to simulate webhook",
      );
      setResult(null);
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="webhook-workbench-title"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-zinc-800 px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-300 ring-1 ring-indigo-500/30">
              <Webhook className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="webhook-workbench-title"
                className="text-sm font-semibold text-zinc-100"
              >
                Webhook Lab — HMAC-SHA256 Workbench
              </h2>
              <p className="mt-0.5 text-xs text-zinc-400">
                Sign real raw payloads and dispatch through the server&apos;s
                verification pipeline.
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {config && (
              <span
                className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                  config.secretMode === "configured"
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                    : config.secretMode === "local_simulator"
                      ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
                      : "border-zinc-700 bg-zinc-800 text-zinc-400"
                }`}
              >
                Secret: {config.secretMode}
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close webhook workbench"
              className="rounded-lg border border-zinc-800 bg-zinc-950 p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <form
          onSubmit={(e) => void handleSend(e)}
          className="flex-1 space-y-4 overflow-y-auto px-5 py-4"
        >
          {simulatorDisabled && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              Webhook simulator is disabled in production.
            </div>
          )}

          {ticketsWithConv.length > 0 && (
            <div>
              <label
                htmlFor="wb-ticket-picker"
                className="block text-[11px] font-medium text-zinc-300"
              >
                Prefill from Existing Ticket
              </label>
              <select
                id="wb-ticket-picker"
                value={
                  ticketsWithConv.some(
                    (t) => t.conversationId === conversationId,
                  )
                    ? conversationId
                    : ""
                }
                onChange={(e) => {
                  if (e.target.value) setConversationId(e.target.value);
                }}
                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 outline-none focus:border-indigo-500"
              >
                <option value="">Custom conversation ID...</option>
                {ticketsWithConv.map((t) => (
                  <option key={t.id} value={t.conversationId}>
                    {t.id} — [{t.severity}] {t.title} ({t.conversationId})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="wb-conversation-id"
                className="block text-[11px] font-medium text-zinc-300"
              >
                Conversation ID
              </label>
              <input
                id="wb-conversation-id"
                type="text"
                value={conversationId}
                onChange={(e) => setConversationId(e.target.value)}
                placeholder="conv_demo_p1_outage"
                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label
                htmlFor="wb-event-type"
                className="block text-[11px] font-medium text-zinc-300"
              >
                Webhook Event Type
              </label>
              <select
                id="wb-event-type"
                value={eventType}
                onChange={(e) =>
                  setEventType(
                    e.target.value as
                      | "post_call_transcription"
                      | "call_initiation_failure",
                  )
                }
                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 outline-none focus:border-indigo-500"
              >
                <option value="post_call_transcription">
                  post_call_transcription
                </option>
                <option value="call_initiation_failure">
                  call_initiation_failure
                </option>
              </select>
            </div>
          </div>

          {eventType === "post_call_transcription" ? (
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="wb-call-successful"
                  className="block text-[11px] font-medium text-zinc-300"
                >
                  Call Outcome
                </label>
                <select
                  id="wb-call-successful"
                  value={callSuccessful}
                  onChange={(e) =>
                    setCallSuccessful(
                      e.target.value as "success" | "failure" | "unknown",
                    )
                  }
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 outline-none focus:border-indigo-500"
                >
                  <option value="success">success</option>
                  <option value="failure">failure</option>
                  <option value="unknown">unknown</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label
                  htmlFor="wb-transcript-summary"
                  className="block text-[11px] font-medium text-zinc-300"
                >
                  Transcript Summary (optional)
                </label>
                <input
                  id="wb-transcript-summary"
                  type="text"
                  value={transcriptSummary}
                  onChange={(e) => setTranscriptSummary(e.target.value)}
                  placeholder="Defaults to realistic diagnostics summary..."
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 outline-none focus:border-indigo-500"
                />
              </div>
            </div>
          ) : (
            <div>
              <label
                htmlFor="wb-failure-reason"
                className="block text-[11px] font-medium text-zinc-300"
              >
                Failure Reason
              </label>
              <input
                id="wb-failure-reason"
                type="text"
                value={failureReason}
                onChange={(e) => setFailureReason(e.target.value)}
                placeholder="sip_trunk_timeout"
                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 outline-none focus:border-indigo-500"
              />
            </div>
          )}

          <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
            <p className="text-[11px] font-medium text-zinc-300">
              Fault Injection (test HMAC rejection paths)
            </p>
            <div className="mt-2 flex flex-wrap gap-4 text-xs text-zinc-300">
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={tamperBody}
                  onChange={(e) => setTamperBody(e.target.checked)}
                  className="rounded border-zinc-700 bg-zinc-900 accent-rose-500"
                />
                Tamper raw body
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={wrongSecret}
                  onChange={(e) => setWrongSecret(e.target.checked)}
                  className="rounded border-zinc-700 bg-zinc-900 accent-rose-500"
                />
                Wrong secret
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={expiredTimestamp}
                  onChange={(e) => setExpiredTimestamp(e.target.checked)}
                  className="rounded border-zinc-700 bg-zinc-900 accent-rose-500"
                />
                Expired timestamp (35m)
              </label>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200"
            >
              {error}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={sending || simulatorDisabled || !conversationId.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {sending ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Sending...
                </>
              ) : (
                <>
                  <Send className="h-3.5 w-3.5" />
                  Send Signed Webhook
                </>
              )}
            </button>
          </div>

          {result && (
            <div
              data-testid="webhook-result"
              className={`space-y-3 rounded-xl border p-4 text-xs ${
                result.verified
                  ? "border-emerald-500/30 bg-emerald-500/5"
                  : "border-rose-500/30 bg-rose-500/5"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {result.verified ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 font-semibold text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {result.webhookStatus} Verified
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 py-0.5 font-semibold text-rose-300">
                      <XCircle className="h-3.5 w-3.5" />
                      {result.webhookStatus} Rejected
                    </span>
                  )}
                  <span className="rounded bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-300">
                    mode: {result.secretMode}
                  </span>
                </div>
                {result.matchedTicket && (
                  <span className="font-mono text-[11px] text-emerald-300">
                    Enriched {result.matchedTicket.id}
                  </span>
                )}
              </div>

              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                  ElevenLabs-Signature Header
                </p>
                <pre className="mt-1 overflow-x-auto rounded-lg border border-zinc-800 bg-zinc-950 p-2 font-mono text-[11px] text-zinc-200">
                  {result.signatureHeader}
                </pre>
              </div>

              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                  Server Response
                </p>
                <pre className="mt-1 overflow-x-auto rounded-lg border border-zinc-800 bg-zinc-950 p-2 font-mono text-[11px] text-zinc-200">
                  {JSON.stringify(result.webhookResponse, null, 2)}
                </pre>
              </div>

              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                  Transmitted Raw Payload Bytes ({result.rawPayload.length}{" "}
                  chars)
                </p>
                <pre className="mt-1 max-h-40 overflow-auto rounded-lg border border-zinc-800 bg-zinc-950 p-2 font-mono text-[10px] leading-relaxed text-zinc-300">
                  {result.rawPayload}
                </pre>
              </div>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
