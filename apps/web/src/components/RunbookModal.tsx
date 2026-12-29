import { Check, Copy, ExternalLink, Loader2, X } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import type { KbDocFull } from "../api.js";

type MarkdownBlock =
  | { type: "heading"; level: 1 | 2 | 3; text: string }
  | { type: "paragraph"; text: string }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] }
  | { type: "code"; language: string; code: string };

function parseMarkdown(markdown: string): MarkdownBlock[] {
  const lines = markdown.split(/\r?\n/);
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i]!;
    const trimmed = raw.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith("```")) {
      const language = trimmed.slice(3).trim() || "text";
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i]!.trim().startsWith("```")) {
        codeLines.push(lines[i]!);
        i += 1;
      }
      if (i < lines.length) i += 1; // skip closing fence
      blocks.push({ type: "code", language, code: codeLines.join("\n") });
      continue;
    }

    // Heading (#, ##, ###)
    const headingMatch = /^(#{1,3})\s+(.*)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1]!.length as 1 | 2 | 3;
      blocks.push({ type: "heading", level, text: headingMatch[2]!.trim() });
      i += 1;
      continue;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i]!.trim())) {
        items.push(lines[i]!.trim().replace(/^[-*+]\s+/, ""));
        i += 1;
      }
      blocks.push({ type: "ul", items });
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i]!.trim())) {
        items.push(lines[i]!.trim().replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      blocks.push({ type: "ol", items });
      continue;
    }

    // Paragraph (join consecutive plain lines)
    const paragraphLines: string[] = [];
    while (i < lines.length) {
      const next = lines[i]!.trim();
      if (
        !next ||
        next.startsWith("```") ||
        /^#{1,3}\s+/.test(next) ||
        /^[-*+]\s+/.test(next) ||
        /^\d+\.\s+/.test(next)
      ) {
        break;
      }
      paragraphLines.push(next);
      i += 1;
    }
    blocks.push({ type: "paragraph", text: paragraphLines.join(" ") });
  }

  return blocks;
}

function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|https?:\/\/[^\s)]+)/g;
  let lastIndex = 0;
  let key = 0;

  for (const match of text.matchAll(pattern)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      nodes.push(text.slice(lastIndex, idx));
    }
    const token = match[0];
    if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={key++}
          className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[11px] text-indigo-200"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={key++} className="font-semibold text-zinc-100">
          {renderInline(token.slice(2, -2))}
        </strong>,
      );
    } else {
      nodes.push(
        <a
          key={key++}
          href={token}
          target="_blank"
          rel="noreferrer"
          className="text-indigo-300 underline decoration-indigo-500/50 underline-offset-2 hover:text-indigo-200"
        >
          {token}
        </a>,
      );
    }
    lastIndex = idx + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  };

  return (
    <div
      data-testid="runbook-code-block"
      className="my-3 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950"
    >
      <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-900/80 px-3 py-1.5">
        <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-zinc-400">
          {language}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          aria-label={`Copy ${language} snippet`}
          className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-200 transition hover:bg-zinc-700"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-400" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              Copy
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-[11px] leading-relaxed text-zinc-200">
        <code>{code}</code>
      </pre>
    </div>
  );
}

interface RunbookModalProps {
  open: boolean;
  doc: KbDocFull | null;
  loading: boolean;
  error: string | null;
  fallbackTitle?: string;
  fallbackUrl?: string;
  onClose: () => void;
}

export function RunbookModal({
  open,
  doc,
  loading,
  error,
  fallbackTitle,
  fallbackUrl,
  onClose,
}: RunbookModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const blocks = useMemo(
    () => (doc?.content ? parseMarkdown(doc.content) : []),
    [doc?.content],
  );

  if (!open) return null;

  const title = doc?.title ?? fallbackTitle ?? "Runbook";
  const url = doc?.url ?? fallbackUrl;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="runbook-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-zinc-800 px-5 py-4">
          <div className="min-w-0">
            <h2
              id="runbook-modal-title"
              className="text-sm font-semibold text-zinc-100"
            >
              {title}
            </h2>
            {doc?.summary && (
              <p className="mt-1 text-xs text-zinc-400">{doc.summary}</p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {url && (
              <a
                href={url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 transition hover:bg-zinc-700"
              >
                Official Docs
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close runbook modal"
              className="rounded-lg border border-zinc-800 bg-zinc-950 p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 text-xs leading-relaxed text-zinc-300">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-zinc-400">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading runbook...
            </div>
          ) : error ? (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-rose-200">
              {error}
            </div>
          ) : (
            <div>
              {blocks.map((block, index) => {
                if (block.type === "heading") {
                  if (block.level === 1) {
                    return (
                      <h3
                        key={index}
                        className="mb-2 mt-1 text-base font-semibold text-zinc-100"
                      >
                        {renderInline(block.text)}
                      </h3>
                    );
                  }
                  if (block.level === 2) {
                    return (
                      <h4
                        key={index}
                        className="mb-2 mt-4 border-b border-zinc-800 pb-1 text-xs font-semibold uppercase tracking-wide text-indigo-300"
                      >
                        {renderInline(block.text)}
                      </h4>
                    );
                  }
                  return (
                    <h5
                      key={index}
                      className="mb-1.5 mt-3 text-xs font-semibold text-zinc-100"
                    >
                      {renderInline(block.text)}
                    </h5>
                  );
                }

                if (block.type === "ul") {
                  return (
                    <ul
                      key={index}
                      className="my-2 list-disc space-y-1 pl-5 text-zinc-300"
                    >
                      {block.items.map((item, idx) => (
                        <li key={idx}>{renderInline(item)}</li>
                      ))}
                    </ul>
                  );
                }

                if (block.type === "ol") {
                  return (
                    <ol
                      key={index}
                      className="my-2 list-decimal space-y-1.5 pl-5 text-zinc-300"
                    >
                      {block.items.map((item, idx) => (
                        <li key={idx}>{renderInline(item)}</li>
                      ))}
                    </ol>
                  );
                }

                if (block.type === "code") {
                  return (
                    <CodeBlock
                      key={index}
                      language={block.language}
                      code={block.code}
                    />
                  );
                }

                return (
                  <p key={index} className="my-2 text-zinc-300">
                    {renderInline(block.text)}
                  </p>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
