# Post-Call Webhooks & HMAC Signature Verification

Official Docs: https://elevenlabs.io/docs/eleven-agents/workflows/post-call-webhooks

## Common Symptoms
- Webhook handler returns `400 Bad Request` / `Signature verification failed`
- Duplicate webhook deliveries or retries
- Missing `post_call_transcription` events

## Quick Triage Checks
1. **Raw request body:** HMAC verification runs over the exact raw request bytes. In Express, mount `express.raw({ type: "application/json" })` on the webhook route **before** `express.json()`. Re-serializing `JSON.stringify(req.body)` breaks the signature.
2. **Header & secret:** Read the `ElevenLabs-Signature` header (lowercase `req.headers["elevenlabs-signature"]` in Node) and verify against the matching endpoint's signing secret (`ELEVENLABS_WEBHOOK_SECRET`).
3. **Use the SDK helper:** Prefer `elevenlabs.webhooks.constructEvent(rawBodyString, signatureHeader, secret)` rather than hand-rolling HMAC comparison.
4. **Return 200 promptly:** Acknowledge with HTTP `200` quickly; offload heavy database/CRM syncs asynchronously to avoid timeout retries.
5. **Diagnostics to gather:** Event type (`post_call_transcription`, `post_call_audio`, `call_initiation_failure`), HTTP status returned, framework/middleware stack, and whether a proxy alters body whitespace.
