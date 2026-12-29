import {
  extractHtmlTitle,
  validateDocLinkCheck,
} from "../packages/shared/src/doc-links.js";
import { KB_DOC_INDEX } from "../packages/shared/src/kb.js";

/**
 * Verifies every KB_DOC_INDEX official docs URL serves:
 *   1. Direct HTTP 200 HTML (no 302 sign-in / 308 stale redirects)
 *   2. A valid "ElevenLabs Documentation" <title> (no soft-404s)
 *   3. HTTP 200 on the companion `.md` endpoint
 *
 * Uses zero ElevenLabs API credits and requires no API key.
 *
 * Usage:
 *   pnpm check:docs
 */
const REQUEST_TIMEOUT_MS = 15_000;
const USER_AGENT = "elevenlabs-support-agent-doc-link-checker/0.1";

interface CheckRow {
  id: string;
  url: string;
  htmlStatus: number | string;
  mdStatus: number | string;
  title: string;
  ok: boolean;
  reasons: string[];
}

async function checkDoc(id: string, url: string): Promise<CheckRow> {
  const mdUrl = `${url}.md`;
  try {
    const [htmlRes, mdRes] = await Promise.all([
      fetch(url, {
        redirect: "manual",
        headers: { "User-Agent": USER_AGENT, Accept: "text/html" },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      }),
      fetch(mdUrl, {
        redirect: "manual",
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "text/markdown, text/plain, */*",
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      }),
    ]);

    const htmlTitle =
      htmlRes.status === 200 ? extractHtmlTitle(await htmlRes.text()) : null;
    const locationHeader = htmlRes.headers.get("location");

    const validation = validateDocLinkCheck({
      url,
      htmlStatus: htmlRes.status,
      locationHeader,
      htmlTitle,
      mdStatus: mdRes.status,
    });

    return {
      id,
      url,
      htmlStatus: htmlRes.status,
      mdStatus: mdRes.status,
      title: htmlTitle ?? (locationHeader ? `-> ${locationHeader}` : "-"),
      ok: validation.ok,
      reasons: validation.reasons,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      id,
      url,
      htmlStatus: "ERR",
      mdStatus: "ERR",
      title: "-",
      ok: false,
      reasons: [`Network/fetch error: ${message}`],
    };
  }
}

function pad(value: string | number, width: number): string {
  return String(value).padEnd(width, " ");
}

async function main(): Promise<void> {
  console.log(
    `Checking ${KB_DOC_INDEX.length} ElevenLabs KB official docs URLs (redirect: manual)...\n`,
  );

  const rows = await Promise.all(
    KB_DOC_INDEX.map((doc) => checkDoc(doc.id, doc.url)),
  );

  const idWidth = Math.max(2, ...rows.map((r) => r.id.length));
  console.log(
    `${pad("ID", idWidth)}  HTML  MD   STATUS  URL`,
  );
  console.log(
    `${"-".repeat(idWidth)}  ----  ---  ------  ${"-".repeat(60)}`,
  );

  for (const row of rows) {
    const statusLabel = row.ok ? "PASS" : "FAIL";
    console.log(
      `${pad(row.id, idWidth)}  ${pad(row.htmlStatus, 4)}  ${pad(row.mdStatus, 3)}  ${pad(statusLabel, 6)}  ${row.url}`,
    );
    if (row.ok) {
      console.log(`${" ".repeat(idWidth)}  title: ${row.title}`);
    } else {
      for (const reason of row.reasons) {
        console.log(`${" ".repeat(idWidth)}  reason: ${reason}`);
      }
    }
  }

  const passed = rows.filter((r) => r.ok).length;
  console.log(`\nSummary: ${passed}/${rows.length} passed.`);

  if (passed !== rows.length) {
    process.exit(1);
  }
}

void main();
