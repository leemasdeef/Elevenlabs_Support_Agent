import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { KbDocFull, KbSearchResult } from "../api.js";

const mockApi = vi.hoisted(() => ({
  searchKb: vi.fn(),
  fetchKbDoc: vi.fn(),
}));

vi.mock("../api.js", () => ({
  searchKb: (...args: unknown[]) => mockApi.searchKb(...args),
  fetchKbDoc: (...args: unknown[]) => mockApi.fetchKbDoc(...args),
}));

import { DocSuggestions, type SuggestedDocItem } from "./DocSuggestions.js";

function ControlledDocSuggestions({
  initialDocs = [],
}: {
  initialDocs?: SuggestedDocItem[];
}) {
  const [docs, setDocs] = useState<SuggestedDocItem[]>(initialDocs);
  return <DocSuggestions docs={docs} onReplaceDocs={setDocs} />;
}

const SAMPLE_SEARCH_RESULT: KbSearchResult = {
  id: "telephony-twilio-and-sip",
  title: "Telephony: Twilio Media Streams & SIP Trunking",
  url: "https://elevenlabs.io/docs/eleven-agents/phone-numbers/sip-trunking",
  category: "elevenagents",
  summary: "Generic summary text.",
  score: 14,
  snippet:
    "Audio Format Mismatch (ulaw_8000): Twilio Media Streams expect 8 kHz mu-law payloads.",
};

const SAMPLE_FULL_DOC: KbDocFull = {
  id: "telephony-twilio-and-sip",
  title: "Telephony: Twilio Media Streams & SIP Trunking",
  url: "https://elevenlabs.io/docs/eleven-agents/phone-numbers/sip-trunking",
  category: "elevenagents",
  summary: "Generic summary text.",
  content: `# Telephony: Twilio Media Streams & SIP Trunking

## Quick Triage Checks
- Confirm **ulaw_8000** audio format and \`TLS/SRTP\` transport.
- **Audio Format Mismatch (\`ulaw_8000\`):** Verify Twilio sends 8 kHz mu-law payloads.

### JavaScript / TypeScript
\`\`\`javascript
export const sampleRate = 8000;
\`\`\`

### Python
\`\`\`python
SAMPLE_RATE = 8000
\`\`\`
`,
};

describe("DocSuggestions & RunbookModal", () => {
  const writeText = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    writeText.mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    mockApi.searchKb.mockResolvedValue([SAMPLE_SEARCH_RESULT]);
    mockApi.fetchKbDoc.mockResolvedValue(SAMPLE_FULL_DOC);
  });

  it("renders real matched search excerpts and opens RunbookModal with JS & Python copyable snippets", async () => {
    render(<ControlledDocSuggestions />);

    const input = screen.getByPlaceholderText(/Search runbooks/i);
    fireEvent.change(input, { target: { value: "twilio ulaw sip" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));

    await waitFor(() => expect(mockApi.searchKb).toHaveBeenCalledWith("twilio ulaw sip"));
    expect(
      screen.getByText(/Audio Format Mismatch \(ulaw_8000\)/i),
    ).toBeInTheDocument();
    expect(screen.queryByText("Generic summary text.")).not.toBeInTheDocument();

    const officialLink = screen.getByRole("link", { name: /Official Docs/i });
    expect(officialLink).toHaveAttribute("href", SAMPLE_SEARCH_RESULT.url);
    expect(officialLink).toHaveAttribute("target", "_blank");
    expect(officialLink).toHaveAttribute("rel", "noreferrer");

    // Open in-app runbook modal
    fireEvent.click(screen.getByRole("button", { name: /Read Runbook/i }));
    await waitFor(() =>
      expect(mockApi.fetchKbDoc).toHaveBeenCalledWith("telephony-twilio-and-sip"),
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeInTheDocument();
    const modalOfficialLink = within(dialog).getByRole("link", {
      name: /Official Docs/i,
    });
    expect(modalOfficialLink).toHaveAttribute("href", SAMPLE_FULL_DOC.url);
    expect(modalOfficialLink).toHaveAttribute("target", "_blank");
    expect(modalOfficialLink).toHaveAttribute("rel", "noreferrer");
    const nestedCode = screen
      .getAllByText("ulaw_8000")
      .find((el) => el.tagName === "CODE");
    expect(nestedCode).toBeDefined();
    expect(nestedCode?.closest("strong")).toHaveTextContent(
      "Audio Format Mismatch (ulaw_8000):",
    );
    expect(dialog.textContent).not.toContain("`");
    expect(screen.getByText("export const sampleRate = 8000;")).toBeInTheDocument();
    expect(screen.getByText("SAMPLE_RATE = 8000")).toBeInTheDocument();

    const codeBlocks = screen.getAllByTestId("runbook-code-block");
    expect(codeBlocks).toHaveLength(2);
    expect(codeBlocks[0]).toHaveTextContent(/javascript/i);
    expect(codeBlocks[1]).toHaveTextContent(/python/i);

    // Copy Python snippet
    fireEvent.click(
      screen.getByRole("button", { name: "Copy python snippet" }),
    );
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith("SAMPLE_RATE = 8000"),
    );
    expect(screen.getByText("Copied")).toBeInTheDocument();

    // Close on Escape
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
