import { describe, expect, it } from "vitest";
import {
  type RoutingInput,
  determineSeverityAndQueue,
  formatTicketAsMarkdown,
} from "./routing.js";
import {
  CreateTicketInputSchema,
  type RoutingQueue,
  type Severity,
  type TriageTicket,
  UpdateTicketInputSchema,
} from "./schema.js";

describe("determineSeverityAndQueue", () => {
  const cases: Array<{
    name: string;
    input: RoutingInput;
    severity: Severity;
    queue: RoutingQueue;
  }> = [
    {
      name: "P1: prod outage_or_5xx on enterprise",
      input: {
        productArea: "elevenagents",
        issueCategory: "outage_or_5xx",
        environment: "production",
        planTier: "enterprise",
        errorCode: "HTTP 503",
      },
      severity: "P1",
      queue: "escalations-oncall",
    },
    {
      name: "P1: prod 5xx detected via errorCode with widespread impact on free tier",
      input: {
        productArea: "tts",
        issueCategory: "unknown",
        environment: "production",
        planTier: "free",
        errorCode: "HTTP 502",
        impactSummary: "Affecting all users globally",
      },
      severity: "P1",
      queue: "escalations-oncall",
    },
    {
      name: "P1: prod complete outage on starter tier",
      input: {
        productArea: "stt",
        issueCategory: "outage_or_5xx",
        environment: "production",
        planTier: "starter",
        impactSummary: "Complete outage across transcription pipeline",
      },
      severity: "P1",
      queue: "escalations-oncall",
    },
    {
      name: "P1: enterprise prod connection_failure with widespread impact",
      input: {
        productArea: "elevenagents",
        issueCategory: "connection_failure",
        environment: "production",
        planTier: "enterprise",
        impactSummary: "All live calls failing to connect",
      },
      severity: "P1",
      queue: "escalations-oncall",
    },
    {
      name: "P1: business prod auth_or_rate_limit with widespread impact (all requests)",
      input: {
        productArea: "billing_auth",
        issueCategory: "auth_or_rate_limit",
        environment: "production",
        planTier: "business",
        errorCode: "HTTP 401",
        impactSummary: "All requests rejected",
      },
      severity: "P1",
      queue: "escalations-oncall",
    },
    {
      name: "P1: scale prod 429 detected by pattern with all agents impacted",
      input: {
        productArea: "elevenagents",
        issueCategory: "sdk_integration",
        environment: "production",
        planTier: "scale",
        errorCode: "HTTP 429",
        impactSummary: "All agents throttled",
      },
      severity: "P1",
      queue: "escalations-oncall",
    },
    {
      name: "P2: enterprise prod connection_failure without widespread impact",
      input: {
        productArea: "elevenagents",
        issueCategory: "connection_failure",
        environment: "production",
        planTier: "enterprise",
        impactSummary: "One regional agent fails intermittently",
      },
      severity: "P2",
      queue: "tse-realtime-api",
    },
    {
      name: "P2: prod auth/rate-limit failure on creator tier",
      input: {
        productArea: "tts",
        issueCategory: "auth_or_rate_limit",
        environment: "production",
        planTier: "creator",
        errorCode: "HTTP 429",
      },
      severity: "P2",
      queue: "tse-realtime-api",
    },
    {
      name: "P2: prod 5xx on creator tier without widespread impact",
      input: {
        productArea: "tts",
        issueCategory: "outage_or_5xx",
        environment: "production",
        planTier: "creator",
        errorCode: "HTTP 500",
      },
      severity: "P2",
      queue: "tse-realtime-api",
    },
    {
      name: "P2: prod auth error detected via 401 pattern",
      input: {
        productArea: "webhooks",
        issueCategory: "sdk_integration",
        environment: "production",
        planTier: "pro",
        errorCode: "401 unauthorized",
      },
      severity: "P2",
      queue: "tse-realtime-api",
    },
    {
      name: "P2: unknown env connection_failure on elevenagents",
      input: {
        productArea: "elevenagents",
        issueCategory: "connection_failure",
        environment: "unknown",
      },
      severity: "P2",
      queue: "tse-realtime-api",
    },
    {
      name: "P2: unknown env connection_failure on tts",
      input: {
        productArea: "tts",
        issueCategory: "connection_failure",
        environment: "unknown",
      },
      severity: "P2",
      queue: "tse-realtime-api",
    },
    {
      name: "P2: unknown env connection_failure on stt",
      input: {
        productArea: "stt",
        issueCategory: "connection_failure",
        environment: "unknown",
      },
      severity: "P2",
      queue: "tse-realtime-api",
    },
    {
      name: "P3: development connection_failure on elevenagents does not page P2",
      input: {
        productArea: "elevenagents",
        issueCategory: "connection_failure",
        environment: "development",
        planTier: "enterprise",
      },
      severity: "P3",
      queue: "tse-general",
    },
    {
      name: "P3: staging connection_failure on tts routes to tse-general",
      input: {
        productArea: "tts",
        issueCategory: "connection_failure",
        environment: "staging",
        planTier: "pro",
      },
      severity: "P3",
      queue: "tse-general",
    },
    {
      name: "P3: webhook HMAC issue in staging",
      input: {
        productArea: "webhooks",
        issueCategory: "webhook_failure",
        environment: "staging",
        planTier: "pro",
        errorCode: "HTTP 400",
      },
      severity: "P3",
      queue: "tse-general",
    },
    {
      name: "P3: sdk_integration issue",
      input: {
        productArea: "tts",
        issueCategory: "sdk_integration",
        environment: "development",
      },
      severity: "P3",
      queue: "tse-general",
    },
    {
      name: "P3: audio_or_latency issue",
      input: {
        productArea: "voice_cloning",
        issueCategory: "audio_or_latency",
        environment: "production",
      },
      severity: "P3",
      queue: "tse-general",
    },
    {
      name: "P3: non-prod auth_or_rate_limit",
      input: {
        productArea: "billing_auth",
        issueCategory: "auth_or_rate_limit",
        environment: "staging",
      },
      severity: "P3",
      queue: "tse-general",
    },
    {
      name: "P3: non-prod outage_or_5xx in staging",
      input: {
        productArea: "elevenagents",
        issueCategory: "outage_or_5xx",
        environment: "staging",
        planTier: "enterprise",
        errorCode: "HTTP 503",
        impactSummary: "Total outage in staging",
      },
      severity: "P3",
      queue: "tse-general",
    },
    {
      name: "P3: non-prod outage_or_5xx in development",
      input: {
        productArea: "tts",
        issueCategory: "outage_or_5xx",
        environment: "development",
        errorCode: "HTTP 500",
      },
      severity: "P3",
      queue: "tse-general",
    },
    {
      name: "P4: billing/quota inquiry",
      input: {
        productArea: "billing_auth",
        issueCategory: "billing_quota",
        environment: "unknown",
      },
      severity: "P4",
      queue: "support-l1",
    },
    {
      name: "P4: default general question",
      input: {},
      severity: "P4",
      queue: "support-l1",
    },
  ];

  it.each(cases)("$name -> $severity / $queue", ({ input, severity, queue }) => {
    const decision = determineSeverityAndQueue(input);
    expect(decision.severity).toBe(severity);
    expect(decision.assignedQueue).toBe(queue);
    expect(decision.routingReason.length).toBeGreaterThan(0);
  });
});

describe("formatTicketAsMarkdown", () => {
  it("formats ticket metadata, status, and optional sections cleanly", () => {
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
    expect(md).toContain("- **Status:** `open`");
    expect(md).toContain("`TSE-12345678`");
    expect(md).toContain("`tse-general`");
    expect(md).toContain("`conv_abc`");
    expect(md).not.toContain("### Resolution Notes");
  });

  it("includes resolution notes, redaction notice, and post-call failureReason when present", () => {
    const ticket: TriageTicket = {
      id: "TSE-99999999",
      createdAt: "2026-12-29T00:00:00.000Z",
      updatedAt: "2026-12-29T00:05:00.000Z",
      status: "resolved",
      resolutionNotes: "Moved express.raw() ahead of express.json() and replayed webhook.",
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
    expect(md).toContain("- **Status:** `resolved`");
    expect(md).toContain("### Resolution Notes");
    expect(md).toContain(
      "Moved express.raw() ahead of express.json() and replayed webhook.",
    );
    expect(md).toContain("Secrets Redacted:** Yes");
    expect(md).toContain("call_initiation_failure");
    expect(md).toContain("sip_trunk_unavailable");
  });
});

describe("UpdateTicketInputSchema", () => {
  it("requires at least one of status or resolutionNotes", () => {
    expect(UpdateTicketInputSchema.safeParse({}).success).toBe(false);
    expect(
      UpdateTicketInputSchema.safeParse({ status: "in_progress" }).success,
    ).toBe(true);
    expect(
      UpdateTicketInputSchema.parse({ resolutionNotes: "  Fixed via config  " }),
    ).toEqual({ resolutionNotes: "Fixed via config" });
    expect(
      UpdateTicketInputSchema.safeParse({ status: "closed" }).success,
    ).toBe(false);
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
