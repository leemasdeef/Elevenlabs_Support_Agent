import type { PostCallAnalysis, PostCallEvaluation } from "@triage/shared";
import express, { Router } from "express";
import { type AppEnv, isConfiguredValue } from "../env.js";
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
      if (!isConfiguredValue(env.ELEVENLABS_WEBHOOK_SECRET)) {
        res.status(503).json({
          error: "ELEVENLABS_WEBHOOK_SECRET is not configured on the server.",
        });
        return;
      }

      const signature = req.headers["elevenlabs-signature"];
      if (typeof signature !== "string" || !signature.trim()) {
        res.status(400).json({ error: "Missing ElevenLabs-Signature header" });
        return;
      }

      const rawBody = Buffer.isBuffer(req.body)
        ? req.body.toString("utf8")
        : typeof req.body === "string"
          ? req.body
          : "";

      if (!rawBody) {
        res.status(400).json({ error: "Empty webhook payload" });
        return;
      }

      let event: ElevenLabsWebhookPayload;
      try {
        event = (await elevenlabs.constructWebhookEvent(
          rawBody,
          signature,
          env.ELEVENLABS_WEBHOOK_SECRET,
        )) as ElevenLabsWebhookPayload;
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Invalid webhook signature";
        res.status(400).json({ error: message });
        return;
      }

      let analysis: PostCallAnalysis | null = null;
      if (event.type === "post_call_transcription") {
        analysis = extractPostCallTranscription(event);
      } else if (event.type === "call_initiation_failure") {
        analysis = extractCallInitiationFailure(event);
      }

      if (analysis) {
        const { matchedTicket, buffered } =
          store.attachPostCallAnalysis(analysis);
        res.status(200).json({
          received: true,
          type: event.type,
          matchedTicketId: matchedTicket?.id ?? null,
          buffered,
        });
        return;
      }

      res.status(200).json({
        received: true,
        type: event.type ?? "unknown",
        matchedTicketId: null,
        buffered: false,
      });
    },
  );

  return router;
}
