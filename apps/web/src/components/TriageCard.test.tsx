import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { TriageTicket, TriageTicketDraft } from "@triage/shared";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { TriageCard } from "./TriageCard.js";

function StatefulTriageCard({
  initialDraft,
  lastCreated = null,
}: {
  initialDraft: TriageTicketDraft;
  lastCreated?: TriageTicket | null;
}) {
  const [draft, setDraft] = useState<TriageTicketDraft>(initialDraft);
  return (
    <TriageCard
      draft={draft}
      onChange={(patch) => setDraft((prev) => ({ ...prev, ...patch }))}
      onReset={() => setDraft({})}
      onSubmit={async () => null}
      isSubmitting={false}
      submitError={null}
      lastCreated={lastCreated}
    />
  );
}

describe("TriageCard", () => {
  it("renders sdkOrClient, impactSummary, reproSteps, and read-only conversationId pill", () => {
    render(
      <StatefulTriageCard
        initialDraft={{
          title: "WebRTC call setup drops",
          summary: "Sessions disconnect after signed URL handshake.",
          sdkOrClient: "@elevenlabs/react v1.26.8",
          impactSummary: "Single staging workspace",
          reproSteps: "1. Mint signed URL\n2. Connect WebRTC",
          conversationId: "conv_pill_42",
        }}
      />,
    );

    expect(screen.getByLabelText("SDK / Client")).toHaveValue(
      "@elevenlabs/react v1.26.8",
    );
    expect(screen.getByLabelText("Impact Summary")).toHaveValue(
      "Single staging workspace",
    );
    expect(screen.getByLabelText("Reproduction Steps")).toHaveValue(
      "1. Mint signed URL\n2. Connect WebRTC",
    );
    expect(screen.getByText("conv_pill_42")).toBeInTheDocument();
  });

  it("escalates severity live from P2 to P1 when typing widespread impact on enterprise prod connection_failure", () => {
    render(
      <StatefulTriageCard
        initialDraft={{
          title: "Live voice connection failures",
          summary: "Enterprise production voice calls are failing to connect.",
          productArea: "elevenagents",
          issueCategory: "connection_failure",
          environment: "production",
          planTier: "enterprise",
          suggestedSeverity: "P2",
        }}
      />,
    );

    expect(screen.getByText("P2")).toBeInTheDocument();
    expect(screen.getByText(/tse-realtime-api/)).toBeInTheDocument();
    expect(
      screen.queryByText(/Server rules enforce/i),
    ).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Impact Summary"), {
      target: { value: "All live calls impacted" },
    });

    expect(screen.getByText("P1", { selector: "span" })).toBeInTheDocument();
    expect(screen.getByText(/escalations-oncall/)).toBeInTheDocument();
    expect(screen.getByText(/Agent suggested/i)).toHaveTextContent(
      "Agent suggested P2 · Server rules enforce P1",
    );
  });

  it("shows secret warning in draft and secretsRedacted confirmation badge on saved ticket", () => {
    const saved: TriageTicket = {
      id: "TSE-REDACT01",
      createdAt: "2026-12-29T00:00:00.000Z",
      status: "open",
      severity: "P3",
      assignedQueue: "tse-general",
      routingReason: "Non-production auth failure.",
      title: "401 auth failure",
      summary: "Key [REDACTED_API_KEY] rejected.",
      productArea: "billing_auth",
      issueCategory: "auth_or_rate_limit",
      environment: "staging",
      planTier: "pro",
      transportMode: "rest",
      secretsRedacted: true,
    };

    render(
      <StatefulTriageCard
        initialDraft={{
          title: "401 auth failure",
          summary: "Using sk_live_1234567890abcdef failed.",
        }}
        lastCreated={saved}
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      /automatically redacted on submit/i,
    );
    expect(
      screen.getByText("Secrets automatically redacted"),
    ).toBeInTheDocument();
  });

  it("copies ticket payload as Markdown and JSON", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(
      <StatefulTriageCard
        initialDraft={{
          title: "Webhook HMAC mismatch",
          summary: "Raw body parser is mounted after express.json().",
          productArea: "webhooks",
          issueCategory: "webhook_failure",
          environment: "staging",
          planTier: "pro",
          transportMode: "webhook",
        }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "MD" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const mdArg = writeText.mock.calls[0]?.[0] as string;
    expect(mdArg).toContain("## [P3] Webhook HMAC mismatch");
    expect(mdArg).toContain("- **Status:** `open`");

    fireEvent.click(screen.getByRole("button", { name: "JSON" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
    const jsonArg = JSON.parse(writeText.mock.calls[1]?.[0] as string) as {
      severity: string;
      assignedQueue: string;
      title: string;
    };
    expect(jsonArg.severity).toBe("P3");
    expect(jsonArg.assignedQueue).toBe("tse-general");
    expect(jsonArg.title).toBe("Webhook HMAC mismatch");
  });

  it("redacts secrets when copying an unsubmitted draft as Markdown or JSON", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    const rawApiKey = "sk_live_clipboard_secret_123456";
    const rawWebhookSecret = "whsec_clipboard_secret_987";

    render(
      <StatefulTriageCard
        initialDraft={{
          title: "Auth failure copying draft",
          summary: `Tried ${rawApiKey} with webhook ${rawWebhookSecret}.`,
          errorCode: `xi-api-key: ${rawApiKey}`,
          productArea: "billing_auth",
          issueCategory: "auth_or_rate_limit",
          environment: "staging",
        }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "MD" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const mdArg = writeText.mock.calls[0]?.[0] as string;
    expect(mdArg).toContain("[REDACTED_API_KEY]");
    expect(mdArg).toContain("[REDACTED_WEBHOOK_SECRET]");
    expect(mdArg).toContain("Secrets Redacted:** Yes");
    expect(mdArg).not.toContain(rawApiKey);
    expect(mdArg).not.toContain(rawWebhookSecret);

    fireEvent.click(screen.getByRole("button", { name: "JSON" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
    const jsonRaw = writeText.mock.calls[1]?.[0] as string;
    expect(jsonRaw).not.toContain(rawApiKey);
    expect(jsonRaw).not.toContain(rawWebhookSecret);
    const jsonArg = JSON.parse(jsonRaw) as {
      summary: string;
      errorCode?: string;
      secretsRedacted?: boolean;
    };
    expect(jsonArg.summary).toContain("[REDACTED_API_KEY]");
    expect(jsonArg.summary).toContain("[REDACTED_WEBHOOK_SECRET]");
    expect(jsonArg.errorCode).toContain("[REDACTED_API_KEY]");
    expect(jsonArg.secretsRedacted).toBe(true);
  });
});
