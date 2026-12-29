export interface DocLinkCheckInput {
  url: string;
  htmlStatus: number;
  locationHeader?: string | null;
  htmlTitle?: string | null;
  mdStatus: number;
}

export interface DocLinkCheckResult {
  url: string;
  ok: boolean;
  reasons: string[];
}

const EXPECTED_TITLE_SUBSTRING = "ElevenLabs Documentation";
const BAD_TITLE_PATTERN = /sign in|not found|404/i;

export function extractHtmlTitle(html: string): string | null {
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const raw = match?.[1];
  if (!raw) return null;
  const normalized = raw.replace(/\s+/g, " ").trim();
  return normalized.length > 0 ? normalized : null;
}

export function validateDocLinkCheck(
  input: DocLinkCheckInput,
): DocLinkCheckResult {
  const reasons: string[] = [];

  if (input.htmlStatus !== 200) {
    const location = input.locationHeader?.trim();
    if (location) {
      reasons.push(
        `Expected HTML 200, got ${input.htmlStatus} (redirect -> ${location})`,
      );
    } else {
      reasons.push(`Expected HTML 200, got ${input.htmlStatus}`);
    }
  } else {
    const title = input.htmlTitle?.trim() ?? "";
    if (!title) {
      reasons.push("Missing HTML <title>");
    } else {
      if (BAD_TITLE_PATTERN.test(title)) {
        reasons.push(`Suspicious HTML <title> (soft-404 or sign-in): "${title}"`);
      }
      if (!title.includes(EXPECTED_TITLE_SUBSTRING)) {
        reasons.push(
          `HTML <title> does not include "${EXPECTED_TITLE_SUBSTRING}": "${title}"`,
        );
      }
    }
  }

  if (input.mdStatus !== 200) {
    reasons.push(`Expected Markdown (.md) 200, got ${input.mdStatus}`);
  }

  return {
    url: input.url,
    ok: reasons.length === 0,
    reasons,
  };
}
