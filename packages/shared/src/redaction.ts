import type { TriageTicketDraft } from "./schema.js";

export interface RedactionResult {
  value: string;
  redactionCount: number;
  matchedPatterns: string[];
}

export interface TicketRedactionResult<T> {
  data: T;
  redactionCount: number;
  matchedPatterns: string[];
}

interface RedactionRule {
  name: string;
  pattern: RegExp;
  replacement: string;
}

// Order matters: more specific header/scheme rules run before bare key rules
// so e.g. `xi-api-key: sk_...` or `Bearer sk_...` aren't double-counted.
const REDACTION_RULES: RedactionRule[] = [
  {
    name: "xi_api_key_header",
    pattern:
      /xi-api-key\s*[:=]\s*(?:"(?!\[REDACTED_)[^"]+"|'(?!\[REDACTED_)[^']+'|(?!\[REDACTED_)[^\s"',;]+)/gi,
    replacement: "xi-api-key: [REDACTED_API_KEY]",
  },
  {
    name: "bearer_token",
    pattern: /\bBearer\s+(?!\[REDACTED_)[A-Za-z0-9._-]{16,}/gi,
    replacement: "Bearer [REDACTED_TOKEN]",
  },
  {
    name: "elevenlabs_api_key",
    pattern: /\bsk_[A-Za-z0-9_-]{16,}/g,
    replacement: "[REDACTED_API_KEY]",
  },
  {
    name: "webhook_secret",
    pattern: /\bwhsec_[A-Za-z0-9_-]{8,}/g,
    replacement: "[REDACTED_WEBHOOK_SECRET]",
  },
];

const REDACTABLE_TICKET_FIELDS = [
  "title",
  "summary",
  "errorCode",
  "reproSteps",
  "impactSummary",
  "sdkOrClient",
] as const satisfies ReadonlyArray<keyof TriageTicketDraft>;

export function redactSecrets(text: string): RedactionResult {
  let value = text;
  let redactionCount = 0;
  const matchedPatterns: string[] = [];

  for (const rule of REDACTION_RULES) {
    let ruleMatched = false;
    value = value.replace(rule.pattern, () => {
      redactionCount += 1;
      ruleMatched = true;
      return rule.replacement;
    });
    if (ruleMatched) {
      matchedPatterns.push(rule.name);
    }
  }

  return { value, redactionCount, matchedPatterns };
}

export function redactTicketInput<T extends Partial<TriageTicketDraft>>(
  input: T,
): TicketRedactionResult<T> {
  const data = { ...input };
  let redactionCount = 0;
  const matchedPatternSet = new Set<string>();

  for (const field of REDACTABLE_TICKET_FIELDS) {
    const current = data[field];
    if (typeof current === "string" && current.length > 0) {
      const result = redactSecrets(current);
      if (result.redactionCount > 0) {
        data[field] = result.value as T[typeof field];
        redactionCount += result.redactionCount;
        for (const pattern of result.matchedPatterns) {
          matchedPatternSet.add(pattern);
        }
      }
    }
  }

  return {
    data,
    redactionCount,
    matchedPatterns: [...matchedPatternSet],
  };
}
