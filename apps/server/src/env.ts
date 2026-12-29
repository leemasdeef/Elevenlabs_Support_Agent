import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";

function loadDotEnvFromAncestors(): void {
  let dir = process.cwd();
  for (let i = 0; i < 4; i++) {
    const candidate = resolve(dir, ".env");
    if (existsSync(candidate)) {
      const raw = readFileSync(candidate, "utf8");
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eqIndex = trimmed.indexOf("=");
        if (eqIndex <= 0) continue;
        const key = trimmed.slice(0, eqIndex).trim();
        const value = trimmed.slice(eqIndex + 1).trim();
        if (!(key in process.env)) {
          process.env[key] = value;
        }
      }
      break;
    }
    const parent = resolve(dir, "..");
    if (parent === dir) break;
    dir = parent;
  }
}

loadDotEnvFromAncestors();

const EnvSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3001),
  ELEVENLABS_API_KEY: z.string().optional(),
  ELEVENLABS_AGENT_ID: z.string().optional(),
  ELEVENLABS_WEBHOOK_SECRET: z.string().optional(),
  TICKETS_STORE_PATH: z.string().optional(),
});

export type AppEnv = z.infer<typeof EnvSchema>;

export function readEnv(overrides: Partial<NodeJS.ProcessEnv> = {}): AppEnv {
  return EnvSchema.parse({ ...process.env, ...overrides });
}

export function isConfiguredValue(value?: string): value is string {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  return !["your_api_key_here", "agent_xxx", "your_webhook_secret_here"].includes(
    trimmed,
  );
}
