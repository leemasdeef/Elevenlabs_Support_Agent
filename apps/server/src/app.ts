import cors from "cors";
import express, { type Express } from "express";
import { type AppEnv, parseCorsOrigins, readEnv } from "./env.js";
import {
  type ElevenLabsService,
  createElevenLabsService,
} from "./elevenlabs.js";
import { KbSearchIndex } from "./kb-search.js";
import { createRateLimiter } from "./rate-limit.js";
import { createDiagnosticsRouter } from "./routes/diagnostics.js";
import { createKbRouter } from "./routes/kb.js";
import { createSessionRouter } from "./routes/session.js";
import { createTicketsRouter } from "./routes/tickets.js";
import { createWebhooksRouter } from "./routes/webhooks.js";
import { TicketStore } from "./tickets-store.js";

export interface AppDependencies {
  env?: AppEnv;
  elevenlabs?: ElevenLabsService;
  store?: TicketStore;
  kb?: KbSearchIndex;
}

const ONE_MINUTE_MS = 60_000;

export function createApp(deps: AppDependencies = {}): Express {
  const env = deps.env ?? readEnv();
  const elevenlabs =
    deps.elevenlabs ?? createElevenLabsService(env.ELEVENLABS_API_KEY);
  const store = deps.store ?? new TicketStore(env.TICKETS_STORE_PATH);
  const kb = deps.kb ?? new KbSearchIndex();

  const allowedOrigins = new Set(parseCorsOrigins(env.CORS_ORIGINS));
  const sessionLimiter = createRateLimiter({
    windowMs: ONE_MINUTE_MS,
    max: env.RATE_LIMIT_SESSION_MAX,
  });
  const ticketsLimiter = createRateLimiter({
    windowMs: ONE_MINUTE_MS,
    max: env.RATE_LIMIT_TICKETS_MAX,
  });

  const app = express();
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) {
          callback(null, true);
          return;
        }
        if (allowedOrigins.has(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
    }),
  );

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", service: "elevenlabs-support-triage-server" });
  });

  // Mount raw-body webhook handler BEFORE global express.json() parser.
  app.use("/api/webhooks", createWebhooksRouter(env, elevenlabs, store));

  app.use(express.json({ limit: "1mb" }));
  app.use("/api/session", createSessionRouter(env, elevenlabs, sessionLimiter));
  app.use("/api/tickets", createTicketsRouter(store, ticketsLimiter));
  app.use("/api/kb", createKbRouter(kb));
  app.use("/api/diagnostics", createDiagnosticsRouter(env, elevenlabs, store));

  return app;
}
