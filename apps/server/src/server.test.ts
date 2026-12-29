import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import type { ElevenLabsService } from "./elevenlabs.js";
import { KbSearchIndex } from "./kb-search.js";
import { TicketStore } from "./tickets-store.js";

function startServer(
  elevenlabs: ElevenLabsService,
  tempDir: string,
  webhookSecret = "whsec_test_secret",
): Promise<{ server: Server; baseUrl: string }> {
  const store = new TicketStore(join(tempDir, "tickets.json"));
  const kb = new KbSearchIndex(resolve(process.cwd(), "agent/kb"));
  const app = createApp({
    env: {
      PORT: 0,
      ELEVENLABS_API_KEY: "sk_test_key",
      ELEVENLABS_AGENT_ID: "agent_test_123",
      ELEVENLABS_WEBHOOK_SECRET: webhookSecret,
      TICKETS_STORE_PATH: join(tempDir, "tickets.json"),
    },
    elevenlabs,
    store,
    kb,
  });

  return new Promise((resolvePromise) => {
    const server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (addr && typeof addr === "object") {
        resolvePromise({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
      }
    });
  });
}

describe("Triage API server", () => {
  const cleanupDirs: string[] = [];
  const servers: Server[] = [];

  afterEach(async () => {
    for (const server of servers.splice(0)) {
      await new Promise<void>((res) => server.close(() => res()));
    }
    for (const dir of cleanupDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  const makeMockService = (overrides: Partial<ElevenLabsService> = {}): ElevenLabsService => ({
    async getSignedUrl() {
      return "wss://api.elevenlabs.io/v1/convai/conversation?signed=true";
    },
    async constructWebhookEvent(rawBody, signature, secret) {
      if (secret !== "whsec_test_secret" || signature !== "valid_sig") {
        throw new Error("Invalid signature");
      }
      return JSON.parse(rawBody) as unknown;
    },
    ...overrides,
  });

  it("mints signed URLs via server-side ElevenLabs service", async () => {
    const dir = mkdtempSync(join(tmpdir(), "triage-test-"));
    cleanupDirs.push(dir);
    const { server, baseUrl } = await startServer(makeMockService(), dir);
    servers.push(server);

    const res = await fetch(`${baseUrl}/api/session/signed-url`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { signedUrl: string };
    expect(body.signedUrl).toContain("wss://api.elevenlabs.io");
  });

  it("creates, routes, persists, and lists tickets", async () => {
    const dir = mkdtempSync(join(tmpdir(), "triage-test-"));
    cleanupDirs.push(dir);
    const { server, baseUrl } = await startServer(makeMockService(), dir);
    servers.push(server);

    const createRes = await fetch(`${baseUrl}/api/tickets`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Production ElevenAgents 503 outage",
        summary: "All live calls failing with HTTP 503 during session setup.",
        productArea: "elevenagents",
        issueCategory: "outage_or_5xx",
        environment: "production",
        planTier: "enterprise",
        errorCode: "HTTP 503",
        impactSummary: "All traffic impacted",
        conversationId: "conv_live_001",
      }),
    });

    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      ticket: { id: string; severity: string; assignedQueue: string };
    };
    expect(created.ticket.severity).toBe("P1");
    expect(created.ticket.assignedQueue).toBe("escalations-oncall");

    const listRes = await fetch(`${baseUrl}/api/tickets`);
    const listBody = (await listRes.json()) as { tickets: Array<{ id: string }> };
    expect(listBody.tickets).toHaveLength(1);
    expect(listBody.tickets[0]?.id).toBe(created.ticket.id);
  });

  it("rejects webhooks without valid signature and attaches analysis when valid", async () => {
    const dir = mkdtempSync(join(tmpdir(), "triage-test-"));
    cleanupDirs.push(dir);
    const { server, baseUrl } = await startServer(makeMockService(), dir);
    servers.push(server);

    const ticketRes = await fetch(`${baseUrl}/api/tickets`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Webhook HMAC mismatch",
        summary: "Staging webhook returns 400 when express.json runs first.",
        productArea: "webhooks",
        issueCategory: "webhook_failure",
        environment: "staging",
        conversationId: "conv_webhook_42",
      }),
    });
    const { ticket } = (await ticketRes.json()) as { ticket: { id: string } };

    // Missing header -> 400
    const missingSigRes = await fetch(`${baseUrl}/api/webhooks/post-call`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "post_call_transcription" }),
    });
    expect(missingSigRes.status).toBe(400);

    // Bad signature -> 400
    const badSigRes = await fetch(`${baseUrl}/api/webhooks/post-call`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "ElevenLabs-Signature": "bad_sig",
      },
      body: JSON.stringify({ type: "post_call_transcription" }),
    });
    expect(badSigRes.status).toBe(400);

    // Valid signature -> 200 and enriches matching ticket
    const validRes = await fetch(`${baseUrl}/api/webhooks/post-call`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "ElevenLabs-Signature": "valid_sig",
      },
      body: JSON.stringify({
        type: "post_call_transcription",
        data: {
          conversation_id: "conv_webhook_42",
          analysis: {
            call_successful: "success",
            transcript_summary: "Resolved by advising raw body parsing.",
            data_collection_results: {
              severity: { value: "P3" },
            },
            evaluation_criteria_results: {
              no_secret_leakage: {
                criteria_id: "no_secret_leakage",
                result: "success",
                rationale: "Agent did not request raw keys.",
              },
            },
          },
        },
      }),
    });
    expect(validRes.status).toBe(200);
    const validBody = (await validRes.json()) as { matchedTicketId: string | null };
    expect(validBody.matchedTicketId).toBe(ticket.id);

    const listRes = await fetch(`${baseUrl}/api/tickets`);
    const listBody = (await listRes.json()) as {
      tickets: Array<{ postCallAnalysis?: { callSuccessful?: string } }>;
    };
    expect(listBody.tickets[0]?.postCallAnalysis?.callSuccessful).toBe("success");
  });

  it("ranks curated KB docs for troubleshooting queries", async () => {
    const dir = mkdtempSync(join(tmpdir(), "triage-test-"));
    cleanupDirs.push(dir);
    const { server, baseUrl } = await startServer(makeMockService(), dir);
    servers.push(server);

    const res = await fetch(`${baseUrl}/api/kb/search?q=hmac+signature+raw+body`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { results: Array<{ id: string }> };
    expect(body.results[0]?.id).toBe("webhooks-and-hmac");
  });
});
