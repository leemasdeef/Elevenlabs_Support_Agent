import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";
import { KB_DOC_INDEX } from "../packages/shared/src/kb.js";
import { isConfiguredValue, loadDotEnv } from "../apps/server/src/env.js";

/**
 * Idempotent "Agents as Code" provisioning script.
 * Reads agent/agent-config.json and agent/system-prompt.md, validates the
 * config against @triage/shared KB_DOC_INDEX, and optionally syncs Markdown
 * runbooks into the ElevenLabs Knowledge Base.
 *
 * Usage:
 *   pnpm agent:provision                    # Create new agent (or update if ELEVENLABS_AGENT_ID is set)
 *   pnpm agent:provision --dry-run          # Print the assembled request payload without calling the API
 *   pnpm agent:provision --dry-run --sync-kb # Validate & preview KB sync + agent payload (0 API calls)
 *   pnpm agent:provision --sync-kb          # Sync agent/kb/*.md docs & attach to agent prompt KB
 */
interface AgentTool {
  name: string;
  parameters?: {
    properties?: {
      id?: {
        enum?: string[];
      };
    };
  };
  [key: string]: unknown;
}

interface AgentConfig {
  name: string;
  tags?: string[];
  conversation_config: {
    agent: {
      prompt: {
        tools?: AgentTool[];
        knowledge_base?: KnowledgeBaseAttachment[];
        [key: string]: unknown;
      };
      [key: string]: unknown;
    };
    [key: string]: unknown;
  };
  platform_settings?: Record<string, unknown>;
}

interface KnowledgeBaseAttachment {
  type: "text";
  id: string;
  name: string;
  usage_mode: "auto";
}

interface LocalKbDocument {
  id: string;
  name: string;
  file: string;
  url: string;
  text: string;
  bytes: number;
}

function validateAgentConfig(config: AgentConfig, root: string): void {
  if (!config || typeof config.name !== "string" || !config.name.trim()) {
    throw new Error("Invalid agent/agent-config.json: 'name' must be a non-empty string.");
  }

  const agent = config.conversation_config?.agent;
  if (!agent || typeof agent !== "object") {
    throw new Error(
      "Invalid agent/agent-config.json: 'conversation_config.agent' is required.",
    );
  }
  if (!agent.prompt || typeof agent.prompt !== "object") {
    throw new Error(
      "Invalid agent/agent-config.json: 'conversation_config.agent.prompt' is required.",
    );
  }

  const tools = Array.isArray(agent.prompt.tools) ? agent.prompt.tools : [];
  const suggestTool = tools.find((tool) => tool?.name === "suggest_doc_link");
  if (!suggestTool) {
    throw new Error(
      "Invalid agent/agent-config.json: missing 'suggest_doc_link' tool definition.",
    );
  }

  const enumIds = suggestTool.parameters?.properties?.id?.enum ?? [];
  const indexIds = KB_DOC_INDEX.map((doc) => doc.id);
  const sortedEnum = [...enumIds].sort();
  const sortedIndex = [...indexIds].sort();
  if (JSON.stringify(sortedEnum) !== JSON.stringify(sortedIndex)) {
    throw new Error(
      `KB ID mismatch between agent-config.json (${sortedEnum.join(", ")}) and KB_DOC_INDEX (${sortedIndex.join(", ")}).`,
    );
  }

  for (const doc of KB_DOC_INDEX) {
    const kbFilePath = resolve(root, "agent/kb", doc.file);
    if (!existsSync(kbFilePath)) {
      throw new Error(`Missing KB runbook file: ${kbFilePath}`);
    }
  }
}

function loadLocalKbDocuments(root: string): LocalKbDocument[] {
  return KB_DOC_INDEX.map((doc) => {
    const fullPath = resolve(root, "agent/kb", doc.file);
    const text = readFileSync(fullPath, "utf8");
    return {
      id: doc.id,
      name: `[Triage KB] ${doc.title}`,
      file: doc.file,
      url: doc.url,
      text,
      bytes: Buffer.byteLength(text, "utf8"),
    };
  });
}

async function syncKnowledgeBase(
  client: ElevenLabsClient,
  docs: LocalKbDocument[],
): Promise<KnowledgeBaseAttachment[]> {
  const existingByName = new Map<string, string>();
  let cursor: string | undefined;

  do {
    const page = await client.conversationalAi.knowledgeBase.list({
      pageSize: 100,
      ...(cursor ? { cursor } : {}),
    });
    for (const item of page.documents) {
      if (item.name && item.id) {
        existingByName.set(item.name, item.id);
      }
    }
    cursor = page.hasMore ? page.nextCursor : undefined;
  } while (cursor);

  const attachments: KnowledgeBaseAttachment[] = [];
  for (const doc of docs) {
    const existingId = existingByName.get(doc.name);
    if (existingId) {
      console.log(`Reusing KB document "${doc.name}" (${existingId})`);
      attachments.push({
        type: "text",
        id: existingId,
        name: doc.name,
        usage_mode: "auto",
      });
      continue;
    }

    const created = await client.conversationalAi.knowledgeBase.documents.createFromText({
      name: doc.name,
      text: doc.text,
    });
    console.log(`Created KB document "${doc.name}" (${created.id})`);
    attachments.push({
      type: "text",
      id: created.id,
      name: doc.name,
      usage_mode: "auto",
    });
  }

  return attachments;
}

async function main(): Promise<void> {
  loadDotEnv();
  const root = process.cwd();
  const dryRun = process.argv.includes("--dry-run");
  const syncKb = process.argv.includes("--sync-kb");

  const configPath = resolve(root, "agent/agent-config.json");
  const promptPath = resolve(root, "agent/system-prompt.md");

  const config = JSON.parse(readFileSync(configPath, "utf8")) as AgentConfig;
  validateAgentConfig(config, root);
  const systemPrompt = readFileSync(promptPath, "utf8").trim();

  const kbDocuments = syncKb ? loadLocalKbDocuments(root) : [];

  const payload = {
    ...config,
    conversation_config: {
      ...config.conversation_config,
      agent: {
        ...config.conversation_config.agent,
        prompt: {
          ...config.conversation_config.agent.prompt,
          prompt: systemPrompt,
          ...(syncKb && dryRun
            ? {
                knowledge_base: kbDocuments.map((doc) => ({
                  type: "text" as const,
                  id: `dry_run_${doc.id}`,
                  name: doc.name,
                  usage_mode: "auto" as const,
                })),
              }
            : {}),
        },
      },
    },
  };

  if (dryRun) {
    if (syncKb) {
      console.log(
        JSON.stringify(
          {
            mode: "dry-run",
            syncKb: true,
            kbDocuments: kbDocuments.map((doc) => ({
              id: doc.id,
              name: doc.name,
              file: doc.file,
              url: doc.url,
              bytes: doc.bytes,
              usage_mode: "auto",
            })),
            agentPayload: payload,
          },
          null,
          2,
        ),
      );
      return;
    }
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!isConfiguredValue(apiKey)) {
    console.error(
      "Missing ELEVENLABS_API_KEY. Set it in .env or pass --dry-run to inspect the payload.",
    );
    process.exit(1);
  }

  if (syncKb) {
    const client = new ElevenLabsClient({ apiKey });
    const attachments = await syncKnowledgeBase(client, kbDocuments);
    payload.conversation_config.agent.prompt.knowledge_base = attachments;
  }

  const existingAgentId = process.env.ELEVENLABS_AGENT_ID;
  const isUpdate = isConfiguredValue(existingAgentId);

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
