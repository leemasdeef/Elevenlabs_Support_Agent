import { useConversation } from "@elevenlabs/react";
import {
  type DocSuggestion,
  KB_DOC_INDEX,
  type TriageTicketDraft,
  TriageTicketDraftSchema,
} from "@triage/shared";
import {
  AlertCircle,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  PhoneOff,
  Send,
  Sparkles,
} from "lucide-react";
import { type FormEvent, useCallback, useRef, useState } from "react";
import { fetchSignedUrl } from "../api.js";

export interface TranscriptEntry {
  id: string;
  speaker: "user" | "agent" | "system";
  text: string;
  timestamp: string;
}

interface AgentPanelProps {
  apiReady: boolean;
  onDraftUpdate: (patch: Partial<TriageTicketDraft>) => void;
  onDocSuggested: (doc: DocSuggestion, note?: string) => void;
  onConversationId: (id: string) => void;
  onLoadScenario: (scenario: "p1" | "webhook" | "security") => void;
}

export function AgentPanel({
  apiReady,
  onDraftUpdate,
  onDocSuggested,
  onConversationId,
  onLoadScenario,
}: AgentPanelProps) {
  const [textOnly, setTextOnly] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [draftMessage, setDraftMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const listEndRef = useRef<HTMLDivElement | null>(null);

  const appendEntry = useCallback(
    (speaker: TranscriptEntry["speaker"], text: string) => {
      setTranscript((prev) => [
        ...prev,
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          speaker,
          text,
          timestamp: new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
        },
      ]);
      requestAnimationFrame(() => {
        listEndRef.current?.scrollIntoView({ behavior: "smooth" });
      });
    },
    [],
  );

  const conversation = useConversation({
    textOnly,
    onConnect: ({ conversationId }) => {
      setError(null);
      if (conversationId) {
        onConversationId(conversationId);
      }
      appendEntry(
        "system",
        `Connected (${textOnly ? "text-only chat" : "voice"}) — session ${conversationId ?? "active"}.`,
      );
    },
    onDisconnect: () => {
      appendEntry("system", "Session ended.");
    },
    onMessage: (payload) => {
      const speaker = payload.source === "user" ? "user" : "agent";
      appendEntry(speaker, payload.message);
    },
    onError: (message) => {
      setError(typeof message === "string" ? message : "Conversation error");
    },
    clientTools: {
      update_triage_card: async (params: Record<string, unknown>) => {
        const parsed = TriageTicketDraftSchema.safeParse(params);
        if (parsed.success) {
          onDraftUpdate(parsed.data);
        }
        return "Triage card updated.";
      },
      suggest_doc_link: async (params: { id?: string; note?: string }) => {
        const doc = KB_DOC_INDEX.find((item) => item.id === params.id);
        if (doc) {
          onDocSuggested(
            {
              id: doc.id,
              title: doc.title,
              url: doc.url,
              summary: doc.summary,
              category: doc.category,
            },
            params.note,
          );
        }
        return doc ? `Displayed ${doc.title}` : "Doc ID not found";
      },
    },
  });

  const isConnected = conversation.status === "connected";
  const isConnecting = conversation.status === "connecting";

  const handleStart = useCallback(async () => {
    setError(null);
    try {
      if (!textOnly) {
        await navigator.mediaDevices.getUserMedia({ audio: true });
      }
      const signedUrl = await fetchSignedUrl();
      await conversation.startSession({ signedUrl });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to start conversation",
      );
    }
  }, [conversation, textOnly]);

  const handleEnd = useCallback(async () => {
    try {
      await conversation.endSession();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to end session");
    }
  }, [conversation]);

  const handleSendText = useCallback(
    (event: FormEvent) => {
      event.preventDefault();
      const trimmed = draftMessage.trim();
      if (!trimmed || !isConnected) return;
      conversation.sendUserMessage(trimmed);
      appendEntry("user", trimmed);
      setDraftMessage("");
    },
    [appendEntry, conversation, draftMessage, isConnected],
  );

  const toggleMute = useCallback(() => {
    const next = !isMuted;
    setIsMuted(next);
    conversation.setVolume({ volume: next ? 0 : 1 });
  }, [conversation, isMuted]);

  const statusColor = isConnected
    ? "bg-emerald-500"
    : isConnecting
      ? "bg-amber-400"
      : "bg-zinc-600";

  return (
    <section className="flex h-[calc(100vh-8.5rem)] min-h-[540px] flex-col rounded-2xl border border-zinc-800 bg-zinc-900/70 shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 px-5 py-4">
        <div className="flex items-center gap-3">
          <span className={`h-2.5 w-2.5 rounded-full ${statusColor}`} />
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              ElevenAgents Triage Console
            </h2>
            <p className="text-xs text-zinc-400">
              {isConnected
                ? conversation.isSpeaking
                  ? "Agent is speaking..."
                  : "Connected and listening"
                : isConnecting
                  ? "Requesting signed URL..."
                  : "Disconnected"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-xs">
            <button
              type="button"
              disabled={isConnected || isConnecting}
              onClick={() => setTextOnly(true)}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 transition ${
                textOnly
                  ? "bg-zinc-800 text-zinc-100"
                  : "text-zinc-400 hover:text-zinc-200"
              } disabled:opacity-50`}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              Text
            </button>
            <button
              type="button"
              disabled={isConnected || isConnecting}
              onClick={() => setTextOnly(false)}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 transition ${
                !textOnly
                  ? "bg-zinc-800 text-zinc-100"
                  : "text-zinc-400 hover:text-zinc-200"
              } disabled:opacity-50`}
            >
              <Mic className="h-3.5 w-3.5" />
              Voice
            </button>
          </div>

          {isConnected && !textOnly && (
            <button
              type="button"
              onClick={toggleMute}
              className="rounded-lg border border-zinc-700 bg-zinc-800 p-2 text-zinc-200 transition hover:bg-zinc-700"
              title={isMuted ? "Unmute agent audio" : "Mute agent audio"}
            >
              {isMuted ? (
                <MicOff className="h-4 w-4 text-amber-400" />
              ) : (
                <Mic className="h-4 w-4" />
              )}
            </button>
          )}

          {isConnected ? (
            <button
              type="button"
              onClick={handleEnd}
              className="flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-rose-500"
            >
              <PhoneOff className="h-3.5 w-3.5" />
              End
            </button>
          ) : (
            <button
              type="button"
              disabled={isConnecting}
              onClick={handleStart}
              className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-indigo-500 disabled:opacity-60"
            >
              {isConnecting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : textOnly ? (
                <MessageSquare className="h-3.5 w-3.5" />
              ) : (
                <Mic className="h-3.5 w-3.5" />
              )}
              {isConnecting ? "Connecting" : "Start Triage"}
            </button>
          )}
        </div>
      </div>

      {!apiReady && (
        <div className="mx-5 mt-4 flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <p className="font-medium">Live agent credentials not configured yet</p>
            <p className="mt-0.5 text-amber-200/80">
              Add <code className="rounded bg-black/30 px-1">ELEVENLABS_API_KEY</code> and{" "}
              <code className="rounded bg-black/30 px-1">ELEVENLABS_AGENT_ID</code> to{" "}
              <code className="rounded bg-black/30 px-1">.env</code> for live sessions, or
              preview the triage & ticket routing workflow using the sample scenarios below.
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="mx-5 mt-3 flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-5 py-4">
        {transcript.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <div className="mb-3 rounded-2xl border border-zinc-800 bg-zinc-950 p-3 text-indigo-400">
              <Sparkles className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-medium text-zinc-200">
              Ready to triage an ElevenLabs support issue
            </h3>
            <p className="mt-1 max-w-md text-xs text-zinc-400">
              Connect via Text or Voice to talk to the ElevenAgents triage assistant. As it
              gathers diagnostics, client tools update the ticket card and doc panel on the
              right.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => onLoadScenario("p1")}
                className="rounded-lg border border-zinc-700 bg-zinc-800/80 px-3 py-1.5 text-xs text-zinc-200 transition hover:border-rose-500/60 hover:bg-zinc-800"
              >
                Preview P1 Outage
              </button>
              <button
                type="button"
                onClick={() => onLoadScenario("webhook")}
                className="rounded-lg border border-zinc-700 bg-zinc-800/80 px-3 py-1.5 text-xs text-zinc-200 transition hover:border-indigo-500/60 hover:bg-zinc-800"
              >
                Preview Webhook HMAC
              </button>
              <button
                type="button"
                onClick={() => onLoadScenario("security")}
                className="rounded-lg border border-zinc-700 bg-zinc-800/80 px-3 py-1.5 text-xs text-zinc-200 transition hover:border-amber-500/60 hover:bg-zinc-800"
              >
                Preview 401 Auth Triage
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {transcript.map((entry) => (
              <div
                key={entry.id}
                className={`flex flex-col ${
                  entry.speaker === "user"
                    ? "items-end"
                    : entry.speaker === "system"
                      ? "items-center"
                      : "items-start"
                }`}
              >
                {entry.speaker === "system" ? (
                  <span className="rounded-full border border-zinc-800 bg-zinc-950 px-3 py-1 text-[11px] text-zinc-400">
                    {entry.text}
                  </span>
                ) : (
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                      entry.speaker === "user"
                        ? "bg-indigo-600 text-white"
                        : "border border-zinc-800 bg-zinc-950 text-zinc-100"
                    }`}
                  >
                    <p>{entry.text}</p>
                    <span
                      className={`mt-1 block text-[10px] ${
                        entry.speaker === "user"
                          ? "text-indigo-200/80"
                          : "text-zinc-500"
                      }`}
                    >
                      {entry.speaker === "user" ? "You" : "Triage Agent"} ·{" "}
                      {entry.timestamp}
                    </span>
                  </div>
                )}
              </div>
            ))}
            <div ref={listEndRef} />
          </div>
        )}
      </div>

      <form
        onSubmit={handleSendText}
        className="flex items-center gap-2 border-t border-zinc-800 px-4 py-3"
      >
        <input
          type="text"
          value={draftMessage}
          onChange={(e) => setDraftMessage(e.target.value)}
          disabled={!isConnected}
          placeholder={
            isConnected
              ? "Describe your ElevenLabs issue (never paste raw API keys)..."
              : "Connect to start chatting with the triage agent"
          }
          className="flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={!isConnected || !draftMessage.trim()}
          className="flex items-center gap-1.5 rounded-xl bg-zinc-800 px-3.5 py-2.5 text-xs font-medium text-zinc-100 transition hover:bg-zinc-700 disabled:opacity-40"
        >
          <Send className="h-3.5 w-3.5" />
          Send
        </button>
      </form>
    </section>
  );
}
