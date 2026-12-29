import { describe, expect, it } from "vitest";
import { sanitizeTriageToolParams } from "./triage-tools.js";

describe("sanitizeTriageToolParams", () => {
  it("normalizes case-insensitive enums and trims string fields", () => {
    const result = sanitizeTriageToolParams({
      productArea: "ElevenAgents",
      issueCategory: "Connection Failure",
      environment: " Production ",
      planTier: "ENTERPRISE",
      transportMode: "WebRTC",
      suggestedSeverity: "p1",
      title: "  Live voice sessions failing  ",
      summary: "  All calls drop with WS 1008.  ",
      errorCode: " WS 1008 ",
      sdkOrClient: " @elevenlabs/react v1.26.8 ",
      impactSummary: " All live calls impacted ",
      reproSteps: " 1. Open voice call ",
      customerEmail: "  ops@acme.example  ",
      conversationId: " conv_123 ",
    });

    expect(result.ignoredFields).toEqual([]);
    expect(result.patch).toEqual({
      productArea: "elevenagents",
      issueCategory: "connection_failure",
      environment: "production",
      planTier: "enterprise",
      transportMode: "webrtc",
      suggestedSeverity: "P1",
      title: "Live voice sessions failing",
      summary: "All calls drop with WS 1008.",
      errorCode: "WS 1008",
      sdkOrClient: "@elevenlabs/react v1.26.8",
      impactSummary: "All live calls impacted",
      reproSteps: "1. Open voice call",
      customerEmail: "ops@acme.example",
      conversationId: "conv_123",
    });
  });

  it("ignores invalid customerEmail and bad enum values without dropping valid fields", () => {
    const result = sanitizeTriageToolParams({
      productArea: "ElevenAgents",
      environment: "mars-base",
      customerEmail: "not provided",
      title: "Valid issue title",
      errorCode: "HTTP 503",
      unknownExtraField: "hello",
      planTier: 42,
      reproSteps: "   ",
    });

    expect(result.patch).toEqual({
      productArea: "elevenagents",
      title: "Valid issue title",
      errorCode: "HTTP 503",
    });
    expect(result.acceptedFields).toEqual(["productArea", "title", "errorCode"]);
    expect(result.ignoredFields).toEqual([
      "environment",
      "customerEmail",
      "unknownExtraField",
      "planTier",
      "reproSteps",
    ]);
  });

  it("ignores empty customerEmail so an existing valid email is not wiped", () => {
    const result = sanitizeTriageToolParams({
      customerEmail: "   ",
    });
    expect(result.patch).toEqual({});
    expect(result.acceptedFields).toEqual([]);
    expect(result.ignoredFields).toEqual(["customerEmail"]);
  });
});
