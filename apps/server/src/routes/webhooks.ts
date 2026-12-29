import type {
  PostCallAnalysis,
  PostCallEvaluation,
  TriageTicket,
} from "@triage/shared";
import express, { Router } from "express";
import {
  type AppEnv,
  type WebhookSecretMode,
  resolveWebhookSecret,
} from "../env.js";
import type { ElevenLabsService } from "../elevenlabs.js";
import type { TicketStore } from "../tickets-store.js";

interface ElevenLabsWebhookPayload {
  type?: string;
  data?: {
    conversation_id?: string;
    failure_reason?: string;
    metadata?: {
      error?: {
        reason?: string;
      };
    };
    analysis?: {
      call_successful?: "success" | "failure" | "unknown";
      transcript_summary?: string;
      data_collection_results?: Record<string, { value?: unknown }>;
      evaluation_criteria_results?: Record<
        string,
        {
          criteria_id?: string;
          result?: "success" | "failure" | "unknown";
          rationale?: string;
        }
      >;
    };
  };
}

function extractPostCallTranscription(
  payload: ElevenLabsWebhookPayload,
): PostCallAnalysis | null {
  const conversationId = payload.data?.conversation_id;
  if (!conversationId) return null;

  const analysis = payload.data?.analysis;
  const dataCollection: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(
    analysis?.data_collection_results ?? {},
  )) {
    dataCollection[key] = entry?.value;
  }

  const evaluations: PostCallEvaluation[] = Object.entries(
    analysis?.evaluation_criteria_results ?? {},
  ).map(([key, entry]) => ({
    criteriaId: entry?.criteria_id ?? key,
    result: entry?.result ?? "unknown",
    rationale: entry?.rationale,
  }));

  return {
    conversationId,
    receivedAt: new Date().toISOString(),
    eventType: "post_call_transcription",
    callSuccessful: analysis?.call_successful,
    transcriptSummary: analysis?.transcript_summary,
    dataCollection,
    evaluations,
  };
}

function extractCallInitiationFailure(
  payload: ElevenLabsWebhookPayload,
): PostCallAnalysis | null {
  const conversationId = payload.data?.conversation_id;
  if (!conversationId) return null;

  const failureReason =
    payload.data?.failure_reason ??
    payload.data?.metadata?.error?.reason ??
    "unknown";

  return {
    conversationId,
    receivedAt: new Date().toISOString(),
    eventType: "call_initiation_failure",
    failureReason,
    callSuccessful: "failure",
    dataCollection: {},
    evaluations: [],
  };
}

export interface ProcessSignedWebhookInput {
  rawBody: string;
  signature: string | undefined;
  env: AppEnv;
  elevenlabs: ElevenLabsService;
  store: TicketStore;
}

export interface ProcessSignedWebhookResult {
  status: 200 | 400 | 503;
  secretMode: WebhookSecretMode;
  matchedTicket: TriageTicket | null;
  body: Record<string, unknown>;
}

export async function processSignedWebhook({
  rawBody,
  signature,
  env,
  elevenlabs,
  store,
}: ProcessSignedWebhookInput): Promise<ProcessSignedWebhookResult> {
  const resolved = resolveWebhookSecret(env);
  if (!resolved.secret) {
    return {
      status: 503,
      secretMode: resolved.mode,
      matchedTicket: null,
      body: {
        error: "ELEVENLABS_WEBHOOK_SECRET is not configured on the server.",
      },
    };
  }

  if (typeof signature !== "string" || !signature.trim()) {
    return {
      status: 400,
      secretMode: resolved.mode,
      matchedTicket: null,
      body: { error: "Missing ElevenLabs-Signature header" },
    };
  }

  if (!rawBody) {
    return {
      status: 400,
      secretMode: resolved.mode,
      matchedTicket: null,
      body: { error: "Empty webhook payload" },
    };
  }

  let event: ElevenLabsWebhookPayload;
  try {
    event = (await elevenlabs.constructWebhookEvent(
      rawBody,
      signature,
      resolved.secret,
    )) as ElevenLabsWebhookPayload;
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Invalid webhook signature";
    return {
      status: 400,
      secretMode: resolved.mode,
      matchedTicket: null,
      body: { error: message },
    };
  }

  let analysis: PostCallAnalysis | null = null;
  if (event.type === "post_call_transcription") {
    analysis = extractPostCallTranscription(event);
  } else if (event.type === "call_initiation_failure") {
    analysis = extractCallInitiationFailure(event);
  }

  if (analysis) {
    const { matchedTicket, buffered } = store.attachPostCallAnalysis(analysis);
    return {
      status: 200,
      secretMode: resolved.mode,
      matchedTicket,
      body: {
        received: true,
        type: event.type,
        matchedTicketId: matchedTicket?.id ?? null,
        buffered,
      },
    };
  }

  return {
    status: 200,
    secretMode: resolved.mode,
    matchedTicket: null,
    body: {
      received: true,
      type: event.type ?? "unknown",
      matchedTicketId: null,
      buffered: false,
    },
  };
}

export function createWebhooksRouter(
  env: AppEnv,
  elevenlabs: ElevenLabsService,
  store: TicketStore,
): Router {
  const router = Router();

  // IMPORTANT: Mount express.raw BEFORE express.json so HMAC verification
  // runs over the exact raw request bytes sent by ElevenLabs.
  router.post(
    "/post-call",
    express.raw({ type: "application/json", limit: "2mb" }),
    async (req, res) => {
      const signatureHeader = req.headers["elevenlabs-signature"];
      const signature =
        typeof signatureHeader === "string" ? signatureHeader : undefined;

      const rawBody = Buffer.isBuffer(req.body)
        ? req.body.toString("utf8")
        : typeof req.body === "string"
          ? req.body
          : "";

      const result = await processSignedWebhook({
        rawBody,
        signature,
        env,
        elevenlabs,
        store,
      });

      res.status(result.status).json(result.body);
    },
  );

  return router;
}
