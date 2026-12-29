import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { KB_DOC_INDEX, type KbDocMeta } from "@triage/shared";

export interface KbSearchResult {
  id: string;
  title: string;
  url: string;
  category?: string;
  summary: string;
  score: number;
  snippet: string;
}

export interface KbDocFull {
  id: string;
  title: string;
  url: string;
  category?: string;
  summary: string;
  keywords: string[];
  content: string;
}

function findKbDir(): string {
  const candidates = [
    resolve(process.cwd(), "agent/kb"),
    resolve(process.cwd(), "../../agent/kb"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return candidates[0]!;
}

function stripMarkdownLine(line: string): string {
  return line
    .replace(/^#{1,6}\s+/, "")
    .replace(/^(?:[-*+]|\d+\.)\s+/, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function extractSnippet(
  content: string,
  tokens: string[],
  fallback: string,
  maxLength = 220,
): string {
  if (!content || tokens.length === 0) return fallback;

  const lines = content.split(/\r?\n/);
  let inFence = false;
  let bestLine = "";
  let bestScore = 0;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith("```")) {
      inFence = !inFence;
      continue;
    }
    if (!trimmed || trimmed.startsWith("Official Docs:")) continue;

    const clean = stripMarkdownLine(trimmed);
    if (!clean) continue;

    const lower = clean.toLowerCase();
    let score = 0;
    for (const token of tokens) {
      if (lower.includes(token)) {
        score += token.length >= 4 ? 2 : 1;
      }
    }
    if (score === 0) continue;

    // Prefer prose lines over raw code lines and body lines over pure H1 titles.
    if (!inFence) score += 0.75;
    if (!trimmed.startsWith("# ")) score += 0.5;

    if (score > bestScore) {
      bestScore = score;
      bestLine = clean;
    }
  }

  if (!bestLine) return fallback;
  if (bestLine.length <= maxLength) return bestLine;
  return `${bestLine.slice(0, maxLength - 1).trimEnd()}…`;
}

export class KbSearchIndex {
  private readonly docs: Array<{ meta: KbDocMeta; content: string }> = [];

  constructor(kbDir: string = findKbDir()) {
    for (const meta of KB_DOC_INDEX) {
      const fullPath = resolve(kbDir, meta.file);
      const content = existsSync(fullPath) ? readFileSync(fullPath, "utf8") : "";
      this.docs.push({ meta, content });
    }
  }

  getById(id: string): KbDocFull | null {
    const entry = this.docs.find(({ meta }) => meta.id === id);
    if (!entry) return null;
    return {
      id: entry.meta.id,
      title: entry.meta.title,
      url: entry.meta.url,
      category: entry.meta.category,
      summary: entry.meta.summary,
      keywords: [...entry.meta.keywords],
      content: entry.content,
    };
  }

  search(query: string, limit = 3): KbSearchResult[] {
    const normalized = query.trim().toLowerCase();
    if (!normalized) {
      return this.docs.slice(0, limit).map(({ meta }) => ({
        id: meta.id,
        title: meta.title,
        url: meta.url,
        category: meta.category,
        summary: meta.summary,
        score: 0,
        snippet: meta.summary,
      }));
    }

    const tokens = normalized.split(/\s+/).filter((t) => t.length > 1);

    return this.docs
      .map(({ meta, content }) => {
        const lowerTitle = meta.title.toLowerCase();
        const lowerContent = content.toLowerCase();
        let score = 0;

        for (const keyword of meta.keywords) {
          if (normalized.includes(keyword)) score += 5;
          else if (tokens.some((token) => keyword.includes(token))) score += 2;
        }
        for (const token of tokens) {
          if (lowerTitle.includes(token)) score += 3;
          if (lowerContent.includes(token)) score += 1;
        }

        return {
          id: meta.id,
          title: meta.title,
          url: meta.url,
          category: meta.category,
          summary: meta.summary,
          score,
          snippet: extractSnippet(content, tokens, meta.summary),
        };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }
}
