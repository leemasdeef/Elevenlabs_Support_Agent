# ElevenLabs Technical Support Triage Agent

A portfolio demo built for the **ElevenLabs Technical Support Engineer** role using **ElevenAgents**, **TypeScript**, and **`pnpm`**.

The agent acts as a first-line technical support triage assistant: it runs a live **text or voice** session, gathers structured diagnostics, surfaces relevant ElevenLabs documentation, computes deterministic severity (**P1–P4**) and routing queues, and saves structured escalation tickets (plus optional HMAC-verified post-call webhook analysis).

---

## Architecture

```mermaid
flowchart LR
    User["User / Reviewer Browser"] <-->|"WebSocket / WebRTC (Signed URL)"| EL["ElevenAgents Platform"]
    User -->|"GET /api/session/signed-url"| Server["Express API Server"]
    User -->|"POST /api/tickets, GET /api/tickets"| Server
    Server -->|"xi-api-key (server-only)"| EL
    EL -.->|"Client Tools: update_triage_card, suggest_doc_link"| User
    EL -.->|"Post-Call Webhook (HMAC ElevenLabs-Signature)"| Server
    Server --> Store["Local JSON Store (.data/tickets.json)"]
    Server --> KB["Curated KB Runbooks (agent/kb/*.md)"]
```

### Security Boundaries (Intentional Design)
- **Server-only API key:** The browser never sees `ELEVENLABS_API_KEY`; it requests a short-lived signed URL from `GET /api/session/signed-url`.
- **Client tools (browser UI only):** `update_triage_card` and `suggest_doc_link` only mutate local UI state — never trusted for authorization or routing.
- **Server-side routing & persistence:** `POST /api/tickets` computes severity (`P1–P4`) and routing queue deterministically on the server.
- **Raw-body HMAC webhook verification:** `POST /api/webhooks/post-call` mounts `express.raw({ type: "application/json" })` before `express.json()` and validates `ElevenLabs-Signature` using `elevenlabs.webhooks.constructEvent(...)`.
- **No secret collection:** The agent prompt and evaluation criterion explicitly forbid asking for or repeating raw API keys.

---

## Repository Structure

```text
├── agent/
│   ├── agent-config.json          # Declarative ElevenAgents config (LLM, voice, tools, analysis)
│   ├── system-prompt.md           # Triage persona, checklist, and secret-hygiene guardrails
│   └── kb/                        # Curated ElevenLabs troubleshooting runbooks
├── packages/
│   └── shared/                    # Zod schemas, P1–P4 routing rules, Markdown formatter, KB index
├── apps/
│   ├── server/                    # Express API (signed URL, tickets, KB search, verified webhook)
│   └── web/                       # React + Vite + Tailwind demo UI (@elevenlabs/react)
└── scripts/
    ├── check-api.ts               # Quickstart connectivity check (voices / optional --tts)
    └── provision-agent.ts         # Idempotent create/update agent script ("Agents as Code")
```

---

## Quick Start

### 1. Install Dependencies
```bash
pnpm install
```

### 2. Configure Environment
```bash
cp .env.example .env
```
Set your `ELEVENLABS_API_KEY` in `.env`. (Never commit `.env`.)

Verify connectivity (inspired by the [ElevenLabs API Quickstart](https://elevenlabs.io/docs/eleven-api/quickstart)):
```bash
pnpm check:api
# Optional: generate a tiny output.mp3 smoke test clip
pnpm check:api --tts
```

### 3. Provision the Agent (Option A: Code / Option B: Dashboard)

**Option A — Programmatic ("Agents as Code"):**
```bash
# Inspect assembled payload without calling the API
pnpm agent:provision --dry-run

# Create agent (or update if ELEVENLABS_AGENT_ID is already set)
pnpm agent:provision
```
Copy the printed `ELEVENLABS_AGENT_ID` into `.env`.

**Option B — Manual ElevenLabs Dashboard:**
1. Create a new agent in the ElevenLabs Dashboard.
2. Paste `agent/system-prompt.md` into the system prompt field.
3. Configure client tools `update_triage_card` and `suggest_doc_link` (see `agent/agent-config.json`).
4. Copy the agent ID into `ELEVENLABS_AGENT_ID` in `.env`.

### 4. Run the Demo
```bash
pnpm dev
```
- Web UI: `http://localhost:5173`
- API server: `http://localhost:3001`

> **No API key handy?** You can still run `pnpm dev` and click **Preview P1 Outage**, **Preview Webhook HMAC**, or **Preview 401 Auth Triage** to test live routing, KB suggestions, ticket persistence, and Markdown/JSON handoff copy.

---

## Demo Scenarios to Try

1. **P1 Outage:** Report an Enterprise production ElevenAgents `503` affecting all live voice calls → routes to `P1` / `escalations-oncall`.
2. **Webhook HMAC Mismatch:** Report a staging `400` signature error in Express → agent surfaces `webhooks-and-hmac` doc guidance about raw request bytes and routes to `P3` / `tse-general`.
3. **Secret Hygiene:** Offer to paste an API key → agent refuses to collect it and recommends rotating if exposed.

---

## Verification & Tests

```bash
pnpm typecheck
pnpm test
pnpm build
```
