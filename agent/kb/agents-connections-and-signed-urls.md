# ElevenAgents Connections: Signed URLs, WebRTC & WebSocket

Official Docs: https://elevenlabs.io/docs/eleven-agents/guides/authenticate-users

## Common Symptoms
- Session disconnects immediately (`1006` / `1008`)
- `Signed URL expired` errors
- Microphone permission denied or silent audio in browser
- Works in Dashboard preview, fails in custom web app

## Quick Triage Checks
1. **Signed URL TTL:** Signed WebSocket URLs expire after **15 minutes**. Always mint a fresh signed URL right when the user clicks Connect — never cache it across sessions.
2. **WebRTC vs WebSocket:** Prefer **WebRTC** for production voice (better echo cancellation and resilience on unstable networks). For text-only chat widgets, pass `textOnly: true` and avoid requesting mic permissions.
3. **Allowlist / Auth toggle:** If authentication is enabled on the agent, direct client connections using only `agentId` are rejected; pass `signedUrl` (or a conversation token for WebRTC).
4. **Browser permissions & autoplay:** Ensure `getUserMedia({ audio: true })` runs inside a user gesture handler and inspect browser DevTools console for blocked autoplay or CORS errors.
5. **Diagnostics to gather for escalation:** `conversation_id`, transport mode, SDK package/version (`@elevenlabs/react`, `@elevenlabs/client`), browser + OS, and exact close code.
