import { Router } from "express";
import { type AppEnv, isConfiguredValue } from "../env.js";
import type { ElevenLabsService } from "../elevenlabs.js";

export function createSessionRouter(
  env: AppEnv,
  elevenlabs: ElevenLabsService,
): Router {
  const router = Router();

  router.get("/status", (_req, res) => {
    res.json({
      apiKeyConfigured: isConfiguredValue(env.ELEVENLABS_API_KEY),
      agentIdConfigured: isConfiguredValue(env.ELEVENLABS_AGENT_ID),
      webhookSecretConfigured: isConfiguredValue(env.ELEVENLABS_WEBHOOK_SECRET),
    });
  });

  router.get("/signed-url", async (_req, res) => {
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
      const message =
        error instanceof Error ? error.message : "Failed to mint signed URL";
      res.status(502).json({ error: message });
    }
  });

  return router;
}
