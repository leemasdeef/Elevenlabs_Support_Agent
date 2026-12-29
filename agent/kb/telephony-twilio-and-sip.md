# Telephony: Twilio Media Streams & SIP Trunking

Official Docs: https://elevenlabs.io/docs/eleven-agents/phone-numbers/sip-trunking

## Common Symptoms
- `call_initiation_failure` webhook events with `busy_or_no_answer`, `sip_error`, or immediate hangup
- SIP signaling errors: `403 Forbidden`, `486 Busy Here`, `503 Service Unavailable`, or `408 Request Timeout`
- One-way audio, garbled/chipmunk voices, or static on Twilio Media Streams
- DTMF keypresses ignored or warm/cold call transfers failing to bridge

## Quick Triage Checks
1. **SIP Transport & Media Encryption:** Verify your SIP trunk uses **TLS** for signaling (port `5061`) and **SRTP** for media when required by your provider. Confirm firewall/ACL rules allow ElevenLabs SIP & RTP IP ranges and that inbound/outbound trunk credentials match.
2. **Caller ID & SIP Headers:** Check `From` / `P-Asserted-Identity` formatting (`E.164`, e.g., `+14155550199`). Many carriers reject outbound INVITEs with `403 Forbidden` if the caller ID is unverified or missing a valid domain.
3. **Audio Format Mismatch (`ulaw_8000`):** Telephony/Twilio Media Streams strictly expect **8 kHz mu-law (`ulaw_8000`)** base64-encoded payloads. Sending `pcm_16000`, `pcm_24000`, or `mp3_*` produces garbled/slow audio or immediate stream disconnect.
4. **Twilio Media Streams Handshake:** Confirm your TwiML `<Connect><Stream url="wss://..." /></Connect>` uses TLS (`wss://`), responds within Twilio's timeout, and forwards `media.payload` and `mark` events without buffering.
5. **DTMF & Call Transfers:** Ensure out-of-band **RFC 2833** (`telephone-event`) DTMF is negotiated on your trunk. For warm/cold transfers, verify the carrier permits `SIP REFER` (or configure an alternate TwiML/REST redirect flow) and check `transfer_to_number` target formatting in E.164.
6. **Diagnose `call_initiation_failure`:** Inspect post-call webhooks (`type: "call_initiation_failure"`) and correlate `failure_reason` with your carrier's SIP response code:
   - `403` → Auth, IP allowlist, or unverified caller ID.
   - `486` / `busy_or_no_answer` → Destination busy, voicemail rejection, or carrier loop.
   - `503` → Trunk capacity exhausted, routing outage, or codec mismatch.

## Diagnostic Snippets

### JavaScript / TypeScript (Node.js)
```javascript
// Verify Twilio Media Streams frame format & detect non-ulaw_8000 mismatches
export function inspectTwilioMediaFrame(rawJson) {
  const msg = JSON.parse(rawJson);

  if (msg.event === "start") {
    const { encoding, sampleRate, channels } = msg.start?.mediaFormat ?? {};
    const isValid = encoding === "audio/x-mulaw" && Number(sampleRate) === 8000;
    return { ok: isValid, event: "start", encoding, sampleRate, channels };
  }

  if (msg.event === "media") {
    const bytes = Buffer.from(msg.media?.payload ?? "", "base64");
    // 20ms of 8kHz 8-bit mu-law audio is exactly 160 bytes
    return { ok: bytes.length === 160, event: "media", byteLength: bytes.length };
  }

  return { ok: true, event: msg.event };
}

// Classify call_initiation_failure webhook events
export function classifyCallFailure(event) {
  if (event?.type !== "call_initiation_failure") return null;
  const reason = String(event.data?.failure_reason ?? "unknown");
  const hintMap = {
    busy_or_no_answer: "Check destination reachability or carrier retry policy.",
    403: "Verify SIP credentials, IP allowlist, and E.164 caller ID.",
    486: "Callee busy; consider backoff or voicemail fallback.",
    503: "Check trunk concurrency caps and upstream carrier status.",
  };
  return { conversationId: event.data?.conversation_id, reason, hint: hintMap[reason] ?? "Inspect SIP INVITE/BYE trace." };
}
```

### Python
```python
import base64
import json

def inspect_twilio_media_frame(raw_json: str) -> dict:
    """Validate Twilio Media Streams frames expect 8kHz mu-law (160 bytes / 20ms)."""
    msg = json.loads(raw_json)
    event = msg.get("event")

    if event == "start":
        fmt = (msg.get("start") or {}).get("mediaFormat") or {}
        encoding = fmt.get("encoding")
        sample_rate = int(fmt.get("sampleRate", 0))
        return {
            "ok": encoding == "audio/x-mulaw" and sample_rate == 8000,
            "encoding": encoding,
            "sample_rate": sample_rate,
        }

    if event == "media":
        payload = (msg.get("media") or {}).get("payload", "")
        raw_audio = base64.b64decode(payload)
        return {"ok": len(raw_audio) == 160, "byte_length": len(raw_audio)}

    return {"ok": True, "event": event}

def classify_sip_status(status_code: int) -> str:
    hints = {
        403: "Check SIP auth, TLS/SRTP settings, IP allowlist, and caller ID.",
        486: "Destination busy (486 Busy Here).",
        488: "Codec mismatch — confirm PCMU (ulaw_8000) is enabled.",
        503: "Carrier unavailable or trunk concurrency exceeded.",
    }
    return hints.get(status_code, f"Inspect SIP ladder trace for status {status_code}.")
```

## Escalation Diagnostics Checklist
- `conversation_id` and `call_sid` (Twilio) or SIP `Call-ID`
- Direction (`inbound` vs `outbound`), destination country/prefix, and E.164 caller ID
- Exact `failure_reason` from `call_initiation_failure` webhook and raw SIP status code (`403` / `486` / `488` / `503`)
- Trunk transport settings (`TLS`/`SRTP`, port, IP allowlist) and negotiated codec (`PCMU` / `ulaw_8000`)
- Whether DTMF (`RFC 2833`) or `SIP REFER` transfer is involved and exact timestamp (UTC)
