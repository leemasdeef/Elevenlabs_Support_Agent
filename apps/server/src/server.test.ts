import { createHmac } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  KB_DOC_INDEX,
  type TriageTicket,
  extractHtmlTitle,
  validateDocLinkCheck,
} from "@triage/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app.js";
import { type AppEnv, parseDotEnv } from "./env.js";
import {
  type ElevenLabsService,
  createElevenLabsService,
} from "./elevenlabs.js";
import { KbSearchIndex } from "./kb-search.js";
import { TicketStore } from "./tickets-store.js";

function signWebhookPayload(
  rawBody: string,
  secret: string,
  timestampSec: number = Math.floor(Date.now() / 1000),
): string {
  const digest = createHmac("sha256", secret)
    .update(`${timestampSec}.${rawBody}`)
    .digest("hex");
  return `t=${timestampSec},v0=${digest}`;
}

function makeRealWebhookService(
  getSignedUrlImpl: ElevenLabsService["getSignedUrl"] = async () =>
    "wss://api.elevenlabs.io/v1/convai/conversation?signed=true",
  getWebrtcTokenImpl: ElevenLabsService["getWebrtcToken"] = async () =>
    "rtc_token_test_abc123",
): ElevenLabsService {
  const realService = createElevenLabsService("sk_test_dummy");
  return {
    getSignedUrl: getSignedUrlImpl,
    getWebrtcToken: getWebrtcTokenImpl,
    constructWebhookEvent: realService.constructWebhookEvent,
  };
}

function startServer(
  elevenlabs: ElevenLabsService,
  tempDir: string,
  envOverrides: Partial<AppEnv> = {},
): Promise<{ server: Server; baseUrl: string; storePath: string; store: TicketStore }> {
  const storePath = join(tempDir, "tickets.json");
  const store = new TicketStore(storePath);
  const kb = new KbSearchIndex(resolve(process.cwd(), "agent/kb"));
  const app = createApp({
    env: {
      NODE_ENV: "development",
      PORT: 0,
      ELEVENLABS_API_KEY: "sk_test_key",
      ELEVENLABS_AGENT_ID: "agent_test_123",
      ELEVENLABS_WEBHOOK_SECRET: "whsec_test_secret",
      TICKETS_STORE_PATH: storePath,
      CORS_ORIGINS: "http://localhost:5173,https://triage.example.com",
      RATE_LIMIT_SESSION_MAX: 10,
      RATE_LIMIT_TICKETS_MAX: 30,
      ...envOverrides,
    },
    elevenlabs,
    store,
    kb,
  });

  return new Promise((resolvePromise) => {
    const server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (addr && typeof addr === "object") {
        resolvePromise({
          server,
          baseUrl: `http://127.0.0.1:${addr.port}`,
          storePath,
          store,
        });
      }
    });
  });
}

describe("Triage API server", () => {
  const cleanupDirs: string[] = [];
  const servers: Server[] = [];

  const createTempDir = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "triage-test-"));
    cleanupDirs.push(dir);
    return dir;
  };

  afterEach(async () => {
    vi.restoreAllMocks();
    for (const server of servers.splice(0)) {
      await new Promise<void>((res) => server.close(() => res()));
    }
    for (const dir of cleanupDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("mints signed URLs via server-side ElevenLabs service", async () => {
    const dir = createTempDir();
    const { server, baseUrl } = await startServer(makeRealWebhookService(), dir);
    servers.push(server);

    const res = await fetch(`${baseUrl}/api/session/signed-url`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { signedUrl: string };
    expect(body.signedUrl).toContain("wss://api.elevenlabs.io");
  });

  it("sanitizes upstream signed-url errors with a requestId", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const dir = createTempDir();
    const failingService = makeRealWebhookService(async () => {
      throw new Error("Sensitive upstream SDK stack detail: internal_host_10.0.0.5");
    });
    const { server, baseUrl } = await startServer(failingService, dir);
    servers.push(server);

    const res = await fetch(`${baseUrl}/api/session/signed-url`);
    expect(res.status).toBe(502);
    const body = (await res.json()) as { error: string; requestId: string };
    expect(body.error).toBe("Failed to initialize ElevenLabs session");
    expect(body.requestId).toMatch(/^[a-f0-9]{8}$/);
    expect(JSON.stringify(body)).not.toContain("internal_host_10.0.0.5");
    expect(errorSpy).toHaveBeenCalledOnce();
  });

  it("mints WebRTC conversation tokens and sanitizes upstream errors", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const dir = createTempDir();
    const { server, baseUrl } = await startServer(makeRealWebhookService(), dir);
    servers.push(server);

    const res = await fetch(`${baseUrl}/api/session/webrtc-token`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { token: string };
    expect(body.token).toBe("rtc_token_test_abc123");

    const dirMissing = createTempDir();
    const unconfigured = await startServer(makeRealWebhookService(), dirMissing, {
      ELEVENLABS_API_KEY: "your_api_key_here",
    });
    servers.push(unconfigured.server);
    expect(
      (await fetch(`${unconfigured.baseUrl}/api/session/webrtc-token`)).status,
    ).toBe(503);

    const dirFail = createTempDir();
    const failing = await startServer(
      makeRealWebhookService(undefined, async () => {
        throw new Error("Sensitive WebRTC secret stack: internal_rtc_10.9.9.9");
      }),
      dirFail,
    );
    servers.push(failing.server);
    const failRes = await fetch(`${failing.baseUrl}/api/session/webrtc-token`);
    expect(failRes.status).toBe(502);
    const failBody = (await failRes.json()) as {
      error: string;
      requestId: string;
    };
    expect(failBody.error).toBe("Failed to initialize ElevenLabs session");
    expect(failBody.requestId).toMatch(/^[a-f0-9]{8}$/);
    expect(JSON.stringify(failBody)).not.toContain("internal_rtc_10.9.9.9");
    expect(errorSpy).toHaveBeenCalledOnce();
  });

  it("creates, routes, persists, and lists tickets", async () => {
    const dir = createTempDir();
    const { server, baseUrl } = await startServer(makeRealWebhookService(), dir);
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
      redactionApplied: { count: number; patterns: string[] };
    };
    expect(created.ticket.severity).toBe("P1");
    expect(created.ticket.assignedQueue).toBe("escalations-oncall");
    expect(created.redactionApplied).toEqual({ count: 0, patterns: [] });

    const listRes = await fetch(`${baseUrl}/api/tickets`);
    const listBody = (await listRes.json()) as { tickets: Array<{ id: string }> };
    expect(listBody.tickets).toHaveLength(1);
    expect(listBody.tickets[0]?.id).toBe(created.ticket.id);
  });

  it("supports full ticket lifecycle CRUD (GET/:id, PATCH/:id with redaction, DELETE/:id, 400/404)", async () => {
    const dir = createTempDir();
    const { server, baseUrl, storePath } = await startServer(
      makeRealWebhookService(),
      dir,
    );
    servers.push(server);

    // 404 on unknown ticket
    expect((await fetch(`${baseUrl}/api/tickets/TSE-MISSING`)).status).toBe(404);
    expect(
      (
        await fetch(`${baseUrl}/api/tickets/TSE-MISSING`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "resolved" }),
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await fetch(`${baseUrl}/api/tickets/TSE-MISSING`, {
          method: "DELETE",
        })
      ).status,
    ).toBe(404);

    // Create ticket
    const createRes = await fetch(`${baseUrl}/api/tickets`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Staging webhook retry loop",
        summary: "Webhook endpoint failed signature verification on retries.",
        productArea: "webhooks",
        issueCategory: "webhook_failure",
        environment: "staging",
      }),
    });
    expect(createRes.status).toBe(201);
    const { ticket: created } = (await createRes.json()) as {
      ticket: TriageTicket;
    };

    // GET /:id
    const getRes = await fetch(`${baseUrl}/api/tickets/${created.id}`);
    expect(getRes.status).toBe(200);
    const getBody = (await getRes.json()) as { ticket: TriageTicket };
    expect(getBody.ticket.id).toBe(created.id);
    expect(getBody.ticket.status).toBe("open");

    // 400 on empty PATCH payload and invalid status
    expect(
      (
        await fetch(`${baseUrl}/api/tickets/${created.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await fetch(`${baseUrl}/api/tickets/${created.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "invalid_status" }),
        })
      ).status,
    ).toBe(400);

    // PATCH /:id with status + resolutionNotes containing a raw secret
    const rawSecret = "whsec_patch_secret_987654";
    const patchRes = await fetch(`${baseUrl}/api/tickets/${created.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status: "resolved",
        resolutionNotes: `Fixed raw body parser; rotated ${rawSecret}.`,
      }),
    });
    expect(patchRes.status).toBe(200);
    const patchBody = (await patchRes.json()) as {
      ticket: TriageTicket;
      redactionApplied: { count: number; patterns: string[] };
    };
    expect(patchBody.ticket.status).toBe("resolved");
    expect(patchBody.ticket.updatedAt).toBeDefined();
    expect(patchBody.ticket.secretsRedacted).toBe(true);
    expect(patchBody.ticket.resolutionNotes).toContain(
      "[REDACTED_WEBHOOK_SECRET]",
    );
    expect(patchBody.ticket.resolutionNotes).not.toContain(rawSecret);
    expect(patchBody.redactionApplied).toEqual({
      count: 1,
      patterns: ["webhook_secret"],
    });

    // Subsequent status-only PATCH preserves secretsRedacted: true
    const patch2Res = await fetch(`${baseUrl}/api/tickets/${created.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "in_progress" }),
    });
    expect(patch2Res.status).toBe(200);
    const patch2Body = (await patch2Res.json()) as { ticket: TriageTicket };
    expect(patch2Body.ticket.status).toBe("in_progress");
    expect(patch2Body.ticket.secretsRedacted).toBe(true);

    // Verify persistence across TicketStore reload and no raw secret on disk
    const disk = readFileSync(storePath, "utf8");
    expect(disk).not.toContain(rawSecret);
    const reloaded = new TicketStore(storePath);
    const reloadedTicket = reloaded.getById(created.id);
    expect(reloadedTicket?.status).toBe("in_progress");
    expect(reloadedTicket?.resolutionNotes).toContain(
      "[REDACTED_WEBHOOK_SECRET]",
    );
    expect(reloadedTicket?.secretsRedacted).toBe(true);

    // DELETE /:id
    const deleteRes = await fetch(`${baseUrl}/api/tickets/${created.id}`, {
      method: "DELETE",
    });
    expect(deleteRes.status).toBe(200);
    expect(await deleteRes.json()).toEqual({ deleted: true, id: created.id });

    // Confirm deleted from API and reloaded store
    expect(
      (await fetch(`${baseUrl}/api/tickets/${created.id}`)).status,
    ).toBe(404);
    expect(new TicketStore(storePath).getById(created.id)).toBeNull();
  });

  it("redacts secrets end-to-end on POST /api/tickets and never persists raw secrets", async () => {
    const dir = createTempDir();
    const { server, baseUrl, storePath } = await startServer(
      makeRealWebhookService(),
      dir,
    );
    servers.push(server);

    const rawApiKey = "sk_live_1234567890abcdefghij";
    const rawWebhookSecret = "whsec_super_secret_999";

    const createRes = await fetch(`${baseUrl}/api/tickets`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "401 errors with pasted key",
        summary: `Using ${rawApiKey} and webhook ${rawWebhookSecret} caused failures.`,
        productArea: "billing_auth",
        issueCategory: "auth_or_rate_limit",
        environment: "staging",
      }),
    });

    expect(createRes.status).toBe(201);
    const body = (await createRes.json()) as {
      ticket: TriageTicket;
      redactionApplied: { count: number; patterns: string[] };
    };
    expect(body.ticket.secretsRedacted).toBe(true);
    expect(body.ticket.summary).toContain("[REDACTED_API_KEY]");
    expect(body.ticket.summary).toContain("[REDACTED_WEBHOOK_SECRET]");
    expect(body.ticket.summary).not.toContain(rawApiKey);
    expect(body.ticket.summary).not.toContain(rawWebhookSecret);
    expect(body.redactionApplied.count).toBe(2);
    expect(body.redactionApplied.patterns).toEqual([
      "elevenlabs_api_key",
      "webhook_secret",
    ]);

    const diskContents = readFileSync(storePath, "utf8");
    expect(diskContents).toContain("[REDACTED_API_KEY]");
    expect(diskContents).toContain("[REDACTED_WEBHOOK_SECRET]");
    expect(diskContents).not.toContain(rawApiKey);
    expect(diskContents).not.toContain(rawWebhookSecret);
  });

  it("verifies real HMAC-SHA256 webhook signatures and rejects invalid/tampered/expired requests", async () => {
    const dir = createTempDir();
    const webhookSecret = "whsec_real_hmac_secret";
    const { server, baseUrl } = await startServer(makeRealWebhookService(), dir, {
      ELEVENLABS_WEBHOOK_SECRET: webhookSecret,
    });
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

    const rawPayload = JSON.stringify({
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
    });

    // Missing header -> 400
    const missingSigRes = await fetch(`${baseUrl}/api/webhooks/post-call`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: rawPayload,
    });
    expect(missingSigRes.status).toBe(400);

    // Tampered raw body whitespace -> 400
    const validSigForOriginal = signWebhookPayload(rawPayload, webhookSecret);
    const tamperedRes = await fetch(`${baseUrl}/api/webhooks/post-call`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "ElevenLabs-Signature": validSigForOriginal,
      },
      body: `${rawPayload} `,
    });
    expect(tamperedRes.status).toBe(400);

    // Wrong secret -> 400
    const wrongSecretSig = signWebhookPayload(rawPayload, "whsec_wrong_secret");
    const wrongSecretRes = await fetch(`${baseUrl}/api/webhooks/post-call`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "ElevenLabs-Signature": wrongSecretSig,
      },
      body: rawPayload,
    });
    expect(wrongSecretRes.status).toBe(400);

    // Expired timestamp (31 minutes ago) -> 400
    const expiredTs = Math.floor(Date.now() / 1000) - 31 * 60;
    const expiredSig = signWebhookPayload(rawPayload, webhookSecret, expiredTs);
    const expiredRes = await fetch(`${baseUrl}/api/webhooks/post-call`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "ElevenLabs-Signature": expiredSig,
      },
      body: rawPayload,
    });
    expect(expiredRes.status).toBe(400);

    // Valid signature -> 200 and enriches matching ticket
    const validRes = await fetch(`${baseUrl}/api/webhooks/post-call`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "ElevenLabs-Signature": validSigForOriginal,
      },
      body: rawPayload,
    });
    expect(validRes.status).toBe(200);
    const validBody = (await validRes.json()) as {
      received: boolean;
      type: string;
      matchedTicketId: string | null;
      buffered: boolean;
    };
    expect(validBody).toEqual({
      received: true,
      type: "post_call_transcription",
      matchedTicketId: ticket.id,
      buffered: false,
    });

    const listRes = await fetch(`${baseUrl}/api/tickets`);
    const listBody = (await listRes.json()) as { tickets: TriageTicket[] };
    expect(listBody.tickets[0]?.postCallAnalysis?.callSuccessful).toBe("success");
    expect(listBody.tickets[0]?.postCallAnalysis?.eventType).toBe(
      "post_call_transcription",
    );
  });

  it("buffers out-of-order post-call webhooks and auto-attaches on ticket creation", async () => {
    const dir = createTempDir();
    const webhookSecret = "whsec_out_of_order";
    const { server, baseUrl, store } = await startServer(
      makeRealWebhookService(),
      dir,
      { ELEVENLABS_WEBHOOK_SECRET: webhookSecret },
    );
    servers.push(server);

    const rawPayload = JSON.stringify({
      type: "post_call_transcription",
      data: {
        conversation_id: "conv_early_webhook",
        analysis: {
          call_successful: "success",
          transcript_summary: "Arrived before ticket submission.",
        },
      },
    });
    const sig = signWebhookPayload(rawPayload, webhookSecret);

    const webhookRes = await fetch(`${baseUrl}/api/webhooks/post-call`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "ElevenLabs-Signature": sig,
      },
      body: rawPayload,
    });
    expect(webhookRes.status).toBe(200);
    const webhookBody = (await webhookRes.json()) as {
      matchedTicketId: string | null;
      buffered: boolean;
    };
    expect(webhookBody.matchedTicketId).toBeNull();
    expect(webhookBody.buffered).toBe(true);
    expect(store.pendingCount()).toBe(1);

    const ticketRes = await fetch(`${baseUrl}/api/tickets`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Ticket created after webhook",
        summary: "Customer submitted form after the voice call ended.",
        conversationId: "conv_early_webhook",
      }),
    });
    expect(ticketRes.status).toBe(201);
    const { ticket } = (await ticketRes.json()) as { ticket: TriageTicket };
    expect(ticket.postCallAnalysis?.transcriptSummary).toBe(
      "Arrived before ticket submission.",
    );
    expect(store.pendingCount()).toBe(0);
  });

  it("handles call_initiation_failure webhooks with real HMAC signature", async () => {
    const dir = createTempDir();
    const webhookSecret = "whsec_call_fail";
    const { server, baseUrl } = await startServer(makeRealWebhookService(), dir, {
      ELEVENLABS_WEBHOOK_SECRET: webhookSecret,
    });
    servers.push(server);

    const ticketRes = await fetch(`${baseUrl}/api/tickets`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Outbound call failed to connect",
        summary: "Voice agent call failed before ringing the user.",
        productArea: "elevenagents",
        issueCategory: "connection_failure",
        environment: "production",
        conversationId: "conv_init_fail_1",
      }),
    });
    const { ticket } = (await ticketRes.json()) as { ticket: TriageTicket };

    const rawPayload = JSON.stringify({
      type: "call_initiation_failure",
      data: {
        conversation_id: "conv_init_fail_1",
        failure_reason: "busy_or_no_answer",
      },
    });
    const sig = signWebhookPayload(rawPayload, webhookSecret);

    const res = await fetch(`${baseUrl}/api/webhooks/post-call`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "ElevenLabs-Signature": sig,
      },
      body: rawPayload,
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      received: boolean;
      type: string;
      matchedTicketId: string | null;
      buffered: boolean;
    };
    expect(body).toEqual({
      received: true,
      type: "call_initiation_failure",
      matchedTicketId: ticket.id,
      buffered: false,
    });

    const listRes = await fetch(`${baseUrl}/api/tickets`);
    const listBody = (await listRes.json()) as { tickets: TriageTicket[] };
    expect(listBody.tickets[0]?.postCallAnalysis?.eventType).toBe(
      "call_initiation_failure",
    );
    expect(listBody.tickets[0]?.postCallAnalysis?.failureReason).toBe(
      "busy_or_no_answer",
    );
    expect(listBody.tickets[0]?.postCallAnalysis?.callSuccessful).toBe("failure");
  });

  it("enforces rate limits with 429 and Retry-After header", async () => {
    const dir = createTempDir();
    const { server, baseUrl } = await startServer(makeRealWebhookService(), dir, {
      RATE_LIMIT_SESSION_MAX: 2,
      RATE_LIMIT_TICKETS_MAX: 1,
    });
    servers.push(server);

    expect((await fetch(`${baseUrl}/api/session/signed-url`)).status).toBe(200);
    expect((await fetch(`${baseUrl}/api/session/webrtc-token`)).status).toBe(200);
    const limitedSession = await fetch(`${baseUrl}/api/session/webrtc-token`);
    expect(limitedSession.status).toBe(429);
    expect(Number(limitedSession.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);

    const validTicketPayload = JSON.stringify({
      title: "First allowed ticket",
      summary: "This ticket request should succeed under rate limit.",
    });
    const firstTicket = await fetch(`${baseUrl}/api/tickets`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: validTicketPayload,
    });
    expect(firstTicket.status).toBe(201);

    const limitedTicket = await fetch(`${baseUrl}/api/tickets`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: validTicketPayload,
    });
    expect(limitedTicket.status).toBe(429);
    expect(Number(limitedTicket.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
  });

  it("allows configured CORS origins and blocks disallowed browser origins", async () => {
    const dir = createTempDir();
    const { server, baseUrl } = await startServer(makeRealWebhookService(), dir, {
      CORS_ORIGINS: "http://localhost:5173,https://triage.example.com",
    });
    servers.push(server);

    const allowed = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: "http://localhost:5173" },
    });
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get("access-control-allow-origin")).toBe(
      "http://localhost:5173",
    );

    const disallowed = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: "https://evil.attacker.example" },
    });
    expect(disallowed.status).toBe(200);
    expect(disallowed.headers.get("access-control-allow-origin")).toBeNull();

    const noOrigin = await fetch(`${baseUrl}/api/health`);
    expect(noOrigin.status).toBe(200);
  });

  it("ranks curated KB docs with real markdown excerpts and serves GET /api/kb/:id", async () => {
    const dir = createTempDir();
    const { server, baseUrl } = await startServer(makeRealWebhookService(), dir);
    servers.push(server);

    const hmacRes = await fetch(`${baseUrl}/api/kb/search?q=hmac+signature+raw+body`);
    expect(hmacRes.status).toBe(200);
    const hmacBody = (await hmacRes.json()) as {
      results: Array<{ id: string; summary: string; snippet: string }>;
    };
    expect(hmacBody.results[0]?.id).toBe("webhooks-and-hmac");

    const sipRes = await fetch(`${baseUrl}/api/kb/search?q=twilio+ulaw+sip`);
    expect(sipRes.status).toBe(200);
    const sipBody = (await sipRes.json()) as {
      results: Array<{ id: string; summary: string; snippet: string }>;
    };
    expect(sipBody.results[0]?.id).toBe("telephony-twilio-and-sip");
    expect(sipBody.results[0]?.snippet).not.toBe(sipBody.results[0]?.summary);
    expect(sipBody.results[0]?.snippet.toLowerCase()).toMatch(/ulaw|twilio|sip/);

    const llmRes = await fetch(`${baseUrl}/api/kb/search?q=custom+llm+tool+schema`);
    expect(llmRes.status).toBe(200);
    const llmBody = (await llmRes.json()) as {
      results: Array<{ id: string; summary: string; snippet: string }>;
    };
    expect(llmBody.results[0]?.id).toBe("llm-orchestration-and-tools");

    const docRes = await fetch(`${baseUrl}/api/kb/telephony-twilio-and-sip`);
    expect(docRes.status).toBe(200);
    const docBody = (await docRes.json()) as {
      doc: { id: string; title: string; content: string; keywords: string[] };
    };
    expect(docBody.doc.id).toBe("telephony-twilio-and-sip");
    expect(docBody.doc.content).toContain("```javascript");
    expect(docBody.doc.content).toContain("```python");

    const missingRes = await fetch(`${baseUrl}/api/kb/does-not-exist`);
    expect(missingRes.status).toBe(404);
    expect(await missingRes.json()).toEqual({ error: "Runbook not found" });
  });

  it("serves GET /api/tickets/insights before /:id with accurate counts, productGaps, and markdownDigest", async () => {
    const dir = createTempDir();
    const { server, baseUrl } = await startServer(makeRealWebhookService(), dir);
    servers.push(server);

    const createPayload = (title: string, errorCode: string) => ({
      title,
      summary: "Production ElevenAgents connection failure during token exchange.",
      productArea: "elevenagents",
      issueCategory: "connection_failure",
      environment: "production",
      planTier: "enterprise",
      errorCode,
      impactSummary: "All live calls impacted",
    });

    const t1Res = await fetch(`${baseUrl}/api/tickets`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(createPayload("First outage", "http 503")),
    });
    const t2Res = await fetch(`${baseUrl}/api/tickets`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(createPayload("Second outage", "HTTP 503")),
    });
    expect(t1Res.status).toBe(201);
    expect(t2Res.status).toBe(201);

    const res = await fetch(`${baseUrl}/api/tickets/insights`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      insights: {
        totalTickets: number;
        topErrorCodes: Array<{ code: string; count: number }>;
        productGaps: Array<{
          key: string;
          count: number;
          highestSeverity: string;
        }>;
      };
      markdownDigest: string;
    };

    expect(body.insights.totalTickets).toBe(2);
    expect(body.insights.topErrorCodes).toEqual([
      { code: "HTTP 503", count: 2 },
    ]);
    expect(body.insights.productGaps).toHaveLength(1);
    expect(body.insights.productGaps[0]).toMatchObject({
      key: "elevenagents:connection_failure",
      count: 2,
      highestSeverity: "P1",
    });
    expect(body.markdownDigest).toContain("# Engineering & Product Gap Digest");
    expect(body.markdownDigest).toContain("elevenagents / connection_failure");
  });

  it("simulates real signed webhooks (valid, call_initiation_failure, tamper, wrongSecret, expired) and gates production", async () => {
    const dir = createTempDir();
    // Omit ELEVENLABS_WEBHOOK_SECRET in dev mode -> exercises local_simulator fallback!
    const { server, baseUrl } = await startServer(makeRealWebhookService(), dir, {
      NODE_ENV: "development",
      ELEVENLABS_WEBHOOK_SECRET: undefined,
    });
    servers.push(server);

    const cfgRes = await fetch(`${baseUrl}/api/diagnostics/config`);
    expect(cfgRes.status).toBe(200);
    const cfg = (await cfgRes.json()) as Record<string, unknown>;
    expect(cfg).toEqual({
      webhookSimulatorEnabled: true,
      secretMode: "local_simulator",
    });
    expect(JSON.stringify(cfg)).not.toContain("whsec_");

    // Seed ticket matching conversationId
    const ticketRes = await fetch(`${baseUrl}/api/tickets`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Simulator target ticket",
        summary: "Ready to receive simulated HMAC-signed webhook events.",
        productArea: "webhooks",
        issueCategory: "webhook_failure",
        environment: "staging",
        conversationId: "conv_sim_test_1",
      }),
    });
    const { ticket } = (await ticketRes.json()) as { ticket: TriageTicket };

    // 1. Tampered raw body -> webhookStatus: 400, verified: false
    const tamperRes = await fetch(`${baseUrl}/api/diagnostics/simulate-webhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        conversationId: "conv_sim_test_1",
        tamperBody: true,
      }),
    });
    expect(tamperRes.status).toBe(200);
    const tamperBody = (await tamperRes.json()) as {
      webhookStatus: number;
      verified: boolean;
      secretMode: string;
      signatureHeader: string;
      matchedTicket: TriageTicket | null;
    };
    expect(tamperBody.webhookStatus).toBe(400);
    expect(tamperBody.verified).toBe(false);
    expect(tamperBody.secretMode).toBe("local_simulator");
    expect(tamperBody.signatureHeader).toMatch(/^t=\d+,v0=[a-f0-9]{64}$/);
    expect(tamperBody.matchedTicket).toBeNull();
    expect(JSON.stringify(tamperBody)).not.toContain(
      "whsec_local_simulator_dev_only",
    );

    // 2. Wrong secret -> webhookStatus: 400, verified: false
    const wrongRes = await fetch(`${baseUrl}/api/diagnostics/simulate-webhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        conversationId: "conv_sim_test_1",
        wrongSecret: true,
      }),
    });
    expect(wrongRes.status).toBe(200);
    const wrongBody = (await wrongRes.json()) as {
      webhookStatus: number;
      verified: boolean;
    };
    expect(wrongBody.webhookStatus).toBe(400);
    expect(wrongBody.verified).toBe(false);

    // 3. Expired timestamp -> webhookStatus: 400, verified: false
    const expRes = await fetch(`${baseUrl}/api/diagnostics/simulate-webhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        conversationId: "conv_sim_test_1",
        expiredTimestamp: true,
      }),
    });
    expect(expRes.status).toBe(200);
    const expBody = (await expRes.json()) as {
      webhookStatus: number;
      verified: boolean;
    };
    expect(expBody.webhookStatus).toBe(400);
    expect(expBody.verified).toBe(false);

    // 4. Valid post_call_transcription -> webhookStatus: 200, verified: true, enriches ticket
    const okRes = await fetch(`${baseUrl}/api/diagnostics/simulate-webhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        conversationId: "conv_sim_test_1",
        eventType: "post_call_transcription",
        callSuccessful: "success",
      }),
    });
    expect(okRes.status).toBe(200);
    const okBody = (await okRes.json()) as {
      webhookStatus: number;
      verified: boolean;
      matchedTicket: TriageTicket | null;
      webhookResponse: { matchedTicketId: string | null; buffered: boolean };
    };
    expect(okBody.webhookStatus).toBe(200);
    expect(okBody.verified).toBe(true);
    expect(okBody.webhookResponse.matchedTicketId).toBe(ticket.id);
    expect(okBody.webhookResponse.buffered).toBe(false);
    expect(okBody.matchedTicket?.postCallAnalysis?.eventType).toBe(
      "post_call_transcription",
    );
    expect(okBody.matchedTicket?.postCallAnalysis?.evaluations).toHaveLength(3);

    // 5. Valid call_initiation_failure -> attaches failureReason
    const failEventRes = await fetch(
      `${baseUrl}/api/diagnostics/simulate-webhook`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId: "conv_sim_test_1",
          eventType: "call_initiation_failure",
          failureReason: "sip_503_unavailable",
        }),
      },
    );
    expect(failEventRes.status).toBe(200);
    const failEventBody = (await failEventRes.json()) as {
      webhookStatus: number;
      verified: boolean;
      matchedTicket: TriageTicket | null;
    };
    expect(failEventBody.webhookStatus).toBe(200);
    expect(failEventBody.verified).toBe(true);
    expect(failEventBody.matchedTicket?.postCallAnalysis?.eventType).toBe(
      "call_initiation_failure",
    );
    expect(failEventBody.matchedTicket?.postCallAnalysis?.failureReason).toBe(
      "sip_503_unavailable",
    );

    // 6. Production without ENABLE_WEBHOOK_SIMULATOR=true -> 403 on simulator and 503 on unconfigured webhook
    const prodDir = createTempDir();
    const prod = await startServer(makeRealWebhookService(), prodDir, {
      NODE_ENV: "production",
      ELEVENLABS_WEBHOOK_SECRET: undefined,
      ENABLE_WEBHOOK_SIMULATOR: undefined,
    });
    servers.push(prod.server);

    const prodCfg = (await (
      await fetch(`${prod.baseUrl}/api/diagnostics/config`)
    ).json()) as { webhookSimulatorEnabled: boolean; secretMode: string };
    expect(prodCfg).toEqual({
      webhookSimulatorEnabled: false,
      secretMode: "unconfigured",
    });

    const prodSimRes = await fetch(
      `${prod.baseUrl}/api/diagnostics/simulate-webhook`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId: "conv_blocked" }),
      },
    );
    expect(prodSimRes.status).toBe(403);

    const prodWebhookRes = await fetch(`${prod.baseUrl}/api/webhooks/post-call`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "ElevenLabs-Signature": "t=1,v0=abc",
      },
      body: JSON.stringify({ type: "post_call_transcription" }),
    });
    expect(prodWebhookRes.status).toBe(503);
  });
});

describe("TicketStore persistence and recovery", () => {
  const cleanupDirs: string[] = [];

  const createTempDir = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "triage-store-"));
    cleanupDirs.push(dir);
    return dir;
  };

  afterEach(() => {
    vi.restoreAllMocks();
    for (const dir of cleanupDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("atomically persists and reloads tickets and pending analyses", () => {
    const dir = createTempDir();
    const filePath = join(dir, "tickets.json");

    const store1 = new TicketStore(filePath);
    const created = store1.create({
      title: "Persisted ticket test",
      summary: "Should survive reloading a fresh TicketStore instance.",
      conversationId: "conv_persist_1",
    });
    store1.attachPostCallAnalysis({
      conversationId: "conv_pending_reload",
      receivedAt: "2026-12-29T00:00:00.000Z",
      eventType: "post_call_transcription",
      callSuccessful: "success",
      transcriptSummary: "Buffered before reload",
      dataCollection: {},
      evaluations: [],
    });

    const store2 = new TicketStore(filePath);
    expect(store2.list()).toHaveLength(1);
    expect(store2.list()[0]?.id).toBe(created.id);
    expect(store2.pendingCount()).toBe(1);

    const attached = store2.create({
      title: "Late ticket after reload",
      summary: "Should automatically pick up buffered post-call analysis.",
      conversationId: "conv_pending_reload",
    });
    expect(attached.postCallAnalysis?.transcriptSummary).toBe(
      "Buffered before reload",
    );
    expect(store2.pendingCount()).toBe(0);
  });

  it("backs up corrupt JSON store files instead of silently wiping data", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const dir = createTempDir();
    const filePath = join(dir, "tickets.json");
    writeFileSync(filePath, "{ not valid json!!!", "utf8");

    const store = new TicketStore(filePath);
    expect(store.list()).toEqual([]);
    expect(warnSpy).toHaveBeenCalledOnce();

    const files = readdirSync(dir);
    const backup = files.find((f) => f.startsWith("tickets.json.corrupt."));
    expect(backup).toBeDefined();
    expect(readFileSync(join(dir, backup!), "utf8")).toBe("{ not valid json!!!");
  });

  it("loads legacy raw array tickets.json backwards-compatibly", () => {
    const dir = createTempDir();
    const filePath = join(dir, "tickets.json");
    const legacy: TriageTicket[] = [
      {
        id: "TSE-LEGACY01",
        createdAt: "2026-12-01T00:00:00.000Z",
        status: "open",
        severity: "P3",
        assignedQueue: "tse-general",
        routingReason: "Legacy ticket.",
        title: "Legacy array format ticket",
        summary: "Stored before object envelope with pendingAnalyses existed.",
        productArea: "webhooks",
        issueCategory: "webhook_failure",
        environment: "staging",
        planTier: "pro",
        transportMode: "webhook",
      },
    ];
    writeFileSync(filePath, JSON.stringify(legacy, null, 2), "utf8");

    const store = new TicketStore(filePath);
    expect(store.list()).toHaveLength(1);
    expect(store.list()[0]?.id).toBe("TSE-LEGACY01");
    expect(store.pendingCount()).toBe(0);
  });

  it("caps pendingAnalyses by evicting oldest receivedAt (tie-breaking by insertion order) and persists remaining entries", () => {
    const dir = createTempDir();
    const filePath = join(dir, "tickets.json");
    const store1 = new TicketStore(filePath, { maxPendingAnalyses: 3 });

    const makeAnalysis = (conversationId: string, receivedAt: string) => ({
      conversationId,
      receivedAt,
      eventType: "post_call_transcription" as const,
      callSuccessful: "success" as const,
      transcriptSummary: `Summary for ${conversationId}`,
      dataCollection: {},
      evaluations: [],
    });

    // Two entries share the oldest timestamp; tie-break evicts conv_tie_first before conv_tie_second.
    store1.attachPostCallAnalysis(
      makeAnalysis("conv_tie_first", "2026-12-29T00:00:01.000Z"),
    );
    store1.attachPostCallAnalysis(
      makeAnalysis("conv_tie_second", "2026-12-29T00:00:01.000Z"),
    );
    store1.attachPostCallAnalysis(
      makeAnalysis("conv_newest", "2026-12-29T00:00:05.000Z"),
    );
    expect(store1.pendingCount()).toBe(3);

    // Inserting an older timestamp than the cap allows should evict itself immediately.
    store1.attachPostCallAnalysis(
      makeAnalysis("conv_very_old", "2026-12-29T00:00:00.000Z"),
    );
    expect(store1.pendingCount()).toBe(3);

    // Inserting a newer entry evicts conv_tie_first (oldest remaining, earliest inserted).
    store1.attachPostCallAnalysis(
      makeAnalysis("conv_newer", "2026-12-29T00:00:03.000Z"),
    );
    expect(store1.pendingCount()).toBe(3);

    // Reload from disk and verify exact remaining set.
    const store2 = new TicketStore(filePath, { maxPendingAnalyses: 3 });
    expect(store2.pendingCount()).toBe(3);

    const disk = JSON.parse(readFileSync(filePath, "utf8")) as {
      pendingAnalyses: Record<string, unknown>;
    };
    expect(Object.keys(disk.pendingAnalyses).sort()).toEqual([
      "conv_newer",
      "conv_newest",
      "conv_tie_second",
    ]);

    const attached = store2.create({
      title: "Match newest pending",
      summary: "Should still attach remaining buffered analysis after reload.",
      conversationId: "conv_tie_second",
    });
    expect(attached.postCallAnalysis?.transcriptSummary).toBe(
      "Summary for conv_tie_second",
    );
    expect(store2.pendingCount()).toBe(2);
  });
});

describe("parseDotEnv", () => {
  it("strips matching quotes, handles export prefix, and skips comments/blank lines", () => {
    const parsed = parseDotEnv(`
      # comment line

      DOUBLE="hello world"
      SINGLE='quoted=value'
      UNQUOTED=plain_value
      export EXPORTED="from_export"
      MISMATCH="not_closed'
    `);

    expect(parsed).toEqual({
      DOUBLE: "hello world",
      SINGLE: "quoted=value",
      UNQUOTED: "plain_value",
      EXPORTED: "from_export",
      MISMATCH: "\"not_closed'",
    });
  });
});

describe("KB and agent-config contract", () => {
  it("matches every suggest_doc_link enum ID with KB_DOC_INDEX and existing agent/kb files", () => {
    const repoRoot = process.cwd();
    const config = JSON.parse(
      readFileSync(resolve(repoRoot, "agent/agent-config.json"), "utf8"),
    ) as {
      conversation_config: {
        agent: {
          prompt: {
            tools: Array<{
              name: string;
              parameters?: {
                properties?: {
                  id?: { enum?: string[] };
                };
              };
            }>;
          };
        };
      };
    };

    const suggestTool = config.conversation_config.agent.prompt.tools.find(
      (tool) => tool.name === "suggest_doc_link",
    );
    expect(suggestTool).toBeDefined();

    const enumIds = suggestTool?.parameters?.properties?.id?.enum ?? [];
    const indexIds = KB_DOC_INDEX.map((doc) => doc.id);

    expect(KB_DOC_INDEX).toHaveLength(6);
    expect([...enumIds].sort()).toEqual([...indexIds].sort());

    for (const doc of KB_DOC_INDEX) {
      const kbFilePath = resolve(repoRoot, "agent/kb", doc.file);
      expect(existsSync(kbFilePath), `Missing KB file: ${kbFilePath}`).toBe(true);

      expect(doc.url).toMatch(/^https:\/\/elevenlabs\.io\/docs\/.+/);
      expect(doc.url.endsWith("/"), `Trailing slash in ${doc.id}: ${doc.url}`).toBe(
        false,
      );
      expect(doc.url).not.toContain("/app/sign-in");

      const markdown = readFileSync(kbFilePath, "utf8");
      const headerMatch = /^Official Docs:\s*(\S+)\s*$/m.exec(
        markdown.split(/\r?\n/).slice(0, 10).join("\n"),
      );
      expect(
        headerMatch?.[1],
        `${doc.file} must declare Official Docs: ${doc.url} verbatim`,
      ).toBe(doc.url);
    }
  });

  it.skipIf(process.env.VERIFY_DOC_LINKS !== "1")(
    "verifies every KB_DOC_INDEX URL returns direct 200 HTML and 200 .md (VERIFY_DOC_LINKS=1)",
    async () => {
      for (const doc of KB_DOC_INDEX) {
        const [htmlRes, mdRes] = await Promise.all([
          fetch(doc.url, {
            redirect: "manual",
            headers: {
              "User-Agent": "elevenlabs-support-agent-doc-link-test/0.1",
              Accept: "text/html",
            },
            signal: AbortSignal.timeout(15_000),
          }),
          fetch(`${doc.url}.md`, {
            redirect: "manual",
            headers: {
              "User-Agent": "elevenlabs-support-agent-doc-link-test/0.1",
              Accept: "text/markdown, text/plain, */*",
            },
            signal: AbortSignal.timeout(15_000),
          }),
        ]);

        const htmlTitle =
          htmlRes.status === 200 ? extractHtmlTitle(await htmlRes.text()) : null;
        const result = validateDocLinkCheck({
          url: doc.url,
          htmlStatus: htmlRes.status,
          locationHeader: htmlRes.headers.get("location"),
          htmlTitle,
          mdStatus: mdRes.status,
        });

        expect(
          result.ok,
          `${doc.id} (${doc.url}) failed: ${result.reasons.join("; ")}`,
        ).toBe(true);
      }
    },
    30_000,
  );
});
