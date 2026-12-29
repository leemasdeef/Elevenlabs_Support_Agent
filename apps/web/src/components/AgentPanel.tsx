import { useConversation } from "@elevenlabs/react";
import {
  type DocSuggestion,
  KB_DOC_INDEX,
  type TriageTicketDraft,
  redactSecrets,
} from "@triage/shared";
import {
  AlertCircle,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  Send,
  ShieldAlert,
  Sparkles,
  Volume2,
  VolumeX,
  Wrench,
} from "lucide-react";
import { type FormEvent, useCallback, useRef, useState } from "react";
import { fetchSignedUrl, fetchWebrtcToken } from "../api.js";
import { sanitizeTriageToolParams } from "../triage-tools.js";

type TransportMode = "text" | "voice-webrtc" | "voice-websocket";

const TRANSPORT_META: Record<
  TransportMode,
  { label: string; connectedLabel: string; hint: string }
> = {
  text: {
    label: "Text",
    connectedLabel: "text-only · WebSocket",
    hint: "Text mode saves voice minutes (recommended on Free plan).",
  },
  "voice-webrtc": {
    label: "Voice · WebRTC",
    connectedLabel: "voice · WebRTC",
    hint: "WebRTC is recommended for voice (echo cancellation & resilience).",
  },
  "voice-websocket": {
    label: "Voice · WS",
    connectedLabel: "voice · WebSocket",
    hint: "WebSocket fallback for networks/firewalls that block WebRTC UDP.",
  },
};

export interface TranscriptEntry {
  id: string;
  speaker: "user" | "agent" | "system" | "tool";
  text: string;
  timestamp: string;
  toolName?: string;
  toolDetail?: string;
}

type PreviewScenario = "p1" | "webhook" | "security";

const SCENARIO_TOOL_EVENTS: Record<
  PreviewScenario,
  {
    label: string;
    fields: string[];
    docId: string;
  }
> = {
  p1: {
    label: "P1 Outage",
    fields: [
      "title",
      "productArea",
      "issueCategory",
      "environment",
      "planTier",
      "errorCode",
      "impactSummary",
    ],
    docId: "agents-connections-and-signed-urls",
  },
  webhook: {
    label: "Webhook HMAC",
    fields: [
      "title",
      "productArea",
      "issueCategory",
      "environment",
      "planTier",
      "errorCode",
      "sdkOrClient",
    ],
    docId: "webhooks-and-hmac",
  },
  security: {
    label: "401 Auth Triage",
    fields: [
      "title",
      "productArea",
      "issueCategory",
      "environment",
      "planTier",
      "errorCode",
      "sdkOrClient",
    ],
    docId: "auth-and-rate-limits",
  },
};

function getScenarioDocTitle(docId: string): string {
  return KB_DOC_INDEX.find((item) => item.id === docId)?.title ?? docId;
}

interface AgentPanelProps {
  apiReady: boolean;
  onDraftUpdate: (patch: Partial<TriageTicketDraft>) => void;
  onDocSuggested: (doc: DocSuggestion, note?: string) => void;
  onConversationId: (id: string) => void;
  onLoadScenario: (scenario: PreviewScenario) => void;
}

export function AgentPanel({
  apiReady,
  onDraftUpdate,
  onDocSuggested,
  onConversationId,
  onLoadScenario,
}: AgentPanelProps) {
  const [transportMode, setTransportMode] = useState<TransportMode>("text");
  const isTextOnly = transportMode === "text";
  const [micMuted, setMicMuted] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [draftMessage, setDraftMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const listEndRef = useRef<HTMLDivElement | null>(null);
  const lastSentUserMsgRef = useRef<{ text: string; timestamp: number } | null>(
    null,
  );

  const secretCheck = redactSecrets(draftMessage);
  const hasSecretInInput = secretCheck.redactionCount > 0;

  const appendEntry = useCallback(
    (
      speaker: TranscriptEntry["speaker"],
      text: string,
      extra?: Pick<TranscriptEntry, "toolName" | "toolDetail">,
    ) => {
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
          ...extra,
        },
      ]);
      requestAnimationFrame(() => {
        listEndRef.current?.scrollIntoView?.({ behavior: "smooth" });
      });
    },
    [],
  );

  const conversation = useConversation({
    textOnly: isTextOnly,
    micMuted: isTextOnly ? undefined : micMuted,
    onConnect: ({ conversationId }) => {
      setError(null);
      if (conversationId) {
        onConversationId(conversationId);
      }
      appendEntry(
        "system",
        `Connected (${TRANSPORT_META[transportMode].connectedLabel}) — session ${conversationId ?? "active"}.`,
      );
    },
    onDisconnect: () => {
      setMicMuted(false);
      setSpeakerMuted(false);
      appendEntry("system", "Session ended.");
    },
    onMessage: (payload) => {
      const speaker = payload.source === "user" ? "user" : "agent";
      if (speaker === "user") {
        const last = lastSentUserMsgRef.current;
        if (
          last &&
          last.text === payload.message &&
          Date.now() - last.timestamp < 3000
        ) {
          return;
        }
      }
      appendEntry(speaker, payload.message);
    },
    onError: (message) => {
      setError(typeof message === "string" ? message : "Conversation error");
    },
    clientTools: {
      update_triage_card: async (params: Record<string, unknown>) => {
        const { patch, acceptedFields, ignoredFields } =
          sanitizeTriageToolParams(params);
        if (acceptedFields.length === 0) {
          return "No valid fields to update";
        }
        onDraftUpdate(patch);
        const detail = acceptedFields.join(", ");
        appendEntry("tool", `update_triage_card (${detail})`, {
          toolName: "update_triage_card",
          toolDetail: detail,
        });
        if (ignoredFields.length > 0) {
          return `Updated fields: ${detail}. Ignored invalid fields: ${ignoredFields.join(", ")}.`;
        }
        return `Updated fields: ${detail}.`;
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
          appendEntry("tool", `suggest_doc_link (${doc.title})`, {
            toolName: "suggest_doc_link",
            toolDetail: doc.title,
          });
          return `Displayed ${doc.title}`;
        }
        return "Doc ID not found";
      },
    },
  });

  const isConnected = conversation.status === "connected";
  const isConnecting = conversation.status === "connecting";

  const handleStart = useCallback(async () => {
    setError(null);
    try {
      if (transportMode !== "text") {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
        });
        try {
          // Probe microphone permission only; release tracks before SDK session starts.
        } finally {
          stream.getTracks().forEach((track) => track.stop());
        }
      }

      if (transportMode === "voice-webrtc") {
        const token = await fetchWebrtcToken();
        await conversation.startSession({
          conversationToken: token,
          connectionType: "webrtc",
        });
      } else {
        const signedUrl = await fetchSignedUrl();
        await conversation.startSession({
          signedUrl,
          connectionType: "websocket",
        });
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to start conversation",
      );
    }
  }, [conversation, transportMode]);

  const handleEnd = useCallback(async () => {
    try {
      await conversation.endSession();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to end session");
    }
  }, [conversation]);

  const sendTextMessage = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || !isConnected) return;
      lastSentUserMsgRef.current = { text: trimmed, timestamp: Date.now() };
      conversation.sendUserMessage(trimmed);
      appendEntry("user", trimmed);
      setDraftMessage("");
    },
    [appendEntry, conversation, isConnected],
  );

  const handleSendText = useCallback(
    (event: FormEvent) => {
      event.preventDefault();
      if (hasSecretInInput) return;
      sendTextMessage(draftMessage);
    },
    [draftMessage, hasSecretInInput, sendTextMessage],
  );

  const handleRedactAndSend = useCallback(() => {
    sendTextMessage(secretCheck.value);
  }, [secretCheck.value, sendTextMessage]);

  const handleSelectTransportMode = useCallback((mode: TransportMode) => {
    setTransportMode(mode);
    setMicMuted(false);
    setSpeakerMuted(false);
  }, []);

  const toggleMicMute = useCallback(() => {
    if (isTextOnly) return;
    setMicMuted((prev) => !prev);
  }, [isTextOnly]);

  const toggleSpeakerMute = useCallback(() => {
    if (isTextOnly) return;
    const nextSpeakerMuted = !speakerMuted;
    setSpeakerMuted(nextSpeakerMuted);
    conversation.setVolume({ volume: nextSpeakerMuted ? 0 : 1 });
  }, [conversation, isTextOnly, speakerMuted]);

  const handlePreviewScenario = useCallback(
    (scenario: PreviewScenario) => {
      onLoadScenario(scenario);
      const meta = SCENARIO_TOOL_EVENTS[scenario];
      const docTitle = getScenarioDocTitle(meta.docId);
      appendEntry("system", `Loaded preview scenario: ${meta.label}`);
      const fieldsDetail = meta.fields.join(", ");
      appendEntry("tool", `update_triage_card (${fieldsDetail})`, {
        toolName: "update_triage_card",
        toolDetail: fieldsDetail,
      });
      appendEntry("tool", `suggest_doc_link (${docTitle})`, {
        toolName: "suggest_doc_link",
        toolDetail: docTitle,
      });
    },
    [appendEntry, onLoadScenario],
  );

  const handleClearTranscript = useCallback(() => {
    setTranscript([]);
  }, []);

  const statusColor = isConnected
    ? "bg-emerald-500"
    : isConnecting
      ? "bg-amber-400"
      : "bg-zinc-600";

  return (
    <section className="flex h-[calc(100vh-8.5rem)] min-h-[540px] flex-col rounded-2xl border border-zinc-800 bg-zinc-900/70 shadow-xl">
      <div className="border-b border-zinc-800 px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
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
                    ? transportMode === "voice-webrtc"
                      ? "Requesting WebRTC token..."
                      : "Requesting signed URL..."
                    : "Disconnected"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Session transport mode"
              className="flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-xs"
            >
              <button
                type="button"
                disabled={isConnected || isConnecting}
                aria-pressed={transportMode === "text"}
                onClick={() => handleSelectTransportMode("text")}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 transition ${
                  transportMode === "text"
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
                aria-pressed={transportMode === "voice-webrtc"}
                onClick={() => handleSelectTransportMode("voice-webrtc")}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 transition ${
                  transportMode === "voice-webrtc"
                    ? "bg-zinc-800 text-zinc-100"
                    : "text-zinc-400 hover:text-zinc-200"
                } disabled:opacity-50`}
              >
                <Radio className="h-3.5 w-3.5" />
                Voice · WebRTC
              </button>
              <button
                type="button"
                disabled={isConnected || isConnecting}
                aria-pressed={transportMode === "voice-websocket"}
                onClick={() => handleSelectTransportMode("voice-websocket")}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 transition ${
                  transportMode === "voice-websocket"
                    ? "bg-zinc-800 text-zinc-100"
                    : "text-zinc-400 hover:text-zinc-200"
                } disabled:opacity-50`}
              >
                <Mic className="h-3.5 w-3.5" />
                Voice · WS
              </button>
            </div>

            {isConnected && !isTextOnly && (
              <>
                <button
                  type="button"
                  onClick={toggleMicMute}
                  aria-label={micMuted ? "Unmute microphone" : "Mute microphone"}
                  title={micMuted ? "Unmute microphone" : "Mute microphone"}
                  className="rounded-lg border border-zinc-700 bg-zinc-800 p-2 text-zinc-200 transition hover:bg-zinc-700"
                >
                  {micMuted ? (
                    <MicOff className="h-4 w-4 text-amber-400" />
                  ) : (
                    <Mic className="h-4 w-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={toggleSpeakerMute}
                  aria-label={
                    speakerMuted ? "Unmute agent audio" : "Mute agent audio"
                  }
                  title={speakerMuted ? "Unmute agent audio" : "Mute agent audio"}
                  className="rounded-lg border border-zinc-700 bg-zinc-800 p-2 text-zinc-200 transition hover:bg-zinc-700"
                >
                  {speakerMuted ? (
                    <VolumeX className="h-4 w-4 text-amber-400" />
                  ) : (
                    <Volume2 className="h-4 w-4" />
                  )}
                </button>
              </>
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
                ) : isTextOnly ? (
                  <MessageSquare className="h-3.5 w-3.5" />
                ) : transportMode === "voice-webrtc" ? (
                  <Radio className="h-3.5 w-3.5" />
                ) : (
                  <Mic className="h-3.5 w-3.5" />
                )}
                {isConnecting ? "Connecting" : "Start Triage"}
              </button>
            )}
          </div>
        </div>
        <p className="mt-2 text-[11px] text-zinc-500" data-testid="transport-hint">
          {TRANSPORT_META[transportMode].hint}
        </p>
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

      {transcript.length > 0 && !isConnected && (
        <div className="mx-5 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950/80 px-3 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] text-zinc-500">Scenarios:</span>
            <button
              type="button"
              onClick={() => handlePreviewScenario("p1")}
              className="rounded-lg border border-zinc-700 bg-zinc-800/80 px-2.5 py-1 text-[11px] text-zinc-200 transition hover:border-rose-500/60 hover:bg-zinc-800"
            >
              Preview P1 Outage
            </button>
            <button
              type="button"
              onClick={() => handlePreviewScenario("webhook")}
              className="rounded-lg border border-zinc-700 bg-zinc-800/80 px-2.5 py-1 text-[11px] text-zinc-200 transition hover:border-indigo-500/60 hover:bg-zinc-800"
            >
              Preview Webhook HMAC
            </button>
            <button
              type="button"
              onClick={() => handlePreviewScenario("security")}
              className="rounded-lg border border-zinc-700 bg-zinc-800/80 px-2.5 py-1 text-[11px] text-zinc-200 transition hover:border-amber-500/60 hover:bg-zinc-800"
            >
              Preview 401 Auth Triage
            </button>
          </div>
          <button
            type="button"
            onClick={handleClearTranscript}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-300 transition hover:bg-zinc-800 hover:text-zinc-100"
          >
            Clear
          </button>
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
                onClick={() => handlePreviewScenario("p1")}
                className="rounded-lg border border-zinc-700 bg-zinc-800/80 px-3 py-1.5 text-xs text-zinc-200 transition hover:border-rose-500/60 hover:bg-zinc-800"
              >
                Preview P1 Outage
              </button>
              <button
                type="button"
                onClick={() => handlePreviewScenario("webhook")}
                className="rounded-lg border border-zinc-700 bg-zinc-800/80 px-3 py-1.5 text-xs text-zinc-200 transition hover:border-indigo-500/60 hover:bg-zinc-800"
              >
                Preview Webhook HMAC
              </button>
              <button
                type="button"
                onClick={() => handlePreviewScenario("security")}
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
                    : entry.speaker === "system" || entry.speaker === "tool"
                      ? "items-center"
                      : "items-start"
                }`}
              >
                {entry.speaker === "system" ? (
                  <span className="rounded-full border border-zinc-800 bg-zinc-950 px-3 py-1 text-[11px] text-zinc-400">
                    {entry.text}
                  </span>
                ) : entry.speaker === "tool" ? (
                  <span
                    data-testid="tool-call-chip"
                    className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-[11px] text-indigo-200"
                  >
                    <Wrench className="h-3 w-3 shrink-0 text-indigo-400" />
                    <code className="font-mono text-indigo-300">
                      {entry.toolName ?? "tool"}
                    </code>
                    {entry.toolDetail && (
                      <span className="truncate text-indigo-200/80">
                        · {entry.toolDetail}
                      </span>
                    )}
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

      {hasSecretInInput && (
        <div
          role="alert"
          className="mx-4 mb-2 flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200"
        >
          <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400" />
          <span>
            Secret detected — raw API keys or webhook secrets should never be
            sent to chat.
          </span>
        </div>
      )}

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
        {hasSecretInInput ? (
          <button
            type="button"
            disabled={!isConnected}
            onClick={handleRedactAndSend}
            className="flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2.5 text-xs font-medium text-white transition hover:bg-amber-500 disabled:opacity-40"
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            Redact &amp; Send
          </button>
        ) : null}
        <button
          type="submit"
          disabled={!isConnected || !draftMessage.trim() || hasSecretInInput}
          className="flex items-center gap-1.5 rounded-xl bg-zinc-800 px-3.5 py-2.5 text-xs font-medium text-zinc-100 transition hover:bg-zinc-700 disabled:opacity-40"
        >
          <Send className="h-3.5 w-3.5" />
          Send
        </button>
      </form>
    </section>
  );
}
