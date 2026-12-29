import { describe, expect, it } from "vitest";
import { determineSeverityAndQueue, formatTicketAsMarkdown } from "./routing.js";
import { CreateTicketInputSchema, type TriageTicket } from "./schema.js";

describe("determineSeverityAndQueue", () => {
  it("routes widespread production 5xx outage on enterprise to P1 oncall", () => {
    const decision = determineSeverityAndQueue({
      productArea: "elevenagents",
      issueCategory: "outage_or_5xx",
      environment: "production",
      planTier: "enterprise",
      errorCode: "HTTP 503",
      impactSummary: "All traffic impacted",
    });

    expect(decision.severity).toBe("P1");
    expect(decision.assignedQueue).toBe("escalations-oncall");
  });

  it("routes production auth/rate-limit failure to P2 realtime API queue", () => {
    const decision = determineSeverityAndQueue({
      productArea: "tts",
      issueCategory: "auth_or_rate_limit",
      environment: "production",
      planTier: "creator",
      errorCode: "HTTP 429",
    });

    expect(decision.severity).toBe("P2");
    expect(decision.assignedQueue).toBe("tse-realtime-api");
  });

  it("routes webhook HMAC issue in staging to P3 general TSE queue", () => {
    const decision = determineSeverityAndQueue({
      productArea: "webhooks",
      issueCategory: "webhook_failure",
      environment: "staging",
      planTier: "pro",
      errorCode: "HTTP 400",
    });

    expect(decision.severity).toBe("P3");
    expect(decision.assignedQueue).toBe("tse-general");
  });

  it("routes billing/quota inquiry to P4 L1 support", () => {
    const decision = determineSeverityAndQueue({
      productArea: "billing_auth",
      issueCategory: "billing_quota",
      environment: "unknown",
    });

    expect(decision.severity).toBe("P4");
    expect(decision.assignedQueue).toBe("support-l1");
  });
});

describe("formatTicketAsMarkdown", () => {
  it("formats ticket metadata and optional sections cleanly", () => {
    const ticket: TriageTicket = {
      id: "TSE-12345678",
      createdAt: "2026-12-29T00:00:00.000Z",
      status: "open",
      severity: "P3",
      assignedQueue: "tse-general",
      routingReason: "Webhook failure in staging.",
      title: "Webhook returns 400 signature mismatch",
      summary: "Express app mounts express.json() before webhook raw parser.",
      productArea: "webhooks",
      issueCategory: "webhook_failure",
      environment: "staging",
      planTier: "pro",
      errorCode: "HTTP 400",
      transportMode: "webhook",
      conversationId: "conv_abc",
    };

    const md = formatTicketAsMarkdown(ticket);
    expect(md).toContain("## [P3] Webhook returns 400 signature mismatch");
    expect(md).toContain("`TSE-12345678`");
    expect(md).toContain("`tse-general`");
    expect(md).toContain("`conv_abc`");
  });

  it("includes redaction notice and post-call failureReason when present", () => {
    const ticket: TriageTicket = {
      id: "TSE-99999999",
      createdAt: "2026-12-29T00:00:00.000Z",
      status: "open",
      severity: "P2",
      assignedQueue: "tse-realtime-api",
      routingReason: "Connection failure.",
      title: "Call failed to initiate",
      summary: "WebRTC call failed during initiation with secret redacted.",
      productArea: "elevenagents",
      issueCategory: "connection_failure",
      environment: "production",
      planTier: "pro",
      transportMode: "webrtc",
      secretsRedacted: true,
      postCallAnalysis: {
        conversationId: "conv_fail_1",
        receivedAt: "2026-12-29T00:01:00.000Z",
        eventType: "call_initiation_failure",
        callSuccessful: "failure",
        failureReason: "sip_trunk_unavailable",
        dataCollection: {},
        evaluations: [],
      },
    };

    const md = formatTicketAsMarkdown(ticket);
    expect(md).toContain("Secrets Redacted:** Yes");
    expect(md).toContain("call_initiation_failure");
    expect(md).toContain("sip_trunk_unavailable");
  });
});

describe("CreateTicketInputSchema customerEmail trimming", () => {
  it("trims whitespace around valid email and accepts empty or whitespace-only string", () => {
    const base = {
      title: "Valid issue title",
      summary: "A sufficiently detailed issue summary.",
    };

    const trimmed = CreateTicketInputSchema.parse({
      ...base,
      customerEmail: "  dev@example.com  ",
    });
    expect(trimmed.customerEmail).toBe("dev@example.com");

    expect(
      CreateTicketInputSchema.parse({ ...base, customerEmail: "   " })
        .customerEmail,
    ).toBe("");
    expect(
      CreateTicketInputSchema.parse({ ...base, customerEmail: "" })
        .customerEmail,
    ).toBe("");
    expect(
      CreateTicketInputSchema.parse(base).customerEmail,
    ).toBeUndefined();
    expect(
      CreateTicketInputSchema.safeParse({ ...base, customerEmail: "not-email" })
        .success,
    ).toBe(false);
  });
});
