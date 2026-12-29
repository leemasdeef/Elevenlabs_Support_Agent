import {
  type DocSuggestion,
  KB_DOC_INDEX,
  type TriageTicket,
  type TriageTicketDraft,
} from "@triage/shared";
import { Inbox, ShieldCheck, Webhook } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  type SessionStatus,
  fetchSessionStatus,
  fetchTickets,
  submitTicket,
} from "./api.js";
import { AgentPanel } from "./components/AgentPanel.js";
import {
  DocSuggestions,
  type SuggestedDocItem,
} from "./components/DocSuggestions.js";
import { TicketQueueDrawer } from "./components/TicketQueueDrawer.js";
import { TriageCard } from "./components/TriageCard.js";
import { WebhookWorkbenchModal } from "./components/WebhookWorkbenchModal.js";

export function App() {
  const [status, setStatus] = useState<SessionStatus>({
    apiKeyConfigured: false,
    agentIdConfigured: false,
    webhookSecretConfigured: false,
  });
  const [draft, setDraft] = useState<TriageTicketDraft>({});
  const [docs, setDocs] = useState<SuggestedDocItem[]>([]);
  const [tickets, setTickets] = useState<TriageTicket[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [webhookModalOpen, setWebhookModalOpen] = useState(false);
  const [webhookConversationId, setWebhookConversationId] = useState<
    string | undefined
  >(undefined);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [lastCreated, setLastCreated] = useState<TriageTicket | null>(null);

  const refreshTickets = useCallback(() => {
    void fetchTickets()
      .then(setTickets)
      .catch(() => {
        // Ignore transient refresh error
      });
  }, []);

  useEffect(() => {
    void fetchSessionStatus()
      .then(setStatus)
      .catch(() => {
        // Server may still be starting
      });
    refreshTickets();
  }, [refreshTickets]);

  const mergeDraft = useCallback((patch: Partial<TriageTicketDraft>) => {
    setLastCreated(null);
    setDraft((prev) => ({ ...prev, ...patch }));
  }, []);

  const addSuggestedDoc = useCallback((doc: DocSuggestion, note?: string) => {
    setDocs((prev) => {
      const next = prev.filter((item) => item.id !== doc.id);
      return [{ ...doc, note }, ...next];
    });
  }, []);

  const handleLoadScenario = useCallback(
    (scenario: "p1" | "webhook" | "security") => {
      setLastCreated(null);
      setSubmitError(null);
      if (scenario === "p1") {
        setDraft({
          title: "Production ElevenAgents returning 503 on all voice calls",
          summary:
            "Starting ~10 minutes ago, all production voice sessions fail with HTTP 503 while minting signed URLs. Affecting all live customer calls on Enterprise tier.",
          productArea: "elevenagents",
          issueCategory: "outage_or_5xx",
          environment: "production",
          planTier: "enterprise",
          transportMode: "webrtc",
          errorCode: "HTTP 503",
          impactSummary: "All traffic impacted across live support lines.",
          sdkOrClient: "@elevenlabs/react v1.26.8",
          conversationId: "conv_demo_p1_outage",
        });
        const doc = KB_DOC_INDEX.find(
          (item) => item.id === "agents-connections-and-signed-urls",
        );
        if (doc) addSuggestedDoc(doc, "Verify signed URL TTL and transport fallback.");
      } else if (scenario === "webhook") {
        setDraft({
          title: "Post-call webhook failing HMAC verification (400)",
          summary:
            "Express backend rejects post_call_transcription events with 400 Invalid signature. Global express.json() middleware is mounted before the webhook route.",
          productArea: "webhooks",
          issueCategory: "webhook_failure",
          environment: "staging",
          planTier: "pro",
          transportMode: "webhook",
          errorCode: "HTTP 400",
          sdkOrClient: "@elevenlabs/elevenlabs-js",
          conversationId: "conv_demo_webhook_hmac",
        });
        const doc = KB_DOC_INDEX.find((item) => item.id === "webhooks-and-hmac");
        if (doc) {
          addSuggestedDoc(
            doc,
            "Mount express.raw() before express.json() so constructEvent validates exact raw bytes.",
          );
        }
      } else {
        setDraft({
          title: "Intermittent 401 Unauthorized on scoped API key",
          summary:
            "Developer receives 401 when requesting signed URLs in production after rotating to a scoped API key. Advised not to paste raw key in chat.",
          productArea: "billing_auth",
          issueCategory: "auth_or_rate_limit",
          environment: "production",
          planTier: "creator",
          transportMode: "rest",
          errorCode: "HTTP 401",
          sdkOrClient: "curl / Node fetch",
          conversationId: "conv_demo_401_auth",
        });
        const doc = KB_DOC_INDEX.find(
          (item) => item.id === "auth-and-rate-limits",
        );
        if (doc) {
          addSuggestedDoc(
            doc,
            "Verify xi-api-key header and Conversational AI scope permissions.",
          );
        }
      }
    },
    [addSuggestedDoc],
  );

  const handleSubmit = useCallback(async () => {
    setSubmitError(null);
    if (!draft.title || !draft.summary) {
      setSubmitError("Title and summary are required.");
      return null;
    }
    setIsSubmitting(true);
    try {
      const created = await submitTicket({
        ...draft,
        title: draft.title,
        summary: draft.summary,
      });
      setLastCreated(created);
      setTickets((prev) => [created, ...prev]);
      return created;
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : "Failed to submit ticket",
      );
      return null;
    } finally {
      setIsSubmitting(false);
    }
  }, [draft]);

  const apiReady = status.apiKeyConfigured && status.agentIdConfigured;

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="sticky top-0 z-30 border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-6 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-600/20 text-indigo-400 ring-1 ring-indigo-500/30">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-sm font-semibold tracking-tight text-zinc-100">
                ElevenLabs Support Triage Agent
              </h1>
              <p className="text-[11px] text-zinc-400">
                ElevenAgents demo · TSE Application Portfolio
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-[11px]">
            <span
              className={`rounded-full border px-2.5 py-1 ${
                status.apiKeyConfigured
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                  : "border-zinc-800 bg-zinc-900 text-zinc-400"
              }`}
            >
              API Key {status.apiKeyConfigured ? "Ready" : "Not Set"}
            </span>
            <span
              className={`rounded-full border px-2.5 py-1 ${
                status.agentIdConfigured
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                  : "border-zinc-800 bg-zinc-900 text-zinc-400"
              }`}
            >
              Agent {status.agentIdConfigured ? "Ready" : "Not Set"}
            </span>
            <button
              type="button"
              onClick={() => {
                setWebhookConversationId(undefined);
                setWebhookModalOpen(true);
              }}
              className="ml-1 flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-600/15 px-3 py-1.5 text-xs font-medium text-indigo-200 transition hover:bg-indigo-600/25"
            >
              <Webhook className="h-3.5 w-3.5" />
              Webhook Lab
            </button>
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800"
            >
              <Inbox className="h-3.5 w-3.5" />
              Tickets ({tickets.length})
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-7xl gap-5 px-6 py-5 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <AgentPanel
            apiReady={apiReady}
            onDraftUpdate={mergeDraft}
            onDocSuggested={addSuggestedDoc}
            onConversationId={(conversationId) => mergeDraft({ conversationId })}
            onLoadScenario={handleLoadScenario}
          />
        </div>
        <div className="space-y-5 lg:col-span-5">
          <TriageCard
            draft={draft}
            onChange={mergeDraft}
            onReset={() => {
              setDraft({});
              setLastCreated(null);
              setSubmitError(null);
            }}
            onSubmit={handleSubmit}
            isSubmitting={isSubmitting}
            submitError={submitError}
            lastCreated={lastCreated}
          />
          <DocSuggestions docs={docs} onReplaceDocs={setDocs} />
        </div>
      </main>

      <TicketQueueDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        tickets={tickets}
        onTicketUpdated={(updated) => {
          setTickets((prev) =>
            prev.map((item) => (item.id === updated.id ? updated : item)),
          );
          if (lastCreated?.id === updated.id) {
            setLastCreated(updated);
          }
        }}
        onTicketDeleted={(id) => {
          setTickets((prev) => prev.filter((item) => item.id !== id));
          if (lastCreated?.id === id) {
            setLastCreated(null);
          }
        }}
        onOpenWebhookForTicket={(conversationId) => {
          setDrawerOpen(false);
          setWebhookConversationId(conversationId);
          setWebhookModalOpen(true);
        }}
      />

      <WebhookWorkbenchModal
        open={webhookModalOpen}
        onClose={() => setWebhookModalOpen(false)}
        tickets={tickets}
        initialConversationId={webhookConversationId}
        onWebhookSuccess={() => {
          refreshTickets();
        }}
      />
    </div>
  );
}
