# Post-Call Webhooks & HMAC Signature Verification

Official Docs: https://elevenlabs.io/docs/eleven-agents/workflows/post-call-webhooks

## Common Symptoms
- Webhook handler returns `400 Bad Request` / `Signature verification failed`
- Duplicate webhook deliveries or retries
- Missing `post_call_transcription` or `call_initiation_failure` events

## Quick Triage Checks
1. **Raw request body:** HMAC verification runs over the exact raw request bytes. In Express, mount `express.raw({ type: "application/json" })` on the webhook route **before** `express.json()`. Re-serializing `JSON.stringify(req.body)` breaks the signature.
2. **Header & secret:** Read the `ElevenLabs-Signature` header (lowercase `req.headers["elevenlabs-signature"]` in Node) and verify against the matching endpoint's signing secret (`ELEVENLABS_WEBHOOK_SECRET`).
3. **Timestamp tolerance:** The header format is `t=<unix_seconds>,v0=<hex_hmac_sha256>`. Clock skew or delayed replay testing outside the tolerance window causes verification failure.
4. **Use the SDK helper:** Prefer `elevenlabs.webhooks.constructEvent(rawBodyString, signatureHeader, secret)` rather than hand-rolling HMAC comparison.
5. **Return 200 promptly:** Acknowledge with HTTP `200` quickly; offload heavy database/CRM syncs asynchronously to avoid timeout retries.

## Diagnostic Snippets

### JavaScript / TypeScript (Express)
```typescript
import express from "express";
import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";

const app = express();
const client = new ElevenLabsClient({ apiKey: process.env.ELEVENLABS_API_KEY });

// Mount express.raw() BEFORE global express.json() so raw bytes stay intact
app.post(
  "/api/webhooks/post-call",
  express.raw({ type: "application/json" }),
  async (req, res) => {
    const signature = req.header("ElevenLabs-Signature");
    const rawBody = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
    if (!signature || !rawBody) {
      return res.status(400).json({ error: "Missing signature or raw body" });
    }
    try {
      const event = await client.webhooks.constructEvent(
        rawBody,
        signature,
        process.env.ELEVENLABS_WEBHOOK_SECRET!,
      );
      // Queue heavy processing asynchronously; return 200 fast
      return res.status(200).json({ received: true, type: event.type });
    } catch {
      return res.status(400).json({ error: "Invalid webhook signature" });
    }
  },
);

app.use(express.json());
```

### Python (Manual HMAC-SHA256 Check)
```python
import hashlib
import hmac
import time

def verify_elevenlabs_signature(raw_body: bytes, header: str, secret: str, tolerance_sec: int = 1800) -> bool:
    parts = dict(item.split("=", 1) for item in header.split(",") if "=" in item)
    timestamp = parts.get("t", "")
    received_sig = parts.get("v0", "")
    if not timestamp.isdigit() or not received_sig:
        return False
    if abs(time.time() - int(timestamp)) > tolerance_sec:
        return False

    signed_payload = f"{timestamp}.".encode("utf-8") + raw_body
    expected_sig = hmac.new(secret.encode("utf-8"), signed_payload, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected_sig, received_sig)
```

## Escalation Diagnostics Checklist
- Event type (`post_call_transcription`, `post_call_audio`, `call_initiation_failure`) and `conversation_id`
- HTTP status returned by the customer's webhook endpoint and response latency (ms)
- Framework and middleware ordering (e.g., Express, Next.js API route, FastAPI, Cloudflare Worker)
- Whether a reverse proxy/API gateway modifies whitespace, content-encoding, or strips `ElevenLabs-Signature`
- Server clock offset (NTP sync status) and timestamp (UTC) of a failing delivery
