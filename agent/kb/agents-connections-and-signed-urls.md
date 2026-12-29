# ElevenAgents Connections: Signed URLs, WebRTC & WebSocket

Official Docs: https://elevenlabs.io/docs/eleven-agents/customization/authentication

## Common Symptoms
- Session disconnects immediately (`1006` / `1008`)
- `Signed URL expired` or invalid conversation token errors
- Microphone permission denied, silent audio, or echo in browser
- Works in Dashboard preview, fails in custom web app

## Quick Triage Checks
1. **Signed URL TTL:** Signed WebSocket URLs expire after **15 minutes**. Always mint a fresh signed URL right when the user clicks Connect — never cache it across sessions.
2. **WebRTC vs WebSocket:** Prefer **WebRTC** (via server-minted `conversationToken`) for production voice because it offers built-in echo cancellation and better resilience over lossy networks. Use **WebSocket** (`signedUrl`) for text-only chat (`textOnly: true`) or as a fallback when corporate firewalls block UDP.
3. **Allowlist / Auth toggle:** If authentication is enabled on the agent, direct client connections using only `agentId` are rejected; pass `signedUrl` (`connectionType: "websocket"`) or `conversationToken` (`connectionType: "webrtc"`).
4. **Browser permissions & track release:** Ensure `getUserMedia({ audio: true })` runs inside a user gesture handler and release probe tracks (`track.stop()`) before calling `startSession` so the SDK acquires the mic cleanly.
5. **CORS & firewall diagnostics:** Confirm your backend `/api/session/*` routes allow the frontend origin and check DevTools Network/Console for blocked ICE/STUN candidates (`chrome://webrtc-internals`) or WebSocket close codes (`1006` abnormal closure, `1008` policy/auth violation).

## Diagnostic Snippets

### JavaScript / TypeScript (Node.js & Browser)
```typescript
// Server-side: mint either a WebSocket signed URL or a WebRTC conversation token
import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";

const client = new ElevenLabsClient({ apiKey: process.env.ELEVENLABS_API_KEY });

export async function createSessionCredentials(
  agentId: string,
  transport: "webrtc" | "websocket",
) {
  if (transport === "webrtc") {
    const { token } = await client.conversationalAi.conversations.getWebrtcToken({ agentId });
    return { conversationToken: token, connectionType: "webrtc" as const };
  }
  const { signedUrl } = await client.conversationalAi.conversations.getSignedUrl({ agentId });
  return { signedUrl, connectionType: "websocket" as const };
}
```

### Python
```python
import os
import requests

AGENT_ID = os.environ["ELEVENLABS_AGENT_ID"]
HEADERS = {"xi-api-key": os.environ["ELEVENLABS_API_KEY"]}

# Mint a signed WebSocket URL (15-min TTL)
ws_res = requests.get(
    "https://api.elevenlabs.io/v1/convai/conversation/get-signed-url",
    params={"agent_id": AGENT_ID},
    headers=HEADERS,
    timeout=10,
)
ws_res.raise_for_status()
signed_url = ws_res.json()["signed_url"]

# Mint a WebRTC conversation token
rtc_res = requests.get(
    "https://api.elevenlabs.io/v1/convai/conversation/token",
    params={"agent_id": AGENT_ID},
    headers=HEADERS,
    timeout=10,
)
rtc_res.raise_for_status()
conversation_token = rtc_res.json()["token"]
```

## Escalation Diagnostics Checklist
- `conversation_id`, `agent_id`, and transport mode (`webrtc` vs `websocket` vs `textOnly`)
- Exact WebSocket close code (`1006`, `1008`) or WebRTC ICE connection state
- SDK package and version (`@elevenlabs/react`, `@elevenlabs/client`, `@elevenlabs/elevenlabs-js`)
- Browser name/version, OS, and whether a corporate VPN/proxy blocks UDP
- Timestamp (UTC) and whether a fresh token/URL was minted immediately before connecting
