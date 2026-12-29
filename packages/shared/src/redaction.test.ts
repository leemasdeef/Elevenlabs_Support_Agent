import { describe, expect, it } from "vitest";
import { redactSecrets, redactTicketInput } from "./redaction.js";

describe("redactSecrets", () => {
  it("redacts ElevenLabs API keys (plain and prefixed)", () => {
    const plain = redactSecrets("Key was sk_1234567890abcdef12345678 in prod");
    expect(plain.value).toBe("Key was [REDACTED_API_KEY] in prod");
    expect(plain.redactionCount).toBe(1);
    expect(plain.matchedPatterns).toEqual(["elevenlabs_api_key"]);

    const prefixed = redactSecrets("Using sk_live_1234567890abcdefghij now");
    expect(prefixed.value).toBe("Using [REDACTED_API_KEY] now");
    expect(prefixed.redactionCount).toBe(1);
    expect(prefixed.matchedPatterns).toEqual(["elevenlabs_api_key"]);
  });

  it("redacts webhook signing secrets", () => {
    const result = redactSecrets(
      "Configured secret whsec_abc123_XYZ-789 in dashboard",
    );
    expect(result.value).toBe(
      "Configured secret [REDACTED_WEBHOOK_SECRET] in dashboard",
    );
    expect(result.redactionCount).toBe(1);
    expect(result.matchedPatterns).toEqual(["webhook_secret"]);
  });

  it("redacts xi-api-key header assignments with colon, equals, and quotes", () => {
    const colon = redactSecrets('curl -H "xi-api-key: my_raw_secret_val" https://example.com');
    expect(colon.value).toBe('curl -H "xi-api-key: [REDACTED_API_KEY]" https://example.com');
    expect(colon.redactionCount).toBe(1);
    expect(colon.matchedPatterns).toEqual(["xi_api_key_header"]);

    const eq = redactSecrets("xi-api-key=sk_live_1234567890abcdefghij, retry failed");
    expect(eq.value).toBe("xi-api-key: [REDACTED_API_KEY], retry failed");
    expect(eq.redactionCount).toBe(1);
    expect(eq.matchedPatterns).toEqual(["xi_api_key_header"]);

    const singleQuoted = redactSecrets("xi-api-key: 'abc123secretvalue'");
    expect(singleQuoted.value).toBe("xi-api-key: [REDACTED_API_KEY]");
    expect(singleQuoted.redactionCount).toBe(1);
  });

  it("redacts Bearer tokens without double-counting embedded sk_ keys", () => {
    const result = redactSecrets(
      "Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.abc_123",
    );
    expect(result.value).toBe("Authorization: Bearer [REDACTED_TOKEN]");
    expect(result.redactionCount).toBe(1);
    expect(result.matchedPatterns).toEqual(["bearer_token"]);

    const bearerSk = redactSecrets("Bearer sk_live_1234567890abcdefghij");
    expect(bearerSk.value).toBe("Bearer [REDACTED_TOKEN]");
    expect(bearerSk.redactionCount).toBe(1);
    expect(bearerSk.matchedPatterns).toEqual(["bearer_token"]);
  });

  it("redacts multiple distinct secrets in a single string", () => {
    const input =
      "Key sk_1234567890abcdef1234, webhook whsec_9876543210, header xi-api-key: secretvalue123, and Bearer tok_1234567890abcdef";
    const result = redactSecrets(input);

    expect(result.value).toBe(
      "Key [REDACTED_API_KEY], webhook [REDACTED_WEBHOOK_SECRET], header xi-api-key: [REDACTED_API_KEY], and Bearer [REDACTED_TOKEN]",
    );
    expect(result.redactionCount).toBe(4);
    expect(result.matchedPatterns).toEqual([
      "xi_api_key_header",
      "bearer_token",
      "elevenlabs_api_key",
      "webhook_secret",
    ]);
  });

  it("does not trigger false positives on normal text or error codes", () => {
    const normal =
      "HTTP 429 rate limit on eleven_flash_v2_5 with task_manager_service_handler and WebSocket close 1006";
    const result = redactSecrets(normal);
    expect(result.value).toBe(normal);
    expect(result.redactionCount).toBe(0);
    expect(result.matchedPatterns).toEqual([]);
  });

  it("is idempotent on already-redacted output", () => {
    const once = redactSecrets(
      "xi-api-key: sk_live_1234567890abcdefghij Bearer tok_1234567890abcdef whsec_12345678",
    );
    const twice = redactSecrets(once.value);
    expect(twice.value).toBe(once.value);
    expect(twice.redactionCount).toBe(0);
    expect(twice.matchedPatterns).toEqual([]);
  });
});

describe("redactTicketInput", () => {
  it("scans all supported ticket string fields without mutating the input", () => {
    const original = {
      title: "401 with sk_1234567890abcdef1234",
      summary: "Sent xi-api-key: secretvalue999",
      errorCode: "Bearer tok_1234567890abcdef",
      reproSteps: "Verify using whsec_abcdefgh1234",
      impactSummary: "Impacts sk_live_9876543210abcdefghij users",
      sdkOrClient: "curl -H xi-api-key=headersecret123",
      conversationId: "conv_keep_me",
      customerEmail: "user@example.com",
    };

    const result = redactTicketInput(original);
    expect(result.redactionCount).toBe(6);
    expect(result.matchedPatterns).toEqual([
      "elevenlabs_api_key",
      "xi_api_key_header",
      "bearer_token",
      "webhook_secret",
    ]);

    expect(result.data.title).toBe("401 with [REDACTED_API_KEY]");
    expect(result.data.summary).toBe("Sent xi-api-key: [REDACTED_API_KEY]");
    expect(result.data.errorCode).toBe("Bearer [REDACTED_TOKEN]");
    expect(result.data.reproSteps).toBe("Verify using [REDACTED_WEBHOOK_SECRET]");
    expect(result.data.impactSummary).toBe("Impacts [REDACTED_API_KEY] users");
    expect(result.data.sdkOrClient).toBe("curl -H xi-api-key: [REDACTED_API_KEY]");
    expect(result.data.conversationId).toBe("conv_keep_me");
    expect(result.data.customerEmail).toBe("user@example.com");

    // Original object remains unmutated
    expect(original.title).toContain("sk_1234567890abcdef1234");
  });
});
