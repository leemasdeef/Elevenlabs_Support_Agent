import { randomUUID } from "node:crypto";
import { type RequestHandler, Router } from "express";
import { type AppEnv, isConfiguredValue } from "../env.js";
import type { ElevenLabsService } from "../elevenlabs.js";

export function createSessionRouter(
  env: AppEnv,
  elevenlabs: ElevenLabsService,
  signedUrlLimiter?: RequestHandler,
): Router {
  const router = Router();

  router.get("/status", (_req, res) => {
    res.json({
      apiKeyConfigured: isConfiguredValue(env.ELEVENLABS_API_KEY),
      agentIdConfigured: isConfiguredValue(env.ELEVENLABS_AGENT_ID),
      webhookSecretConfigured: isConfiguredValue(env.ELEVENLABS_WEBHOOK_SECRET),
    });
  });

  const signedUrlHandlers: RequestHandler[] = [];
  if (signedUrlLimiter) {
    signedUrlHandlers.push(signedUrlLimiter);
  }

  router.get("/signed-url", ...signedUrlHandlers, async (_req, res) => {
    if (!isConfiguredValue(env.ELEVENLABS_API_KEY)) {
      res.status(503).json({
        error: "ELEVENLABS_API_KEY is not configured on the server.",
        hint: "Copy .env.example to .env and set ELEVENLABS_API_KEY.",
      });
      return;
    }

    if (!isConfiguredValue(env.ELEVENLABS_AGENT_ID)) {
      res.status(503).json({
        error: "ELEVENLABS_AGENT_ID is not configured on the server.",
        hint: "Run pnpm agent:provision or copy your agent ID from the ElevenLabs Dashboard into .env.",
      });
      return;
    }

    try {
      const signedUrl = await elevenlabs.getSignedUrl(env.ELEVENLABS_AGENT_ID);
      res.json({ signedUrl });
    } catch (error) {
      const requestId = randomUUID().slice(0, 8);
      console.error(
        `[session/signed-url] requestId=${requestId} failed:`,
        error,
      );
      res.status(502).json({
        error: "Failed to initialize ElevenLabs session",
        requestId,
      });
    }
  });

  return router;
}
