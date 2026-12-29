# API Authentication, 401/403 & 429 Rate Limits

Official Docs: https://elevenlabs.io/docs/eleven-api/quickstart

## Common Symptoms
- `401 Unauthorized` / `invalid_api_key`
- `403 Forbidden` / missing permission scope
- `429 Too Many Requests` / concurrency limit reached

## Quick Triage Checks
1. **Header name:** Confirm requests send `xi-api-key` (REST) or use the official SDK (`ELEVENLABS_API_KEY`). Do not use `Authorization: Bearer` unless explicitly required by a specific OAuth/JWT endpoint.
2. **Scoped API keys:** Check whether the key has the specific endpoint permission enabled (e.g., `Agents: Write`, `Conversational AI`, `Text to Speech`).
3. **Never ship keys to clients:** Browser apps must fetch a short-lived signed URL or conversation token from a backend route.
4. **429 / Concurrency:** Distinguish between credit exhaustion vs. concurrent request limits on the customer's plan tier. Recommend exponential backoff with jitter and request queuing.
5. **Key hygiene:** Never ask the user to paste their API key into chat. If a key was pasted in logs or tickets, advise rotating it immediately.
