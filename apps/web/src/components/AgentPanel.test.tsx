import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

interface MockConversationOptions {
  textOnly?: boolean;
  micMuted?: boolean;
  onConnect?: (payload: { conversationId?: string }) => void;
  onDisconnect?: () => void;
  onMessage?: (payload: { source: "user" | "ai"; message: string }) => void;
  onError?: (message: unknown) => void;
  clientTools?: {
    update_triage_card: (params: Record<string, unknown>) => Promise<string>;
    suggest_doc_link: (params: { id?: string; note?: string }) => Promise<string>;
  };
}

const mockState = vi.hoisted(() => ({
  status: "disconnected" as "disconnected" | "connecting" | "connected",
  lastOptions: undefined as MockConversationOptions | undefined,
  startSession: vi.fn(),
  endSession: vi.fn(),
  sendUserMessage: vi.fn(),
  setVolume: vi.fn(),
  fetchSignedUrl: vi.fn(),
  fetchWebrtcToken: vi.fn(),
}));

vi.mock("@elevenlabs/react", () => ({
  useConversation: (options: MockConversationOptions) => {
    mockState.lastOptions = options;
    if (
      options.textOnly &&
      options.micMuted !== undefined &&
      mockState.status === "connected"
    ) {
      throw new Error("setMicMuted is not supported in text conversations");
    }
    return {
      status: mockState.status,
      isSpeaking: false,
      startSession: mockState.startSession,
      endSession: mockState.endSession,
      sendUserMessage: mockState.sendUserMessage,
      setVolume: mockState.setVolume,
    };
  },
}));

vi.mock("../api.js", () => ({
  fetchSignedUrl: (...args: unknown[]) => mockState.fetchSignedUrl(...args),
  fetchWebrtcToken: (...args: unknown[]) => mockState.fetchWebrtcToken(...args),
}));

import { AgentPanel } from "./AgentPanel.js";

function renderPanel(
  overrides: Partial<React.ComponentProps<typeof AgentPanel>> = {},
) {
  const onDraftUpdate = vi.fn();
  const onDocSuggested = vi.fn();
  const onConversationId = vi.fn();
  const onLoadScenario = vi.fn();

  const view = render(
    <AgentPanel
      apiReady={true}
      onDraftUpdate={onDraftUpdate}
      onDocSuggested={onDocSuggested}
      onConversationId={onConversationId}
      onLoadScenario={onLoadScenario}
      {...overrides}
    />,
  );

  return {
    ...view,
    onDraftUpdate,
    onDocSuggested,
    onConversationId,
    onLoadScenario,
  };
}

describe("AgentPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.status = "disconnected";
    mockState.lastOptions = undefined;
    mockState.fetchSignedUrl.mockResolvedValue("wss://example.test/signed");
    mockState.fetchWebrtcToken.mockResolvedValue("rtc_token_example_123");
    mockState.startSession.mockResolvedValue(undefined);
    mockState.endSession.mockResolvedValue(undefined);
  });

  it("updates valid fields, ignores invalid fields, and renders tool-call chip for update_triage_card", async () => {
    const { onDraftUpdate } = renderPanel();

    let response = "";
    await act(async () => {
      response =
        (await mockState.lastOptions?.clientTools?.update_triage_card({
          productArea: "ElevenAgents",
          environment: "Production",
          customerEmail: "not provided",
          errorCode: "WS 1008",
        })) ?? "";
    });

    expect(onDraftUpdate).toHaveBeenCalledWith({
      productArea: "elevenagents",
      environment: "production",
      errorCode: "WS 1008",
    });
    expect(response).toContain("Updated fields: productArea, environment, errorCode");
    expect(response).toContain("customerEmail");

    const chip = screen.getByTestId("tool-call-chip");
    expect(chip).toHaveTextContent("update_triage_card");
    expect(chip).toHaveTextContent("productArea, environment, errorCode");
  });

  it("renders tool-call chip and invokes onDocSuggested for suggest_doc_link", async () => {
    const { onDocSuggested } = renderPanel();

    let response = "";
    await act(async () => {
      response =
        (await mockState.lastOptions?.clientTools?.suggest_doc_link({
          id: "webhooks-and-hmac",
          note: "Mount raw parser first",
        })) ?? "";
    });

    expect(onDocSuggested).toHaveBeenCalledWith(
      expect.objectContaining({ id: "webhooks-and-hmac" }),
      "Mount raw parser first",
    );
    expect(response).toContain("Displayed");

    const chip = screen.getByTestId("tool-call-chip");
    expect(chip).toHaveTextContent("suggest_doc_link");
    expect(chip).toHaveTextContent(/HMAC/i);
  });

  it("blocks raw secret sends and sends redacted payload via Redact & Send", () => {
    mockState.status = "connected";
    renderPanel();

    const input = screen.getByPlaceholderText(/Describe your ElevenLabs issue/i);
    const sendButton = screen.getByRole("button", { name: "Send" });

    fireEvent.change(input, {
      target: { value: "My key is sk_live_1234567890abcdef help" },
    });

    expect(screen.getByRole("alert")).toHaveTextContent(/Secret detected/i);
    expect(sendButton).toBeDisabled();

    // Form submit (e.g. pressing Enter) must also refuse raw secret send
    fireEvent.submit(input.closest("form")!);
    expect(mockState.sendUserMessage).not.toHaveBeenCalled();

    const redactAndSendBtn = screen.getByRole("button", {
      name: /Redact & Send/i,
    });
    fireEvent.click(redactAndSendBtn);

    expect(mockState.sendUserMessage).toHaveBeenCalledTimes(1);
    expect(mockState.sendUserMessage).toHaveBeenCalledWith(
      "My key is [REDACTED_API_KEY] help",
    );
    expect(input).toHaveValue("");
  });

  it("toggles micMuted independently from speaker setVolume in voice mode", () => {
    mockState.status = "disconnected";
    const { rerender, onDraftUpdate, onDocSuggested, onConversationId, onLoadScenario } =
      renderPanel();

    // Switch to Voice · WebRTC before connecting
    fireEvent.click(screen.getByRole("button", { name: "Voice · WebRTC" }));
    expect(mockState.lastOptions?.textOnly).toBe(false);
    expect(mockState.lastOptions?.micMuted).toBe(false);

    mockState.status = "connected";
    rerender(
      <AgentPanel
        apiReady={true}
        onDraftUpdate={onDraftUpdate}
        onDocSuggested={onDocSuggested}
        onConversationId={onConversationId}
        onLoadScenario={onLoadScenario}
      />,
    );

    const micBtn = screen.getByRole("button", { name: "Mute microphone" });
    const speakerBtn = screen.getByRole("button", { name: "Mute agent audio" });

    // Mute mic: should NOT call setVolume
    fireEvent.click(micBtn);
    expect(mockState.lastOptions?.micMuted).toBe(true);
    expect(mockState.setVolume).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "Unmute microphone" }),
    ).toBeInTheDocument();

    // Mute speaker: should call setVolume({ volume: 0 }) and keep micMuted true
    fireEvent.click(speakerBtn);
    expect(mockState.setVolume).toHaveBeenCalledWith({ volume: 0 });
    expect(mockState.lastOptions?.micMuted).toBe(true);

    // Unmute speaker: should call setVolume({ volume: 1 })
    fireEvent.click(screen.getByRole("button", { name: "Unmute agent audio" }));
    expect(mockState.setVolume).toHaveBeenLastCalledWith({ volume: 1 });
    expect(mockState.lastOptions?.micMuted).toBe(true);
  });

  it("passes micMuted as undefined in text mode and resets mute state on disconnect and mode switch", () => {
    mockState.status = "disconnected";
    const { rerender, onDraftUpdate, onDocSuggested, onConversationId, onLoadScenario } =
      renderPanel();

    // Default text mode must never pass a boolean micMuted
    expect(mockState.lastOptions?.textOnly).toBe(true);
    expect(mockState.lastOptions?.micMuted).toBeUndefined();

    // Connecting in text mode must not throw TextConversation.setMicMuted error
    mockState.status = "connected";
    rerender(
      <AgentPanel
        apiReady={true}
        onDraftUpdate={onDraftUpdate}
        onDocSuggested={onDocSuggested}
        onConversationId={onConversationId}
        onLoadScenario={onLoadScenario}
      />,
    );
    expect(mockState.lastOptions?.textOnly).toBe(true);
    expect(mockState.lastOptions?.micMuted).toBeUndefined();
    expect(mockState.setVolume).not.toHaveBeenCalled();

    // Disconnect back to idle and switch to Voice · WebRTC
    mockState.status = "disconnected";
    rerender(
      <AgentPanel
        apiReady={true}
        onDraftUpdate={onDraftUpdate}
        onDocSuggested={onDocSuggested}
        onConversationId={onConversationId}
        onLoadScenario={onLoadScenario}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Voice · WebRTC" }));
    expect(mockState.lastOptions?.textOnly).toBe(false);
    expect(mockState.lastOptions?.micMuted).toBe(false);

    // Mute mic in voice mode, then simulate onDisconnect -> resets micMuted & speakerMuted
    mockState.status = "connected";
    rerender(
      <AgentPanel
        apiReady={true}
        onDraftUpdate={onDraftUpdate}
        onDocSuggested={onDocSuggested}
        onConversationId={onConversationId}
        onLoadScenario={onLoadScenario}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Mute microphone" }));
    expect(mockState.lastOptions?.micMuted).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Mute agent audio" }));
    expect(mockState.setVolume).toHaveBeenCalledWith({ volume: 0 });

    act(() => {
      mockState.lastOptions?.onDisconnect?.();
    });
    expect(mockState.lastOptions?.micMuted).toBe(false);
    expect(
      screen.getByRole("button", { name: "Mute microphone" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Mute agent audio" }),
    ).toBeInTheDocument();

    // Mute again, disconnect, and switch transport mode -> resets mute state
    fireEvent.click(screen.getByRole("button", { name: "Mute microphone" }));
    fireEvent.click(screen.getByRole("button", { name: "Mute agent audio" }));
    expect(mockState.lastOptions?.micMuted).toBe(true);

    mockState.status = "disconnected";
    rerender(
      <AgentPanel
        apiReady={true}
        onDraftUpdate={onDraftUpdate}
        onDocSuggested={onDocSuggested}
        onConversationId={onConversationId}
        onLoadScenario={onLoadScenario}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Voice · WS" }));
    expect(mockState.lastOptions?.textOnly).toBe(false);
    expect(mockState.lastOptions?.micMuted).toBe(false);

    // Switching back to Text forces micMuted: undefined
    fireEvent.click(screen.getByRole("button", { name: "Text" }));
    expect(mockState.lastOptions?.textOnly).toBe(true);
    expect(mockState.lastOptions?.micMuted).toBeUndefined();
  });

  it("supports all 3 transport modes (text, voice-webrtc, voice-websocket) with exact session args and track release", async () => {
    const callOrder: string[] = [];
    const stopA = vi.fn(() => callOrder.push("track.stop.a"));
    const stopB = vi.fn(() => callOrder.push("track.stop.b"));
    const getUserMedia = vi.fn().mockImplementation(async () => {
      callOrder.push("getUserMedia");
      return {
        getTracks: () => [{ stop: stopA }, { stop: stopB }],
      };
    });
    mockState.startSession.mockImplementation(async () => {
      callOrder.push("startSession");
    });

    Object.defineProperty(navigator, "mediaDevices", {
      value: { getUserMedia },
      configurable: true,
    });

    renderPanel();

    // 1. Default mode: Text (WebSocket, textOnly: true, no mic probe)
    expect(mockState.lastOptions?.textOnly).toBe(true);
    expect(screen.getByTestId("transport-hint")).toHaveTextContent(/saves voice minutes/i);
    fireEvent.click(screen.getByRole("button", { name: "Start Triage" }));
    await waitFor(() => expect(mockState.startSession).toHaveBeenCalledTimes(1));
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(mockState.fetchSignedUrl).toHaveBeenCalledTimes(1);
    expect(mockState.fetchWebrtcToken).not.toHaveBeenCalled();
    expect(mockState.startSession).toHaveBeenLastCalledWith({
      signedUrl: "wss://example.test/signed",
      connectionType: "websocket",
    });

    act(() => {
      mockState.lastOptions?.onConnect?.({ conversationId: "conv_text_1" });
    });
    expect(screen.getByText(/Connected \(text-only · WebSocket\)/i)).toBeInTheDocument();

    // 2. Voice · WebRTC (probes/releases mic, calls fetchWebrtcToken)
    callOrder.length = 0;
    fireEvent.click(screen.getByRole("button", { name: "Voice · WebRTC" }));
    expect(mockState.lastOptions?.textOnly).toBe(false);
    expect(screen.getByTestId("transport-hint")).toHaveTextContent(/WebRTC is recommended/i);
    fireEvent.click(screen.getByRole("button", { name: "Start Triage" }));
    await waitFor(() => expect(mockState.startSession).toHaveBeenCalledTimes(2));
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(stopA).toHaveBeenCalledTimes(1);
    expect(stopB).toHaveBeenCalledTimes(1);
    expect(callOrder.indexOf("track.stop.a")).toBeLessThan(
      callOrder.indexOf("startSession"),
    );
    expect(callOrder.indexOf("track.stop.b")).toBeLessThan(
      callOrder.indexOf("startSession"),
    );
    expect(mockState.fetchWebrtcToken).toHaveBeenCalledTimes(1);
    expect(mockState.fetchSignedUrl).toHaveBeenCalledTimes(1);
    expect(mockState.startSession).toHaveBeenLastCalledWith({
      conversationToken: "rtc_token_example_123",
      connectionType: "webrtc",
    });

    act(() => {
      mockState.lastOptions?.onConnect?.({ conversationId: "conv_rtc_1" });
    });
    expect(screen.getByText(/Connected \(voice · WebRTC\)/i)).toBeInTheDocument();

    // 3. Voice · WS fallback (probes/releases mic, calls fetchSignedUrl)
    fireEvent.click(screen.getByRole("button", { name: "Voice · WS" }));
    expect(mockState.lastOptions?.textOnly).toBe(false);
    expect(screen.getByTestId("transport-hint")).toHaveTextContent(/WebSocket fallback/i);
    fireEvent.click(screen.getByRole("button", { name: "Start Triage" }));
    await waitFor(() => expect(mockState.startSession).toHaveBeenCalledTimes(3));
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(mockState.fetchSignedUrl).toHaveBeenCalledTimes(2);
    expect(mockState.fetchWebrtcToken).toHaveBeenCalledTimes(1);
    expect(mockState.startSession).toHaveBeenLastCalledWith({
      signedUrl: "wss://example.test/signed",
      connectionType: "websocket",
    });

    act(() => {
      mockState.lastOptions?.onConnect?.({ conversationId: "conv_ws_1" });
    });
    expect(screen.getByText(/Connected \(voice · WebSocket\)/i)).toBeInTheDocument();
  });

  it("deduplicates echoed text-mode user messages from onMessage within 3 seconds", () => {
    mockState.status = "connected";
    renderPanel();

    const input = screen.getByPlaceholderText(/Describe your ElevenLabs issue/i);
    fireEvent.change(input, { target: { value: "My webhook returns 400" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    // Simulate SDK echoing the same user message immediately
    act(() => {
      mockState.lastOptions?.onMessage?.({
        source: "user",
        message: "My webhook returns 400",
      });
    });

    expect(screen.getAllByText("My webhook returns 400")).toHaveLength(1);

    // Agent reply with different content still renders
    act(() => {
      mockState.lastOptions?.onMessage?.({
        source: "ai",
        message: "Are you mounting express.json() before express.raw()?",
      });
    });
    expect(
      screen.getByText("Are you mounting express.json() before express.raw()?"),
    ).toBeInTheDocument();
  });

  it("emits simulated tool-call chips with KB_DOC_INDEX titles, supports switching scenarios, and clears transcript", () => {
    const { onLoadScenario } = renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "Preview P1 Outage" }));
    expect(onLoadScenario).toHaveBeenCalledWith("p1");

    let chips = screen.getAllByTestId("tool-call-chip");
    expect(chips).toHaveLength(2);
    expect(chips[0]).toHaveTextContent("update_triage_card");
    expect(chips[1]).toHaveTextContent(
      "ElevenAgents Connections: Signed URLs, WebRTC & WebSocket",
    );

    // Compact toolbar keeps scenario switching available when disconnected
    fireEvent.click(
      screen.getByRole("button", { name: "Preview Webhook HMAC" }),
    );
    expect(onLoadScenario).toHaveBeenCalledWith("webhook");

    chips = screen.getAllByTestId("tool-call-chip");
    expect(chips).toHaveLength(4);
    expect(chips[3]).toHaveTextContent(
      "Post-Call Webhooks & HMAC Signature Verification",
    );

    // Clear resets transcript back to empty state
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.queryAllByTestId("tool-call-chip")).toHaveLength(0);
    expect(
      screen.getByText("Ready to triage an ElevenLabs support issue"),
    ).toBeInTheDocument();
  });
});
