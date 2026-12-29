import { describe, expect, it } from "vitest";
import { computeTicketInsights, formatProductGapDigest } from "./insights.js";
import type { TriageTicket } from "./schema.js";

function makeTicket(overrides: Partial<TriageTicket> = {}): TriageTicket {
  return {
    id: "TSE-00000001",
    createdAt: "2026-12-29T00:00:00.000Z",
    status: "open",
    severity: "P3",
    assignedQueue: "tse-general",
    routingReason: "Default test ticket",
    title: "Test ticket",
    summary: "A synthetic test ticket for insights analytics.",
    productArea: "webhooks",
    issueCategory: "webhook_failure",
    environment: "staging",
    planTier: "pro",
    transportMode: "webhook",
    ...overrides,
  };
}

describe("computeTicketInsights", () => {
  it("handles an empty ticket array cleanly", () => {
    const insights = computeTicketInsights([]);

    expect(insights).toEqual({
      totalTickets: 0,
      openCount: 0,
      inProgressCount: 0,
      resolvedCount: 0,
      secretsRedactedCount: 0,
      postCallEnrichedCount: 0,
      bySeverity: { P1: 0, P2: 0, P3: 0, P4: 0 },
      byProductArea: {},
      byIssueCategory: {},
      byEnvironment: {},
      byTransportMode: {},
      topErrorCodes: [],
      productGaps: [],
    });

    const digest = formatProductGapDigest(insights);
    expect(digest).toContain("# Engineering & Product Gap Digest");
    expect(digest).toContain("Total Tickets:** 0");
    expect(digest).toContain("None reported.");
    expect(digest).toContain("No recurring clusters or P1 incidents detected.");
  });

  it("does not flag a single P4 ticket as a product gap", () => {
    const insights = computeTicketInsights([
      makeTicket({
        id: "TSE-P4000001",
        severity: "P4",
        productArea: "billing_auth",
        issueCategory: "billing_quota",
        status: "resolved",
      }),
    ]);

    expect(insights.totalTickets).toBe(1);
    expect(insights.resolvedCount).toBe(1);
    expect(insights.openCount).toBe(0);
    expect(insights.bySeverity.P4).toBe(1);
    expect(insights.productGaps).toEqual([]);
  });

  it("flags a single P1 ticket as a product gap", () => {
    const insights = computeTicketInsights([
      makeTicket({
        id: "TSE-P1000001",
        severity: "P1",
        productArea: "elevenagents",
        issueCategory: "outage_or_5xx",
        environment: "production",
        errorCode: "http 503",
        secretsRedacted: true,
        postCallAnalysis: {
          conversationId: "conv_1",
          receivedAt: "2026-12-29T01:00:00.000Z",
          eventType: "post_call_transcription",
          callSuccessful: "success",
          dataCollection: {},
          evaluations: [],
        },
      }),
    ]);

    expect(insights.secretsRedactedCount).toBe(1);
    expect(insights.postCallEnrichedCount).toBe(1);
    expect(insights.productGaps).toHaveLength(1);
    expect(insights.productGaps[0]).toMatchObject({
      key: "elevenagents:outage_or_5xx",
      productArea: "elevenagents",
      issueCategory: "outage_or_5xx",
      count: 1,
      highestSeverity: "P1",
      ticketIds: ["TSE-P1000001"],
      errorCodes: ["HTTP 503"],
      environments: ["production"],
    });
    expect(insights.productGaps[0]?.reason).toMatch(/Single P1 incident/i);
    expect(insights.productGaps[0]?.recommendedAction).toMatch(/5xx/i);
  });

  it("clusters >= 2 matching tickets, normalizes error codes, limits top 5, and sorts gaps by severity then count", () => {
    const tickets: TriageTicket[] = [
      // P3 cluster with 3 tickets (webhooks:webhook_failure)
      makeTicket({
        id: "TSE-W1",
        severity: "P3",
        productArea: "webhooks",
        issueCategory: "webhook_failure",
        environment: "staging",
        errorCode: "  http  400 ",
        status: "open",
      }),
      makeTicket({
        id: "TSE-W2",
        severity: "P3",
        productArea: "webhooks",
        issueCategory: "webhook_failure",
        environment: "production",
        errorCode: "HTTP 400",
        status: "in_progress",
      }),
      makeTicket({
        id: "TSE-W3",
        severity: "P3",
        productArea: "webhooks",
        issueCategory: "webhook_failure",
        environment: "staging",
        errorCode: "http 400",
        status: "resolved",
      }),
      // P2 cluster with 2 tickets (elevenagents:connection_failure)
      makeTicket({
        id: "TSE-C1",
        severity: "P2",
        productArea: "elevenagents",
        issueCategory: "connection_failure",
        environment: "production",
        errorCode: "ice_failed",
      }),
      makeTicket({
        id: "TSE-C2",
        severity: "P2",
        productArea: "elevenagents",
        issueCategory: "connection_failure",
        environment: "production",
        errorCode: "ICE_FAILED",
      }),
      // P1 single ticket (tts:outage_or_5xx) -> should sort BEFORE P2 and P3
      makeTicket({
        id: "TSE-T1",
        severity: "P1",
        productArea: "tts",
        issueCategory: "outage_or_5xx",
        environment: "production",
        errorCode: "http 503",
      }),
      // Extra distinct error codes to verify top-5 truncation
      makeTicket({ id: "TSE-E1", severity: "P4", productArea: "stt", issueCategory: "sdk_integration", errorCode: "err_1" }),
      makeTicket({ id: "TSE-E2", severity: "P4", productArea: "dubbing", issueCategory: "sdk_integration", errorCode: "err_2" }),
      makeTicket({ id: "TSE-E3", severity: "P4", productArea: "voice_cloning", issueCategory: "sdk_integration", errorCode: "err_3" }),
      makeTicket({ id: "TSE-E4", severity: "P4", productArea: "other", issueCategory: "unknown", errorCode: "err_4" }),
    ];

    const insights = computeTicketInsights(tickets);

    expect(insights.totalTickets).toBe(10);
    expect(insights.openCount).toBe(8);
    expect(insights.inProgressCount).toBe(1);
    expect(insights.resolvedCount).toBe(1);

    expect(insights.topErrorCodes).toHaveLength(5);
    expect(insights.topErrorCodes[0]).toEqual({ code: "HTTP 400", count: 3 });
    expect(insights.topErrorCodes[1]).toEqual({ code: "ICE_FAILED", count: 2 });

    expect(insights.productGaps.map((g) => g.key)).toEqual([
      "tts:outage_or_5xx",
      "elevenagents:connection_failure",
      "webhooks:webhook_failure",
    ]);
    expect(insights.productGaps[2]?.environments).toEqual([
      "production",
      "staging",
    ]);
    expect(insights.productGaps[2]?.errorCodes).toEqual(["HTTP 400"]);

    const digest = formatProductGapDigest(insights);
    expect(digest).toContain("## Executive Summary");
    expect(digest).toContain("## Top Recurring Error Codes");
    expect(digest).toContain("`HTTP 400`: 3");
    expect(digest).toContain("## Prioritized Product Gap Candidates");
    expect(digest).toContain("### [P1] tts / outage_or_5xx (1 ticket)");
    expect(digest).toContain("### [P3] webhooks / webhook_failure (3 tickets)");
    expect(digest).toContain("`TSE-W1`, `TSE-W2`, `TSE-W3`");
    expect(digest).toContain("raw-body parsing order");
  });
});
