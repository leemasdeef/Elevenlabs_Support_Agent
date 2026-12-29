import { ConversationProvider } from "@elevenlabs/react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentPanel } from "./AgentPanel.js";
import { ErrorBoundary } from "./ErrorBoundary.js";

type Listener = (event: unknown) => void;

class FakeWebSocket {
  static OPEN = 1;
  static CLOSED = 3;
  static instances: FakeWebSocket[] = [];

  url: string;
  protocols?: string | string[];
  readyState = 0;
  sentMessages: string[] = [];
  private listeners = new Map<string, Set<{ fn: Listener; once: boolean }>>();

  constructor(url: string, protocols?: string | string[]) {
    this.url = url;
    this.protocols = protocols;
    FakeWebSocket.instances.push(this);

    queueMicrotask(() => {
      if (this.readyState === FakeWebSocket.CLOSED) return;
      this.readyState = FakeWebSocket.OPEN;
      this.dispatch("open", { type: "open" });
      this.dispatch("message", {
        type: "message",
        data: JSON.stringify({
          type: "conversation_initiation_metadata",
          conversation_initiation_metadata_event: {
            conversation_id: "conv_sdk_text_001",
            agent_output_audio_format: "pcm_16000",
            user_input_audio_format: "pcm_16000",
          },
        }),
      });
    });
  }

  addEventListener(
    type: string,
    fn: Listener,
    options?: { once?: boolean },
  ): void {
    const set = this.listeners.get(type) ?? new Set();
    set.add({ fn, once: Boolean(options?.once) });
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, fn: Listener): void {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const entry of set) {
      if (entry.fn === fn) {
        set.delete(entry);
      }
    }
  }

  send(data: string): void {
    this.sentMessages.push(data);
  }

  close(code = 1000, reason = ""): void {
    if (this.readyState === FakeWebSocket.CLOSED) return;
    this.readyState = FakeWebSocket.CLOSED;
    this.dispatch("close", { type: "close", code, reason });
  }

  private dispatch(type: string, event: unknown): void {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const entry of [...set]) {
      if (entry.once) {
        set.delete(entry);
      }
      entry.fn(event);
    }
  }
}

interface RealTextConversationLike {
  type: string;
  setMicMuted: (muted?: boolean) => void;
  setVolume: (options: { volume: number }) => void;
}

describe("AgentPanel with real @elevenlabs/react and TextConversation", () => {
  const originalWebSocket = globalThis.WebSocket;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/session/signed-url")) {
          return new Response(
            JSON.stringify({ signedUrl: "wss://example.test/signed-text" }),
            {
              status: 200,
              headers: { "Content-Type": "application/json" },
            },
          );
        }
        throw new Error(`Unexpected fetch call in SDK test: ${url}`);
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    globalThis.WebSocket = originalWebSocket;
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("connects in default Text mode without calling TextConversation.setMicMuted or crashing", async () => {
    let createdConversation: RealTextConversationLike | null = null;
    let setMicMutedSpy: ReturnType<typeof vi.spyOn> | null = null;
    let setVolumeSpy: ReturnType<typeof vi.spyOn> | null = null;

    const onConversationId = vi.fn();
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    render(
      <ConversationProvider
        {...({
          onConversationCreated: (conv: RealTextConversationLike) => {
            createdConversation = conv;
            setMicMutedSpy = vi.spyOn(conv, "setMicMuted");
            setVolumeSpy = vi.spyOn(conv, "setVolume");
          },
        } as Record<string, unknown>)}
      >
        <ErrorBoundary>
          <AgentPanel
            apiReady={true}
            onDraftUpdate={vi.fn()}
            onDocSuggested={vi.fn()}
            onConversationId={onConversationId}
            onLoadScenario={vi.fn()}
          />
        </ErrorBoundary>
      </ConversationProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Start Triage" }));

    await waitFor(() => {
      expect(
        screen.getByText(/Connected \(text-only · WebSocket\)/i),
      ).toBeInTheDocument();
    });

    // Verify we executed the genuine @elevenlabs/client TextConversation instance
    expect(createdConversation).not.toBeNull();
    expect(createdConversation!.type).toBe("text");
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(FakeWebSocket.instances[0]!.url).toContain(
      "wss://example.test/signed-text",
    );

    // Neither throwing method should have been called during connect
    expect(setMicMutedSpy).not.toHaveBeenCalled();
    expect(setVolumeSpy).not.toHaveBeenCalled();

    // Prove the instance truly has TextConversation's throwing methods
    expect(() => createdConversation!.setMicMuted(false)).toThrow(
      "setMicMuted is not supported in text conversations",
    );
    expect(() => createdConversation!.setVolume({ volume: 0 })).toThrow(
      "setVolume is not supported in text conversations",
    );

    // No error boundary fallback or console errors occurred
    expect(
      screen.queryByText("Something went wrong"),
    ).not.toBeInTheDocument();
    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(onConversationId).toHaveBeenCalledWith("conv_sdk_text_001");

    // Cleanly disconnect
    fireEvent.click(screen.getByRole("button", { name: "End" }));
    await waitFor(() => {
      expect(screen.getByText("Session ended.")).toBeInTheDocument();
    });
  });
});
