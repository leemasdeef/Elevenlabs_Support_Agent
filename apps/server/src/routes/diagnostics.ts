import { createHmac } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import {
  type AppEnv,
  isWebhookSimulatorEnabled,
  resolveWebhookSecret,
} from "../env.js";
import type { ElevenLabsService } from "../elevenlabs.js";
import type { TicketStore } from "../tickets-store.js";
import { processSignedWebhook } from "./webhooks.js";

const SimulateWebhookInputSchema = z.object({
  conversationId: z.string().trim().min(1).max(160),
  eventType: z
    .enum(["post_call_transcription", "call_initiation_failure"])
    .default("post_call_transcription"),
  callSuccessful: z.enum(["success", "failure", "unknown"]).default("success"),
  transcriptSummary: z.string().trim().max(1000).optional(),
  failureReason: z.string().trim().max(200).optional(),
  tamperBody: z.boolean().default(false),
  wrongSecret: z.boolean().default(false),
  expiredTimestamp: z.boolean().default(false),
});

function buildSignatureHeader(
  rawBody: string,
  secret: string,
  timestampSec: number,
): string {
  const digest = createHmac("sha256", secret)
    .update(`${timestampSec}.${rawBody}`)
    .digest("hex");
  return `t=${timestampSec},v0=${digest}`;
}

export function createDiagnosticsRouter(
  env: AppEnv,
  elevenlabs: ElevenLabsService,
  store: TicketStore,
): Router {
  const router = Router();

  router.get("/config", (_req, res) => {
    const webhookSimulatorEnabled = isWebhookSimulatorEnabled(env);
    const { mode } = resolveWebhookSecret(env);
    res.json({
      webhookSimulatorEnabled,
      secretMode: mode,
    });
  });

  router.post("/simulate-webhook", async (req, res) => {
    if (!isWebhookSimulatorEnabled(env)) {
      res.status(403).json({
        error: "Webhook simulator is disabled in production",
      });
      return;
    }

    const parsed = SimulateWebhookInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid webhook simulation payload",
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const resolved = resolveWebhookSecret(env);
    if (!resolved.secret) {
      res.status(503).json({
        error: "ELEVENLABS_WEBHOOK_SECRET is not configured on the server.",
      });
      return;
    }

    const {
      conversationId,
      eventType,
      callSuccessful,
      transcriptSummary,
      failureReason,
      tamperBody,
      wrongSecret,
      expiredTimestamp,
    } = parsed.data;

    const payload =
      eventType === "call_initiation_failure"
        ? {
            type: "call_initiation_failure",
            data: {
              conversation_id: conversationId,
              failure_reason: failureReason || "sip_trunk_timeout",
              metadata: {
                error: {
                  reason: failureReason || "sip_trunk_timeout",
                },
              },
            },
          }
        : {
            type: "post_call_transcription",
            data: {
              conversation_id: conversationId,
              analysis: {
                call_successful: callSuccessful,
                transcript_summary:
                  transcriptSummary ||
                  "Simulated post-call analysis: agent collected diagnostics, avoided secret leakage, and confirmed routing severity.",
                data_collection_results: {
                  simulated: { value: true },
                  event_source: { value: "local_webhook_workbench" },
                },
                evaluation_criteria_results: {
                  diagnostics_collected: {
                    criteria_id: "diagnostics_collected",
                    result: "success",
                    rationale:
                      "Captured product area, environment, and transport mode.",
                  },
                  no_secret_leakage: {
                    criteria_id: "no_secret_leakage",
                    result: "success",
                    rationale:
                      "No raw API keys or webhook secrets appeared in transcript.",
                  },
                  accurate_severity: {
                    criteria_id: "accurate_severity",
                    result: callSuccessful === "failure" ? "failure" : "success",
                    rationale:
                      callSuccessful === "failure"
                        ? "Simulated evaluation flagged missing escalation details."
                        : "Severity matches deterministic routing policy.",
                  },
                },
              },
            },
          };

    const rawPayload = JSON.stringify(payload);
    const timestampSec =
      Math.floor(Date.now() / 1000) - (expiredTimestamp ? 35 * 60 : 0);
    const signingSecret = wrongSecret
      ? "whsec_intentional_mismatch"
      : resolved.secret;
    const signatureHeader = buildSignatureHeader(
      rawPayload,
      signingSecret,
      timestampSec,
    );
    const transmittedRawBody = tamperBody ? `${rawPayload} ` : rawPayload;

    const result = await processSignedWebhook({
      rawBody: transmittedRawBody,
      signature: signatureHeader,
      env,
      elevenlabs,
      store,
    });

    res.status(200).json({
      webhookStatus: result.status,
      verified: result.status === 200,
      secretMode: result.secretMode,
      signatureHeader,
      rawPayload: transmittedRawBody,
      webhookResponse: result.body,
      matchedTicket: result.matchedTicket,
    });
  });

  return router;
}
