import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Idempotent "Agents as Code" provisioning script.
 * Reads agent/agent-config.json and agent/system-prompt.md, then creates or
 * updates the ElevenAgents support triage agent via the ElevenLabs REST API.
 *
 * Usage:
 *   pnpm agent:provision            # Create new agent (or update if ELEVENLABS_AGENT_ID is set)
 *   pnpm agent:provision --dry-run  # Print the assembled request payload without calling the API
 */
function loadDotEnv(): void {
  const envPath = resolve(process.cwd(), ".env");
  if (!existsSync(envPath)) return;
  const raw = readFileSync(envPath, "utf8");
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
}

interface AgentConfig {
  name: string;
  tags?: string[];
  conversation_config: {
    agent: {
      prompt: Record<string, unknown>;
      [key: string]: unknown;
    };
    [key: string]: unknown;
  };
  platform_settings?: Record<string, unknown>;
}

async function main(): Promise<void> {
  loadDotEnv();
  const root = process.cwd();
  const configPath = resolve(root, "agent/agent-config.json");
  const promptPath = resolve(root, "agent/system-prompt.md");

  const config = JSON.parse(readFileSync(configPath, "utf8")) as AgentConfig;
  const systemPrompt = readFileSync(promptPath, "utf8").trim();

  const payload = {
    ...config,
    conversation_config: {
      ...config.conversation_config,
      agent: {
        ...config.conversation_config.agent,
        prompt: {
          ...config.conversation_config.agent.prompt,
          prompt: systemPrompt,
        },
      },
    },
  };

  if (process.argv.includes("--dry-run")) {
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey || apiKey === "your_api_key_here") {
    console.error(
      "Missing ELEVENLABS_API_KEY. Set it in .env or pass --dry-run to inspect the payload.",
    );
    process.exit(1);
  }

  const existingAgentId = process.env.ELEVENLABS_AGENT_ID;
  const isUpdate = Boolean(existingAgentId && existingAgentId !== "agent_xxx");

  const url = isUpdate
    ? `https://api.elevenlabs.io/v1/convai/agents/${encodeURIComponent(existingAgentId!)}`
    : "https://api.elevenlabs.io/v1/convai/agents/create";
  const method = isUpdate ? "PATCH" : "POST";

  console.log(`${isUpdate ? "Updating" : "Creating"} ElevenLabs agent via ${method} ${url}...`);

  const response = await fetch(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      "xi-api-key": apiKey,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    console.error(`Failed (${response.status} ${response.statusText}):\n${errorBody}`);
    process.exit(1);
  }

  const data = (await response.json()) as { agent_id?: string };
  const agentId = data.agent_id ?? existingAgentId;
  console.log(`Success! Agent ID: ${agentId}`);
  if (!isUpdate && agentId) {
    console.log(`Add this to your .env:\nELEVENLABS_AGENT_ID=${agentId}`);
  }
}

main().catch((err: unknown) => {
  console.error("Agent provisioning failed:", err);
  process.exit(1);
});
