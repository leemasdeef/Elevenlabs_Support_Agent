import type { DocSuggestion } from "./schema.js";

export interface KbDocMeta extends DocSuggestion {
  file: string;
  keywords: string[];
}

export const KB_DOC_INDEX: KbDocMeta[] = [
  {
    id: "auth-and-rate-limits",
    file: "auth-and-rate-limits.md",
    title: "API Authentication, 401/403 & 429 Rate Limits",
    url: "https://elevenlabs.io/docs/eleven-api/quickstart",
    category: "billing_auth",
    summary:
      "Diagnose xi-api-key header issues, scoped key permissions, concurrency limits, and 429 backoff strategies.",
    keywords: [
      "401",
      "403",
      "429",
      "api key",
      "xi-api-key",
      "auth",
      "unauthorized",
      "rate limit",
      "concurrency",
      "quota",
      "credits",
    ],
  },
  {
    id: "agents-connections-and-signed-urls",
    file: "agents-connections-and-signed-urls.md",
    title: "ElevenAgents Connections: Signed URLs, WebRTC & WebSocket",
    url: "https://elevenlabs.io/docs/eleven-agents/guides/authenticate-users",
    category: "elevenagents",
    summary:
      "Fix expired signed URLs (15 min TTL), WebRTC vs WebSocket disconnects, microphone permissions, and text-only chat mode.",
    keywords: [
      "signed url",
      "webrtc",
      "websocket",
      "disconnect",
      "agent",
      "elevenagents",
      "token",
      "microphone",
      "textonly",
      "chat mode",
      "cors",
      "1006",
      "1008",
    ],
  },
  {
    id: "webhooks-and-hmac",
    file: "webhooks-and-hmac.md",
    title: "Post-Call Webhooks & HMAC Signature Verification",
    url: "https://elevenlabs.io/docs/eleven-agents/workflows/post-call-webhooks",
    category: "webhooks",
    summary:
      "Resolve 400 signature mismatches by verifying raw request bytes with constructEvent and ElevenLabs-Signature.",
    keywords: [
      "webhook",
      "hmac",
      "signature",
      "elevenlabs-signature",
      "constructevent",
      "raw body",
      "post_call_transcription",
      "retry",
      "400",
    ],
  },
  {
    id: "tts-latency-and-formats",
    file: "tts-latency-and-formats.md",
    title: "TTS Streaming Latency, Output Formats & Models",
    url: "https://elevenlabs.io/docs/eleven-api/best-practices/latency-optimization",
    category: "tts",
    summary:
      "Reduce time-to-first-byte with streaming endpoints, low-latency models, appropriate output_format, and region routing.",
    keywords: [
      "latency",
      "slow",
      "ttfb",
      "tts",
      "audio",
      "mp3",
      "pcm",
      "ulaw",
      "output_format",
      "streaming",
      "choppy",
      "voice",
      "model",
    ],
  },
];
