import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { CreateTicketInput, TriageTicket } from "@triage/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@elevenlabs/react", () => ({
  useConversation: () => ({
    status: "disconnected",
    isSpeaking: false,
    startSession: vi.fn(),
    endSession: vi.fn(),
    sendUserMessage: vi.fn(),
    setVolume: vi.fn(),
  }),
}));

import { App } from "./App.js";

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

describe("App integration", () => {
  let savedTickets: TriageTicket[];

  beforeEach(() => {
    savedTickets = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method ?? "GET").toUpperCase();

      if (url === "/api/session/status" && method === "GET") {
        return jsonResponse({
          apiKeyConfigured: false,
          agentIdConfigured: false,
          webhookSecretConfigured: false,
        });
      }

      if (url === "/api/tickets" && method === "GET") {
        return jsonResponse({ tickets: savedTickets.map((t) => ({ ...t })) });
      }

      if (url === "/api/tickets" && method === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}")) as CreateTicketInput;
        const created: TriageTicket = {
          id: "TSE-APP0001",
          createdAt: "2026-12-29T05:00:00.000Z",
          status: "open",
          severity: "P1",
          assignedQueue: "escalations-oncall",
          routingReason:
            "Enterprise production outage / 5xx impacting live calls.",
          title: body.title,
          summary: body.summary,
          productArea: body.productArea ?? "elevenagents",
          issueCategory: body.issueCategory ?? "outage_or_5xx",
          environment: body.environment ?? "production",
          planTier: body.planTier ?? "enterprise",
          transportMode: body.transportMode ?? "webrtc",
          errorCode: body.errorCode,
          impactSummary: body.impactSummary,
          sdkOrClient: body.sdkOrClient,
          conversationId: body.conversationId,
        };
        savedTickets = [created, ...savedTickets];
        return jsonResponse({ ticket: created }, 201);
      }

      if (url === "/api/diagnostics/config" && method === "GET") {
        return jsonResponse({
          webhookSimulatorEnabled: true,
          secretMode: "local_simulator",
        });
      }

      if (url === "/api/diagnostics/simulate-webhook" && method === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          conversationId: string;
          eventType: "post_call_transcription" | "call_initiation_failure";
        };
        const enrichedTicket = savedTickets.find(
          (t) => t.conversationId === body.conversationId,
        );
        const analysis = {
          conversationId: body.conversationId,
          receivedAt: "2026-12-29T05:02:00.000Z",
          eventType: body.eventType,
          callSuccessful: "success" as const,
          transcriptSummary:
            "Simulated post-call analysis: P1 outage escalated with zero secrets exposed.",
          dataCollection: { simulated: true },
          evaluations: [
            {
              criteriaId: "no_secret_leakage",
              result: "success" as const,
              rationale: "No raw API keys appeared in transcript.",
            },
          ],
        };
        if (enrichedTicket) {
          enrichedTicket.postCallAnalysis = analysis;
        }
        return jsonResponse({
          webhookStatus: 200,
          verified: true,
          secretMode: "local_simulator",
          signatureHeader: "t=1700000000,v0=deadbeef",
          rawPayload: JSON.stringify({
            type: body.eventType,
            data: { conversation_id: body.conversationId },
          }),
          webhookResponse: {
            received: true,
            type: body.eventType,
            matchedTicketId: enrichedTicket?.id ?? null,
            buffered: !enrichedTicket,
          },
          matchedTicket: enrichedTicket ?? null,
        });
      }

      throw new Error(`Unexpected fetch call: ${method} ${url}`);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("wires preview scenario, ticket submission, and webhook enrichment refresh end to end", async () => {
    render(<App />);

    // 1. Initial render: header badges, Text default transport, Preview Scenarios
    expect(
      screen.getByRole("button", { name: /Webhook Lab/i }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("button", { name: "Tickets (0)" }),
    ).toBeInTheDocument();

    const textTransportBtn = screen.getByRole("button", { name: "Text" });
    expect(textTransportBtn).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByRole("button", { name: "Preview P1 Outage" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Preview Webhook HMAC" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Preview 401 Auth Triage" }),
    ).toBeInTheDocument();

    // 2. Click Preview P1 Outage -> TriageCard, DocSuggestions, and tool-call chips update
    fireEvent.click(screen.getByRole("button", { name: "Preview P1 Outage" }));

    expect(screen.getByText("P1")).toBeInTheDocument();
    expect(screen.getByText("escalations-oncall")).toBeInTheDocument();
    expect(screen.getByText("conv_demo_p1_outage")).toBeInTheDocument();
    expect(
      screen.getByText(
        "ElevenAgents Connections: Signed URLs, WebRTC & WebSocket",
      ),
    ).toBeInTheDocument();

    const toolChips = screen.getAllByTestId("tool-call-chip");
    expect(toolChips).toHaveLength(2);
    expect(toolChips[0]).toHaveTextContent("update_triage_card");
    expect(toolChips[1]).toHaveTextContent("suggest_doc_link");

    // 3. Submit escalation ticket -> Tickets (1) and TicketQueueDrawer displays saved ticket
    fireEvent.click(
      screen.getByRole("button", { name: "Submit Escalation Ticket" }),
    );

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Tickets (1)" }),
      ).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole("button", { name: "Tickets (1)" }));
    const drawer = screen.getByRole("dialog", {
      name: "Submitted Triage Queue",
    });
    expect(within(drawer).getByText("TSE-APP0001")).toBeInTheDocument();
    expect(
      within(drawer).getByText(
        "Production ElevenAgents returning 503 on all voice calls",
      ),
    ).toBeInTheDocument();
    expect(
      within(drawer).queryByText(/Simulated post-call analysis/),
    ).not.toBeInTheDocument();

    // Close drawer before opening Webhook Lab
    fireEvent.click(
      screen.getByRole("button", { name: "Close ticket queue" }),
    );

    // 4. Open Webhook Lab, send valid simulated webhook, and confirm queue refreshes with post-call analysis
    fireEvent.click(screen.getByRole("button", { name: /Webhook Lab/i }));
    const workbench = screen.getByRole("dialog", {
      name: /Webhook Lab/i,
    });
    await waitFor(() =>
      expect(
        within(workbench).getByText(/Secret: local_simulator/),
      ).toBeInTheDocument(),
    );

    fireEvent.click(
      within(workbench).getByRole("button", { name: "Send Signed Webhook" }),
    );

    await waitFor(() =>
      expect(within(workbench).getByTestId("webhook-result")).toHaveTextContent(
        "200 Verified",
      ),
    );
    expect(
      within(workbench).getByText(/Enriched TSE-APP0001/),
    ).toBeInTheDocument();

    fireEvent.click(
      within(workbench).getByRole("button", { name: "Close webhook workbench" }),
    );

    // Reopen ticket queue and verify enriched post-call analysis from refreshed tickets
    fireEvent.click(screen.getByRole("button", { name: "Tickets (1)" }));
    const refreshedDrawer = screen.getByRole("dialog", {
      name: "Submitted Triage Queue",
    });
    await waitFor(() =>
      expect(
        within(refreshedDrawer).getByText(
          "Simulated post-call analysis: P1 outage escalated with zero secrets exposed.",
        ),
      ).toBeInTheDocument(),
    );
    expect(
      within(refreshedDrawer).getByText("no_secret_leakage: success"),
    ).toBeInTheDocument();
  });
});
