import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { TriageTicket } from "@triage/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TicketQueueDrawer } from "./TicketQueueDrawer.js";

const SAMPLE_TICKETS: TriageTicket[] = [
  {
    id: "TSE-P1A",
    createdAt: "2026-12-29T01:00:00.000Z",
    status: "open",
    severity: "P1",
    assignedQueue: "escalations-oncall",
    routingReason: "Production outage",
    title: "Prod ElevenAgents 503 outage",
    summary: "All live calls failing with 503.",
    productArea: "elevenagents",
    issueCategory: "outage_or_5xx",
    environment: "production",
    planTier: "enterprise",
    errorCode: "HTTP 503",
    transportMode: "webrtc",
    conversationId: "conv_p1_a",
    secretsRedacted: true,
    postCallAnalysis: {
      conversationId: "conv_p1_a",
      receivedAt: "2026-12-29T01:05:00.000Z",
      eventType: "post_call_transcription",
      callSuccessful: "success",
      transcriptSummary: "Verified regional outage pattern.",
      dataCollection: {},
      evaluations: [
        { criteriaId: "no_secret_leakage", result: "success" },
      ],
    },
  },
  {
    id: "TSE-W1",
    createdAt: "2026-12-29T00:50:00.000Z",
    status: "open",
    severity: "P3",
    assignedQueue: "tse-general",
    routingReason: "Webhook failure",
    title: "Staging webhook HMAC mismatch",
    summary: "express.json mounted before raw parser.",
    productArea: "webhooks",
    issueCategory: "webhook_failure",
    environment: "staging",
    planTier: "pro",
    errorCode: "HTTP 400",
    transportMode: "webhook",
  },
  {
    id: "TSE-W2",
    createdAt: "2026-12-29T00:40:00.000Z",
    status: "resolved",
    severity: "P3",
    assignedQueue: "tse-general",
    routingReason: "Webhook failure",
    title: "Second webhook HMAC retry issue",
    summary: "Customer retried after changing secret.",
    productArea: "webhooks",
    issueCategory: "webhook_failure",
    environment: "staging",
    planTier: "pro",
    errorCode: "http 400",
    transportMode: "webhook",
  },
];

describe("TicketQueueDrawer", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("filters tickets by severity and status", () => {
    render(
      <TicketQueueDrawer
        open
        onClose={vi.fn()}
        tickets={SAMPLE_TICKETS}
        onTicketUpdated={vi.fn()}
        onTicketDeleted={vi.fn()}
        onOpenWebhookForTicket={vi.fn()}
      />,
    );

    expect(screen.getByTestId("ticket-card-TSE-P1A")).toBeInTheDocument();
    expect(screen.getByTestId("ticket-card-TSE-W1")).toBeInTheDocument();
    expect(screen.getByTestId("ticket-card-TSE-W2")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Filter by severity"), {
      target: { value: "P1" },
    });
    expect(screen.getByTestId("ticket-card-TSE-P1A")).toBeInTheDocument();
    expect(screen.queryByTestId("ticket-card-TSE-W1")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Filter by severity"), {
      target: { value: "ALL" },
    });
    fireEvent.change(screen.getByLabelText("Filter by status"), {
      target: { value: "resolved" },
    });
    expect(screen.getByTestId("ticket-card-TSE-W2")).toBeInTheDocument();
    expect(screen.queryByTestId("ticket-card-TSE-P1A")).not.toBeInTheDocument();
  });

  it("updates ticket status and saves resolution notes via PATCH", async () => {
    const updatedStatusTicket: TriageTicket = {
      ...SAMPLE_TICKETS[0]!,
      status: "in_progress",
    };
    const updatedNotesTicket: TriageTicket = {
      ...updatedStatusTicket,
      resolutionNotes: "Rolled back edge config.",
    };

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ticket: updatedStatusTicket }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ticket: updatedNotesTicket }),
      } as Response);

    const onTicketUpdated = vi.fn();
    render(
      <TicketQueueDrawer
        open
        onClose={vi.fn()}
        tickets={[SAMPLE_TICKETS[0]!]}
        onTicketUpdated={onTicketUpdated}
        onTicketDeleted={vi.fn()}
        onOpenWebhookForTicket={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText("Status for TSE-P1A"), {
      target: { value: "in_progress" },
    });

    await waitFor(() =>
      expect(onTicketUpdated).toHaveBeenCalledWith(updatedStatusTicket),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/tickets/TSE-P1A",
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ status: "in_progress" }),
      }),
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Add / Edit Resolution Notes" }),
    );
    fireEvent.change(screen.getByLabelText("Resolution notes for TSE-P1A"), {
      target: { value: "Rolled back edge config." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Notes" }));

    await waitFor(() =>
      expect(onTicketUpdated).toHaveBeenCalledWith(updatedNotesTicket),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/tickets/TSE-P1A",
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ resolutionNotes: "Rolled back edge config." }),
      }),
    );
  });

  it("renders TSE Insights & Product Gaps tab and copies the Engineering Gap Digest", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(
      <TicketQueueDrawer
        open
        onClose={vi.fn()}
        tickets={SAMPLE_TICKETS}
        onTicketUpdated={vi.fn()}
        onTicketDeleted={vi.fn()}
        onOpenWebhookForTicket={vi.fn()}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: /TSE Insights & Product Gaps/i }),
    );

    expect(
      screen.getByTestId("product-gap-elevenagents:outage_or_5xx"),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("product-gap-webhooks:webhook_failure"),
    ).toHaveTextContent("HTTP 400");
    expect(screen.getAllByText("HTTP 400").length).toBeGreaterThanOrEqual(1);

    fireEvent.click(
      screen.getByRole("button", { name: "Copy Engineering Gap Digest" }),
    );

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const md = writeText.mock.calls[0]?.[0] as string;
    expect(md).toContain("# Engineering & Product Gap Digest");
    expect(md).toContain("elevenagents / outage_or_5xx");
    expect(md).toContain("webhooks / webhook_failure");
    expect(md).toContain("`HTTP 400`: 2");
  });
});
