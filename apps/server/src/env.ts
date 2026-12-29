import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";

function stripMatchingQuotes(value: string): string {
  if (value.length >= 2) {
    const first = value[0];
    const last = value[value.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return value.slice(1, -1);
    }
  }
  return value;
}

export function parseDotEnv(raw: string): Record<string, string> {
  const entries: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const body = trimmed.startsWith("export ")
      ? trimmed.slice("export ".length).trim()
      : trimmed;
    const eqIndex = body.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = body.slice(0, eqIndex).trim();
    if (!key) continue;
    const rawValue = body.slice(eqIndex + 1).trim();
    entries[key] = stripMatchingQuotes(rawValue);
  }
  return entries;
}

export function loadDotEnv(
  startDir: string = process.cwd(),
  maxLevels = 6,
): string | null {
  let dir = resolve(startDir);
  for (let i = 0; i < maxLevels; i++) {
    const candidate = resolve(dir, ".env");
    if (existsSync(candidate)) {
      const parsed = parseDotEnv(readFileSync(candidate, "utf8"));
      for (const [key, value] of Object.entries(parsed)) {
        if (!(key in process.env)) {
          process.env[key] = value;
        }
      }
      return candidate;
    }
    const parent = resolve(dir, "..");
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

const EnvSchema = z.object({
  NODE_ENV: z.string().default("development"),
  PORT: z.coerce.number().int().positive().default(3001),
  ELEVENLABS_API_KEY: z.string().optional(),
  ELEVENLABS_AGENT_ID: z.string().optional(),
  ELEVENLABS_WEBHOOK_SECRET: z.string().optional(),
  ENABLE_WEBHOOK_SIMULATOR: z.string().optional(),
  TICKETS_STORE_PATH: z.string().optional(),
  CORS_ORIGINS: z.string().default("http://localhost:5173"),
  RATE_LIMIT_SESSION_MAX: z.coerce.number().int().positive().default(10),
  RATE_LIMIT_TICKETS_MAX: z.coerce.number().int().positive().default(30),
});

export type AppEnv = z.infer<typeof EnvSchema>;

export const LOCAL_SIMULATOR_WEBHOOK_SECRET = "whsec_local_simulator_dev_only";

export type WebhookSecretMode = "configured" | "local_simulator" | "unconfigured";

export function isWebhookSimulatorEnabled(env: AppEnv): boolean {
  if (env.ENABLE_WEBHOOK_SIMULATOR === "true") return true;
  if (env.ENABLE_WEBHOOK_SIMULATOR === "false") return false;
  return env.NODE_ENV !== "production";
}

export function resolveWebhookSecret(env: AppEnv): {
  secret: string | null;
  mode: WebhookSecretMode;
} {
  if (isConfiguredValue(env.ELEVENLABS_WEBHOOK_SECRET)) {
    return {
      secret: env.ELEVENLABS_WEBHOOK_SECRET,
      mode: "configured",
    };
  }
  if (isWebhookSimulatorEnabled(env)) {
    return {
      secret: LOCAL_SIMULATOR_WEBHOOK_SECRET,
      mode: "local_simulator",
    };
  }
  return {
    secret: null,
    mode: "unconfigured",
  };
}

export function readEnv(overrides: Partial<NodeJS.ProcessEnv> = {}): AppEnv {
  loadDotEnv();
  return EnvSchema.parse({ ...process.env, ...overrides });
}

export function parseCorsOrigins(value: string): string[] {
  return value
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}

export function isConfiguredValue(value?: string): value is string {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  return !["your_api_key_here", "agent_xxx", "your_webhook_secret_here"].includes(
    trimmed,
  );
}
