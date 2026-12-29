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

export class KbSearchIndex {
  private readonly docs: Array<{ meta: KbDocMeta; content: string }> = [];

  constructor(kbDir: string = findKbDir()) {
    for (const meta of KB_DOC_INDEX) {
      const fullPath = resolve(kbDir, meta.file);
      const content = existsSync(fullPath) ? readFileSync(fullPath, "utf8") : "";
      this.docs.push({ meta, content });
    }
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
          snippet: meta.summary,
        };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }
}
