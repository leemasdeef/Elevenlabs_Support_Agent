import {
  type Environment,
  type IssueCategory,
  type PlanTier,
  type ProductArea,
  type Severity,
  type TransportMode,
  type TriageTicket,
  type TriageTicketDraft,
  determineSeverityAndQueue,
  formatTicketAsMarkdown,
  redactTicketInput,
} from "@triage/shared";
import {
  Check,
  Clipboard,
  FileJson,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

interface TriageCardProps {
  draft: TriageTicketDraft;
  onChange: (patch: Partial<TriageTicketDraft>) => void;
  onReset: () => void;
  onSubmit: () => Promise<TriageTicket | null>;
  isSubmitting: boolean;
  submitError: string | null;
  lastCreated: TriageTicket | null;
}

const SEVERITY_STYLES: Record<Severity, string> = {
  P1: "border-rose-500/40 bg-rose-500/15 text-rose-300",
  P2: "border-amber-500/40 bg-amber-500/15 text-amber-300",
  P3: "border-sky-500/40 bg-sky-500/15 text-sky-300",
  P4: "border-zinc-700 bg-zinc-800 text-zinc-300",
};

export function TriageCard({
  draft,
  onChange,
  onReset,
  onSubmit,
  isSubmitting,
  submitError,
  lastCreated,
}: TriageCardProps) {
  const [copiedMode, setCopiedMode] = useState<"md" | "json" | null>(null);
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current !== null) {
        clearTimeout(copyTimeoutRef.current);
      }
    };
  }, []);

  const routing = determineSeverityAndQueue({
    productArea: draft.productArea,
    issueCategory: draft.issueCategory,
    environment: draft.environment,
    planTier: draft.planTier,
    errorCode: draft.errorCode,
    impactSummary: draft.impactSummary,
  });

  const draftRedaction = redactTicketInput(draft);
  const hasSeverityOverride =
    Boolean(draft.suggestedSeverity) &&
    draft.suggestedSeverity !== routing.severity;

  const checklist = [
    Boolean(draft.productArea),
    Boolean(draft.issueCategory),
    Boolean(draft.environment && draft.environment !== "unknown"),
    Boolean(draft.errorCode || draft.reproSteps),
    Boolean(draft.summary && draft.summary.length >= 10),
  ];
  const completedCount = checklist.filter(Boolean).length;

  const canSubmit =
    Boolean(draft.title && draft.title.trim().length >= 3) &&
    Boolean(draft.summary && draft.summary.trim().length >= 10);

  const copyPayload = async (mode: "md" | "json") => {
    const safeDraft = draftRedaction.data;
    const ticketForCopy: TriageTicket = lastCreated ?? {
      id: "DRAFT",
      createdAt: new Date().toISOString(),
      status: "open",
      severity: routing.severity,
      assignedQueue: routing.assignedQueue,
      routingReason: routing.routingReason,
      title: safeDraft.title ?? "Untitled support issue",
      summary: safeDraft.summary ?? "",
      productArea: safeDraft.productArea ?? "other",
      issueCategory: safeDraft.issueCategory ?? "unknown",
      environment: safeDraft.environment ?? "unknown",
      planTier: safeDraft.planTier ?? "unknown",
      errorCode: safeDraft.errorCode,
      transportMode: safeDraft.transportMode ?? "unknown",
      sdkOrClient: safeDraft.sdkOrClient,
      reproSteps: safeDraft.reproSteps,
      impactSummary: safeDraft.impactSummary,
      customerEmail: safeDraft.customerEmail || undefined,
      conversationId: safeDraft.conversationId,
      secretsRedacted: draftRedaction.redactionCount > 0 || undefined,
    };
    const text =
      mode === "md"
        ? formatTicketAsMarkdown(ticketForCopy)
        : JSON.stringify(ticketForCopy, null, 2);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMode(mode);
      if (copyTimeoutRef.current !== null) {
        clearTimeout(copyTimeoutRef.current);
      }
      copyTimeoutRef.current = setTimeout(() => {
        setCopiedMode(null);
        copyTimeoutRef.current = null;
      }, 2000);
    } catch {
      // Ignore clipboard write failures (e.g., permission denied or unavailable)
    }
  };

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5 shadow-xl">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-zinc-100">
            Live Triage Ticket
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Updated automatically by the agent&apos;s{" "}
            <code className="rounded bg-zinc-950 px-1 text-zinc-300">
              update_triage_card
            </code>{" "}
            client tool
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${SEVERITY_STYLES[routing.severity]}`}
          >
            {routing.severity}
          </span>
          <button
            type="button"
            onClick={onReset}
            title="Clear draft"
            className="rounded-lg border border-zinc-800 bg-zinc-950 p-1.5 text-zinc-400 transition hover:text-zinc-100"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="mt-4">
        <div className="mb-1.5 flex items-center justify-between text-[11px] text-zinc-400">
          <span>
            Queue: <code className="text-zinc-200">{routing.assignedQueue}</code>
          </span>
          <span>Diagnostics {completedCount}/5</span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-950">
          <div
            className="h-full rounded-full bg-indigo-500 transition-all duration-300"
            style={{ width: `${(completedCount / 5) * 100}%` }}
          />
        </div>
        <p className="mt-1.5 text-[11px] text-zinc-500">{routing.routingReason}</p>
        {hasSeverityOverride && (
          <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] text-amber-200">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span>
              Agent suggested <strong>{draft.suggestedSeverity}</strong> · Server
              rules enforce <strong>{routing.severity}</strong>
            </span>
          </p>
        )}
        {draft.conversationId && (
          <div className="mt-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-zinc-800 bg-zinc-950 px-2.5 py-0.5 text-[11px] text-zinc-400">
              Session:
              <code className="font-mono text-zinc-200">
                {draft.conversationId}
              </code>
            </span>
          </div>
        )}
      </div>

      <div className="mt-4 space-y-3 text-xs">
        <div>
          <label htmlFor="triage-title" className="mb-1 block text-zinc-400">
            Title
          </label>
          <input
            id="triage-title"
            type="text"
            value={draft.title ?? ""}
            onChange={(e) => onChange({ title: e.target.value })}
            placeholder="e.g., Post-call webhook returning 400 signature mismatch"
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label
              htmlFor="triage-product-area"
              className="mb-1 block text-zinc-400"
            >
              Product Area
            </label>
            <select
              id="triage-product-area"
              value={draft.productArea ?? "other"}
              onChange={(e) =>
                onChange({ productArea: e.target.value as ProductArea })
              }
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-zinc-100 focus:border-indigo-500 focus:outline-none"
            >
              <option value="elevenagents">ElevenAgents</option>
              <option value="tts">Text-to-Speech</option>
              <option value="stt">Speech-to-Text</option>
              <option value="voice_cloning">Voice Cloning</option>
              <option value="dubbing">Dubbing</option>
              <option value="webhooks">Webhooks</option>
              <option value="billing_auth">Billing / Auth</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div>
            <label
              htmlFor="triage-category"
              className="mb-1 block text-zinc-400"
            >
              Category
            </label>
            <select
              id="triage-category"
              value={draft.issueCategory ?? "unknown"}
              onChange={(e) =>
                onChange({ issueCategory: e.target.value as IssueCategory })
              }
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-zinc-100 focus:border-indigo-500 focus:outline-none"
            >
              <option value="unknown">Unknown</option>
              <option value="outage_or_5xx">Outage / 5xx</option>
              <option value="auth_or_rate_limit">Auth / 429</option>
              <option value="connection_failure">Connection Failure</option>
              <option value="webhook_failure">Webhook Failure</option>
              <option value="audio_or_latency">Audio / Latency</option>
              <option value="sdk_integration">SDK Integration</option>
              <option value="billing_quota">Billing / Quota</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div>
            <label
              htmlFor="triage-environment"
              className="mb-1 block text-zinc-400"
            >
              Environment
            </label>
            <select
              id="triage-environment"
              value={draft.environment ?? "unknown"}
              onChange={(e) =>
                onChange({ environment: e.target.value as Environment })
              }
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-2 text-zinc-100 focus:border-indigo-500 focus:outline-none"
            >
              <option value="unknown">Unknown</option>
              <option value="production">Production</option>
              <option value="staging">Staging</option>
              <option value="development">Development</option>
            </select>
          </div>
          <div>
            <label
              htmlFor="triage-plan-tier"
              className="mb-1 block text-zinc-400"
            >
              Plan Tier
            </label>
            <select
              id="triage-plan-tier"
              value={draft.planTier ?? "unknown"}
              onChange={(e) => onChange({ planTier: e.target.value as PlanTier })}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-2 text-zinc-100 focus:border-indigo-500 focus:outline-none"
            >
              <option value="unknown">Unknown</option>
              <option value="free">Free</option>
              <option value="starter">Starter</option>
              <option value="creator">Creator</option>
              <option value="pro">Pro</option>
              <option value="scale">Scale</option>
              <option value="business">Business</option>
              <option value="enterprise">Enterprise</option>
            </select>
          </div>
          <div>
            <label
              htmlFor="triage-transport"
              className="mb-1 block text-zinc-400"
            >
              Transport
            </label>
            <select
              id="triage-transport"
              value={draft.transportMode ?? "unknown"}
              onChange={(e) =>
                onChange({ transportMode: e.target.value as TransportMode })
              }
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-2 text-zinc-100 focus:border-indigo-500 focus:outline-none"
            >
              <option value="unknown">Unknown</option>
              <option value="webrtc">WebRTC</option>
              <option value="websocket">WebSocket</option>
              <option value="rest">REST</option>
              <option value="webhook">Webhook</option>
              <option value="dashboard">Dashboard</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label
              htmlFor="triage-error-code"
              className="mb-1 block text-zinc-400"
            >
              Error / Status Code
            </label>
            <input
              id="triage-error-code"
              type="text"
              value={draft.errorCode ?? ""}
              onChange={(e) => onChange({ errorCode: e.target.value })}
              placeholder="e.g., HTTP 429 or WS 1008"
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div>
            <label
              htmlFor="triage-customer-email"
              className="mb-1 block text-zinc-400"
            >
              Contact Email
            </label>
            <input
              id="triage-customer-email"
              type="email"
              value={draft.customerEmail ?? ""}
              onChange={(e) => onChange({ customerEmail: e.target.value })}
              placeholder="dev@company.com"
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label
              htmlFor="triage-sdk-client"
              className="mb-1 block text-zinc-400"
            >
              SDK / Client
            </label>
            <input
              id="triage-sdk-client"
              type="text"
              value={draft.sdkOrClient ?? ""}
              onChange={(e) => onChange({ sdkOrClient: e.target.value })}
              placeholder="e.g., @elevenlabs/react v1.26.8"
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div>
            <label
              htmlFor="triage-impact-summary"
              className="mb-1 block text-zinc-400"
            >
              Impact Summary
            </label>
            <input
              id="triage-impact-summary"
              type="text"
              value={draft.impactSummary ?? ""}
              onChange={(e) => onChange({ impactSummary: e.target.value })}
              placeholder="e.g., All live calls impacted"
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label htmlFor="triage-summary" className="mb-1 block text-zinc-400">
            Technical Summary
          </label>
          <textarea
            id="triage-summary"
            rows={3}
            value={draft.summary ?? ""}
            onChange={(e) => onChange({ summary: e.target.value })}
            placeholder="Concise description of symptoms, repro steps, and what was already checked..."
            className="w-full resize-none rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="triage-repro-steps"
            className="mb-1 block text-zinc-400"
          >
            Reproduction Steps
          </label>
          <textarea
            id="triage-repro-steps"
            rows={2}
            value={draft.reproSteps ?? ""}
            onChange={(e) => onChange({ reproSteps: e.target.value })}
            placeholder="1. Request signed URL... 2. Open WebRTC session..."
            className="w-full resize-none rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        {draftRedaction.redactionCount > 0 && (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-amber-200"
          >
            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span>
              Sensitive secret pattern detected in draft. It will be
              automatically redacted on submit.
            </span>
          </p>
        )}

        {submitError && (
          <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-rose-200">
            {submitError}
          </p>
        )}

        {lastCreated && (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-emerald-200">
            <p>
              Saved ticket <strong>{lastCreated.id}</strong> to queue{" "}
              <code className="rounded bg-black/30 px-1">
                {lastCreated.assignedQueue}
              </code>{" "}
              ({lastCreated.severity}).
            </p>
            {lastCreated.secretsRedacted && (
              <span className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-100">
                <ShieldCheck className="h-3 w-3" />
                Secrets automatically redacted
              </span>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            disabled={!canSubmit || isSubmitting}
            onClick={() => void onSubmit()}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2.5 text-xs font-medium text-white transition hover:bg-indigo-500 disabled:opacity-40"
          >
            <Send className="h-3.5 w-3.5" />
            {isSubmitting ? "Submitting..." : "Submit Escalation Ticket"}
          </button>
          <button
            type="button"
            onClick={() => void copyPayload("md")}
            title="Copy Markdown escalation handoff brief to clipboard"
            aria-label="Copy Markdown escalation handoff brief to clipboard"
            className="flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800 px-3 py-2.5 text-xs text-zinc-200 transition hover:bg-zinc-700"
          >
            {copiedMode === "md" ? (
              <Check className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <Clipboard className="h-3.5 w-3.5" />
            )}
            {copiedMode === "md" ? "Copied!" : "Copy MD"}
          </button>
          <button
            type="button"
            onClick={() => void copyPayload("json")}
            title="Copy structured JSON ticket payload to clipboard"
            aria-label="Copy structured JSON ticket payload to clipboard"
            className="flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800 px-3 py-2.5 text-xs text-zinc-200 transition hover:bg-zinc-700"
          >
            {copiedMode === "json" ? (
              <Check className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <FileJson className="h-3.5 w-3.5" />
            )}
            {copiedMode === "json" ? "Copied!" : "Copy JSON"}
          </button>
        </div>
      </div>
      {copiedMode && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-full border border-emerald-500/40 bg-emerald-950/95 px-4 py-2.5 text-xs font-medium text-emerald-100 shadow-lg shadow-emerald-950/50 backdrop-blur-sm"
        >
          <Check className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>
            {copiedMode === "md"
              ? "Copied! Markdown handoff copied to clipboard."
              : "Copied! JSON payload copied to clipboard."}
          </span>
        </div>
      )}
    </section>
  );
}
