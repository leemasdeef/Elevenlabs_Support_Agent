# TSE Support Triage Agent

A full-stack portfolio demo engineered for  **TSE** roles using **ElevenAgents**, **TypeScript**, **React**, **Express**, and **`pnpm`**.

> **Video Walkthrough:** [Watch the Loom demo walkthrough](https://www.loom.com/share/01b5fe645690498bba18f955927fbdf0) — covers live/preview triage, client tools, deterministic P1–P4 routing, secret redaction, JS/Python runbooks, the HMAC-SHA256 Webhook Lab, and TSE Product-Gap Insights.

[![Watch the Loom demo walkthrough](https://cdn.loom.com/sessions/thumbnails/01b5fe645690498bba18f955927fbdf0-308e150bac9c4e3d-full-play.gif)](https://www.loom.com/share/01b5fe645690498bba18f955927fbdf0)

The application acts as a production-minded first-line technical support triage console: it runs live **Text, Voice WebRTC, or Voice WebSocket** sessions via ElevenAgents, validates client-tool updates against strict schemas, scrubs secrets across browser and server boundaries, computes deterministic **P1–P4** severity and queue routing, persists tickets with HMAC-verified post-call webhook enrichment, surfaces curated JS/TS & Python troubleshooting runbooks, and clusters recurring ticket patterns into an **Engineering & Product Gap Digest**.

> **Zero-Credit Reviewer Friendly:** Everything except live ElevenAgents audio/chat works completely offline with **zero API key required** — including preview scenarios, secret redaction, runbook viewing, the HMAC-SHA256 Webhook Lab, and the TSE Insights & Product-Gap Digest.

---

## Role Alignment Matrix

| ElevenLabs JD Requirement | Concrete Implementation in This Repo |
| --- | --- |
| **End-to-end Enterprise technical triage** | Deterministic P1–P4 severity & queue policy (`escalations-oncall`, `tse-realtime-api`, `tse-general`, `support-l1`) enforced server-side in [`packages/shared/src/routing.ts`](packages/shared/src/routing.ts), surfaced live in [`TriageCard.tsx`](apps/web/src/components/TriageCard.tsx) with override warnings when agent suggestions disagree with policy. |
| **ElevenAgents WebRTC/WebSocket, Telephony/SIP & LLM orchestration** | 3-mode transport selector (`Text`, `Voice · WebRTC`, `Voice · WS`) in [`AgentPanel.tsx`](apps/web/src/components/AgentPanel.tsx) backed by `/api/session/webrtc-token` & `/api/session/signed-url` in [`session.ts`](apps/server/src/routes/session.ts), plus declarative agent config in [`agent/agent-config.json`](agent/agent-config.json) and dedicated runbooks for [Telephony/SIP](agent/kb/telephony-twilio-and-sip.md) and [LLM Orchestration & Tools](agent/kb/llm-orchestration-and-tools.md). |
| **JS/TS & Python troubleshooting** | All 6 curated runbooks in [`agent/kb/`](agent/kb/) ship copyable **JavaScript/TypeScript** and **Python** diagnostic snippets rendered safely inside [`RunbookModal.tsx`](apps/web/src/components/RunbookModal.tsx) (no `dangerouslySetInnerHTML`). |
| **Customer-facing technical documentation** | Full-text KB excerpt search (`GET /api/kb/search`) + runbook viewer (`GET /api/kb/:id`) in [`kb.ts`](apps/server/src/routes/kb.ts), indexed from [`packages/shared/src/kb.ts`](packages/shared/src/kb.ts), and synced programmatically via `pnpm agent:provision --sync-kb`. |
| **Surfacing ticket patterns & product gaps to Engineering/Product** | Deterministic clustering over `(productArea, issueCategory)` in [`packages/shared/src/insights.ts`](packages/shared/src/insights.ts), exposed at `GET /api/tickets/insights`, and rendered with one-click Markdown export (**Copy Engineering Gap Digest**) in [`TicketQueueDrawer.tsx`](apps/web/src/components/TicketQueueDrawer.tsx). |
| **Webhook reliability & security hygiene** | Raw-body HMAC-SHA256 verification (`ElevenLabs-Signature`) via `constructEvent` in [`webhooks.ts`](apps/server/src/routes/webhooks.ts), paired with a dev-gated interactive **Webhook Lab** ([`WebhookWorkbenchModal.tsx`](apps/web/src/components/WebhookWorkbenchModal.tsx)) supporting fault injection (`tamperBody`, `wrongSecret`, `expiredTimestamp`). |

---

## Architecture

```mermaid
flowchart LR
    Browser["Reviewer / TSE Browser (React + Vite)"]
    EL["ElevenAgents Platform"]
    Server["Express API Server"]
    Store["Atomic JSON Store (.data/tickets.json)"]
    KB["6 Curated KB Runbooks (agent/kb/*.md)"]
    CLI["Provision CLI (agent:provision --sync-kb)"]

    Browser <-->|"WebRTC Token / Signed URL (WS)"| EL
    Browser -->|"GET /api/session/webrtc-token or /signed-url"| Server
    Browser -->|"POST/GET/PATCH/DELETE /api/tickets & /insights"| Server
    Browser -->|"GET /api/kb/search & /api/kb/:id"| Server
    Browser -->|"POST /api/diagnostics/simulate-webhook (dev-gated)"| Server

    Server -->|"xi-api-key (server-only)"| EL
    EL -.->|"Client Tools: update_triage_card, suggest_doc_link"| Browser
    EL -.->|"Post-Call Webhook (raw body + ElevenLabs-Signature)"| Server

    Server --> Store
    Server --> KB
    CLI -->|"Dry-run validation / KB sync"| KB
    CLI -->|"Optional live agent + KB attach"| EL
```

---

## 2-Minute Offline Demo Walkthrough (Zero API Credits)

No `ELEVENLABS_API_KEY` is needed. Start both apps locally:

```bash
pnpm install
pnpm dev
```

Open `http://localhost:5173` (API runs on `http://localhost:3001`) and walk through these 5 capabilities:

1. **Preview P1 Outage & Deterministic Routing**
   - Click **Preview P1 Outage** in the triage console.
   - Observe simulated client-tool chips (`update_triage_card`, `suggest_doc_link`), automatic card updates (`P1`, `escalations-oncall`, `conv_demo_p1_outage`), and the suggested runbook card.
   - Click **Submit Escalation Ticket** — the header badge increments to `Tickets (1)` and saves the record to `.data/tickets.json`.
2. **Defense-in-Depth Secret Redaction**
   - **Draft warning & clipboard scrubbing:** Paste a fake key like `sk_1234567890abcdef1234` or `whsec_example_secret_123` into the ticket summary. An alert banner warns you immediately; copying **MD**/**JSON** scrubs the payload automatically.
   - **Server-side scrubbing:** Submit the ticket and open **Tickets (1)** — the stored record replaces the secret with `[REDACTED_API_KEY]` / `[REDACTED_WEBHOOK_SECRET]` and displays the `secretsRedacted` shield badge.
   - **Chat guard (live sessions):** During an active session, raw keys typed in the chat input block normal **Send** and offer **Redact & Send**.
3. **In-App Runbook Viewer (Telephony SIP / Twilio Snippets)**
   - In **Doc Suggestions**, search `twilio ulaw sip` and click **Read Runbook**.
   - Inspect real matched excerpts and the full Markdown runbook rendered safely inside the modal, with one-click **Copy** buttons for both **JavaScript / TypeScript** and **Python** snippets (including `ulaw_8000` audio format checks and SIP `call_initiation_failure` codes).
4. **Signed Webhook Lab (Tampered `400` vs. Valid `200`)**
   - Click **Webhook Lab** in the header (prefilled with `conv_demo_p1_outage`).
   - Check **Tamper raw body** and click **Send Signed Webhook** → observe **`400 Rejected`**, proving the server verifies exact raw bytes via HMAC-SHA256 before JSON parsing.
   - Uncheck **Tamper raw body** and send again (also try **Wrong secret** or **Expired timestamp (35m)**) → observe **`200 Verified`** and `Enriched TSE-...`. Reopen **Tickets (1)** to see the attached `postCallAnalysis` and evaluation pills.
5. **TSE Insights & Engineering Gap Digest**
   - Inside **Tickets**, switch to the **TSE Insights & Product Gaps** tab.
   - Review Executive Snapshot metrics, Product Area & Top Error Code breakdowns, and prioritized Product Gap clusters (any P1 incident or recurring `(productArea, issueCategory)` with count ≥ 2).
   - Click **Copy Engineering Gap Digest** for a formatted Markdown brief ready for Engineering/Product triage.

---

## Live ElevenAgents Setup & Free-Plan Credit Tips

### 1. Configure Environment
```bash
cp .env.example .env
```
Set `ELEVENLABS_API_KEY` (and optionally `ELEVENLABS_WEBHOOK_SECRET`) in `.env`. Never commit `.env`.

> **Free-plan tip:** The UI defaults to **Text** mode (`textOnly: true`) so you can test live triage, tool calls, and routing while conserving voice minutes. Switch to **Voice · WebRTC** (recommended for echo cancellation/resilience) or **Voice · WS** (firewall fallback) only when testing audio.

### 2. Validate & Provision ("Agents as Code")
```bash
# Offline validation — zero API calls (checks tool schemas & KB_DOC_INDEX parity)
pnpm agent:provision --dry-run
pnpm agent:provision --dry-run --sync-kb

# Live provisioning (creates agent or updates existing ELEVENLABS_AGENT_ID)
# --sync-kb uploads agent/kb/*.md to ElevenLabs KB and attaches them to the prompt
pnpm agent:provision --sync-kb
```
Copy the printed `ELEVENLABS_AGENT_ID` into `.env`, then run `pnpm dev`.

---

## Curated Knowledge Base (`agent/kb/`)

| Runbook ID | Focus Area |
| --- | --- |
| `auth-and-rate-limits` | `xi-api-key` headers, scoped keys, `401`/`403`, concurrency & `429` backoff |
| `agents-connections-and-signed-urls` | Signed URL 15m TTL, WebRTC vs. WebSocket disconnects (`1006`/`1008`), `textOnly` mode |
| `webhooks-and-hmac` | Raw-body `constructEvent` HMAC-SHA256 verification, retries & `400` mismatches |
| `tts-latency-and-formats` | Streaming TTFB tuning, low-latency models, `mp3`/`pcm`/`ulaw` output formats |
| `telephony-twilio-and-sip` | Twilio Media Streams, SIP TLS/SRTP trunks, `ulaw_8000` mismatch, `call_initiation_failure` |
| `llm-orchestration-and-tools` | Custom LLM SSE streaming, tool JSON schemas, turn-taking, dynamic variables & RAG |

---

## Security Boundaries & Production Tradeoffs

| Boundary | Current Implementation | Production Evolution |
| --- | --- | --- |
| **API key isolation** | `ELEVENLABS_API_KEY` stays strictly server-side; browsers receive short-lived WebRTC tokens or signed URLs via `/api/session/*`. | Add per-user authN/authZ (SSO/JWT) and tenant-scoped agent routing. |
| **Secret redaction** | Multi-layer scrubbing (`xi-api-key`, `Bearer`, `sk_`, `whsec_`) in chat input guard, draft clipboard exports, and server `POST`/`PATCH` ticket handlers. | Add centralized log redaction middleware and DLP scanning on webhook transcript payloads. |
| **Webhook authenticity** | `express.raw({ type: "application/json", limit: "2mb" })` mounted **before** `express.json()`, verified via `elevenlabs.webhooks.constructEvent(...)`. Fails closed with `503` if no secret is configured in production. | Add idempotency keys / replay cache on event IDs and asynchronous queue processing (SQS/BullMQ) before heavy work. |
| **Dev-gated simulator** | `/api/diagnostics/simulate-webhook` defaults to **disabled (`403`)** when `NODE_ENV=production` (verified in CI smoke check). | Restrict diagnostic tooling to staging/VPN behind admin RBAC. |
| **CORS & rate limiting** | Explicit origin allowlist (`CORS_ORIGINS`) and per-IP sliding-window headers (`X-RateLimit-*`, `Retry-After`) in [`rate-limit.ts`](apps/server/src/rate-limit.ts). | Back rate limiting with Redis / API gateway so limits hold across multiple instances. |
| **Ticket persistence** | Atomic temp-file + `renameSync` JSON store (`.data/tickets.json`) with corrupt-file timestamped backup and bounded `pendingAnalyses` buffer (max `200`) in [`tickets-store.ts`](apps/server/src/tickets-store.ts). | Replace with Postgres/SQLite using transactional migrations, optimistic concurrency, and indexed full-text search. |

---

## Repository Structure

```text
├── .github/workflows/ci.yml       # Offline CI: typecheck, test, build, dist audit, dry-run & prod smoke check
├── agent/
│   ├── agent-config.json          # Declarative ElevenAgents config (tools, analysis, evaluations)
│   ├── system-prompt.md           # Triage persona, diagnostic checklist & secret-hygiene guardrails
│   └── kb/                        # 6 curated Markdown runbooks (JS/TS + Python snippets)
├── packages/
│   └── shared/                    # Zod schemas, P1–P4 routing, redaction, insights engine & KB index
├── apps/
│   ├── server/                    # Express API (session tokens, tickets CRUD/insights, KB, raw-body webhooks)
│   └── web/                       # React + Vite + Tailwind UI (@elevenlabs/react)
└── scripts/
    ├── check-api.ts               # Optional live connectivity check (voices / --tts)
    ├── check-doc-links.ts         # Optional live KB Official Docs link verifier (HTML + .md)
    └── provision-agent.ts         # Idempotent agent provisioner with schema validation & --sync-kb
```

---

## Verification & CI Commands

All core verification runs **100% offline with zero live ElevenLabs API calls** (mirrored in [`.github/workflows/ci.yml`](.github/workflows/ci.yml)):

```bash
pnpm typecheck
pnpm test
pnpm build
pnpm agent:provision --dry-run
pnpm agent:provision --dry-run --sync-kb
```

To verify live public ElevenLabs Official Docs URLs (uses 0 API credits, no API key required):

```bash
pnpm check:docs
VERIFY_DOC_LINKS=1 pnpm test
```

CI additionally verifies:
- Zero compiled `*.test.*` artifacts inside `packages/shared/dist` and `apps/server/dist`.
- Compiled production server (`NODE_ENV=production`) serves `/api/health` (`200`), blocks `/api/diagnostics/simulate-webhook` (`403`), and fails closed on `/api/webhooks/post-call` without a webhook secret (`503`).
