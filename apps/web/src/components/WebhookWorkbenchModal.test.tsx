import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { TriageTicket } from "@triage/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebhookWorkbenchModal } from "./WebhookWorkbenchModal.js";

const SAMPLE_TICKET: TriageTicket = {
  id: "TSE-WH1",
  createdAt: "2026-12-29T00:00:00.000Z",
  status: "open",
  severity: "P2",
  assignedQueue: "tse-realtime-api",
  routingReason: "Test ticket",
  title: "Webhook target ticket",
  summary: "Target ticket for simulator tests.",
  productArea: "webhooks",
  issueCategory: "webhook_failure",
  environment: "staging",
  planTier: "pro",
  transportMode: "webhook",
  conversationId: "conv_wb_1",
};

describe("WebhookWorkbenchModal", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("sends a valid signed webhook (200 Verified) and triggers onWebhookSuccess", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          webhookSimulatorEnabled: true,
          secretMode: "local_simulator",
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          webhookStatus: 200,
          verified: true,
          secretMode: "local_simulator",
          signatureHeader: "t=1700000000,v0=abcdef123456",
          rawPayload: '{"type":"post_call_transcription"}',
          webhookResponse: {
            received: true,
            type: "post_call_transcription",
            matchedTicketId: "TSE-WH1",
            buffered: false,
          },
          matchedTicket: {
            ...SAMPLE_TICKET,
            postCallAnalysis: {
              conversationId: "conv_wb_1",
              receivedAt: "2026-12-29T00:01:00.000Z",
              eventType: "post_call_transcription",
              callSuccessful: "success",
              dataCollection: {},
              evaluations: [],
            },
          },
        }),
      } as Response);

    const onWebhookSuccess = vi.fn();
    render(
      <WebhookWorkbenchModal
        open
        onClose={vi.fn()}
        tickets={[SAMPLE_TICKET]}
        onWebhookSuccess={onWebhookSuccess}
      />,
    );

    await waitFor(() =>
      expect(screen.getByText(/Secret: local_simulator/)).toBeInTheDocument(),
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Send Signed Webhook" }),
    );

    await waitFor(() =>
      expect(screen.getByTestId("webhook-result")).toHaveTextContent(
        "200 Verified",
      ),
    );
    expect(screen.getByText("t=1700000000,v0=abcdef123456")).toBeInTheDocument();
    expect(screen.getByText(/Enriched TSE-WH1/)).toBeInTheDocument();
    expect(onWebhookSuccess).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/diagnostics/simulate-webhook",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("sends tampered raw body (400 Rejected) and does not trigger onWebhookSuccess", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          webhookSimulatorEnabled: true,
          secretMode: "local_simulator",
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          webhookStatus: 400,
          verified: false,
          secretMode: "local_simulator",
          signatureHeader: "t=1700000000,v0=deadbeef",
          rawPayload: '{"type":"post_call_transcription"} ',
          webhookResponse: { error: "Invalid webhook signature" },
          matchedTicket: null,
        }),
      } as Response);

    const onWebhookSuccess = vi.fn();
    render(
      <WebhookWorkbenchModal
        open
        onClose={vi.fn()}
        tickets={[SAMPLE_TICKET]}
        onWebhookSuccess={onWebhookSuccess}
      />,
    );

    await waitFor(() =>
      expect(screen.getByText(/Secret: local_simulator/)).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByLabelText("Tamper raw body"));
    fireEvent.click(
      screen.getByRole("button", { name: "Send Signed Webhook" }),
    );

    await waitFor(() =>
      expect(screen.getByTestId("webhook-result")).toHaveTextContent(
        "400 Rejected",
      ),
    );
    expect(screen.getByText(/Invalid webhook signature/)).toBeInTheDocument();
    expect(onWebhookSuccess).not.toHaveBeenCalled();

    const postCall = fetchMock.mock.calls.find(
      ([url]) => url === "/api/diagnostics/simulate-webhook",
    );
    expect(JSON.parse(postCall?.[1]?.body as string)).toMatchObject({
      conversationId: "conv_wb_1",
      tamperBody: true,
    });
  });
});
