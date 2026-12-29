import { describe, expect, it } from "vitest";
import { extractHtmlTitle, validateDocLinkCheck } from "./doc-links.js";

describe("extractHtmlTitle", () => {
  it("extracts and normalizes HTML title tags", () => {
    expect(
      extractHtmlTitle(
        "<html><head><title>  Authentication | ElevenLabs\n  Documentation  </title></head></html>",
      ),
    ).toBe("Authentication | ElevenLabs Documentation");
    expect(extractHtmlTitle("<html><head></head></html>")).toBeNull();
  });
});

describe("validateDocLinkCheck", () => {
  const canonicalUrl =
    "https://elevenlabs.io/docs/api-reference/authentication";

  it("passes for direct 200 HTML with ElevenLabs Documentation title and 200 .md", () => {
    const result = validateDocLinkCheck({
      url: canonicalUrl,
      htmlStatus: 200,
      locationHeader: null,
      htmlTitle: "Authentication | ElevenLabs Documentation",
      mdStatus: 200,
    });

    expect(result).toEqual({
      url: canonicalUrl,
      ok: true,
      reasons: [],
    });
  });

  it("fails on 302 redirect to /app/sign-in with a clear reason", () => {
    const result = validateDocLinkCheck({
      url: "https://elevenlabs.io/docs/eleven-agents/guides/authenticate-users",
      htmlStatus: 302,
      locationHeader: "https://elevenlabs.io/app/sign-in?redirect=%2Fdocs",
      htmlTitle: null,
      mdStatus: 200,
    });

    expect(result.ok).toBe(false);
    expect(result.reasons.join(" ")).toContain("302");
    expect(result.reasons.join(" ")).toContain("/app/sign-in");
  });

  it("fails on 308 permanent redirect", () => {
    const result = validateDocLinkCheck({
      url: "https://elevenlabs.io/docs/eleven-api/best-practices/latency-optimization",
      htmlStatus: 308,
      locationHeader:
        "/docs/eleven-api/guides/how-to/best-practices/latency-optimization",
      htmlTitle: null,
      mdStatus: 200,
    });

    expect(result.ok).toBe(false);
    expect(result.reasons.join(" ")).toContain("308");
  });

  it("fails on soft-404 200 HTML with Sign in or 404 titles", () => {
    const signInResult = validateDocLinkCheck({
      url: canonicalUrl,
      htmlStatus: 200,
      htmlTitle: "Sign in | ElevenLabs",
      mdStatus: 200,
    });
    expect(signInResult.ok).toBe(false);
    expect(signInResult.reasons.length).toBeGreaterThanOrEqual(1);
    expect(signInResult.reasons.join(" ")).toMatch(/sign in/i);

    const notFoundResult = validateDocLinkCheck({
      url: canonicalUrl,
      htmlStatus: 200,
      htmlTitle: "404 - Page Not Found",
      mdStatus: 200,
    });
    expect(notFoundResult.ok).toBe(false);
    expect(notFoundResult.reasons.join(" ")).toMatch(/404|not found/i);
  });

  it("fails when HTML title is missing", () => {
    const result = validateDocLinkCheck({
      url: canonicalUrl,
      htmlStatus: 200,
      htmlTitle: "",
      mdStatus: 200,
    });

    expect(result.ok).toBe(false);
    expect(result.reasons).toContain("Missing HTML <title>");
  });

  it("fails when HTML is 200 but .md returns 404", () => {
    const result = validateDocLinkCheck({
      url: canonicalUrl,
      htmlStatus: 200,
      htmlTitle: "Authentication | ElevenLabs Documentation",
      mdStatus: 404,
    });

    expect(result.ok).toBe(false);
    expect(result.reasons).toContain("Expected Markdown (.md) 200, got 404");
  });
});
