# API Authentication, 401/403 & 429 Rate Limits

Official Docs: https://elevenlabs.io/docs/api-reference/authentication

## Common Symptoms
- `401 Unauthorized` / `invalid_api_key`
- `403 Forbidden` / missing permission scope
- `429 Too Many Requests` / concurrency limit reached

## Quick Triage Checks
1. **Header name:** Confirm requests send `xi-api-key` (REST) or use the official SDK (`ELEVENLABS_API_KEY`). Do not use `Authorization: Bearer` unless explicitly required by a specific OAuth/JWT endpoint.
2. **Scoped API keys:** Check whether the key has the specific endpoint permission enabled (e.g., `Agents: Write`, `Conversational AI`, `Text to Speech`).
3. **Never ship keys to clients:** Browser apps must fetch a short-lived signed URL or WebRTC conversation token from a backend route.
4. **429 / Concurrency:** Distinguish between credit exhaustion vs. concurrent request limits on the customer's plan tier. Apply bounded exponential backoff with jitter and inspect `retry-after` headers.
5. **Key hygiene:** Never ask the user to paste their API key into chat. If a key was pasted in logs or tickets, advise rotating it immediately.

## Diagnostic Snippets

### JavaScript / TypeScript (Node.js)
```javascript
// Safe retry wrapper with exponential backoff + jitter for 429 / transient 5xx
export async function fetchWithBackoff(url, options, maxAttempts = 4) {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const res = await fetch(url, options);
    if (res.ok) return res;

    if (res.status === 401 || res.status === 403) {
      throw new Error(`Auth/scope error (${res.status}): check xi-api-key and permissions.`);
    }
    if ((res.status === 429 || res.status >= 500) && attempt < maxAttempts - 1) {
      const retryAfter = Number(res.headers.get("retry-after"));
      const delayMs = Number.isFinite(retryAfter) && retryAfter > 0
        ? retryAfter * 1000
        : Math.min(8000, 300 * 2 ** attempt) + Math.floor(Math.random() * 200);
      await new Promise((r) => setTimeout(r, delayMs));
      continue;
    }
    throw new Error(`Request failed (${res.status}): ${await res.text()}`);
  }
}
```

### Python
```python
import random
import time
import requests

def request_with_backoff(method: str, url: str, api_key: str, max_attempts: int = 4, **kwargs):
    headers = {**(kwargs.pop("headers", {})), "xi-api-key": api_key}
    for attempt in range(max_attempts):
        res = requests.request(method, url, headers=headers, timeout=15, **kwargs)
        if res.ok:
            return res
        if res.status_code in (401, 403):
            raise RuntimeError(f"Auth/scope error ({res.status_code}): check xi-api-key scopes.")
        if (res.status_code == 429 or res.status_code >= 500) and attempt < max_attempts - 1:
            retry_after = res.headers.get("retry-after")
            delay = float(retry_after) if retry_after and retry_after.isdigit() else min(8.0, 0.3 * (2 ** attempt)) + random.uniform(0, 0.2)
            time.sleep(delay)
            continue
        res.raise_for_status()
```

### cURL (Zero-Cost Auth Check)
```bash
# Confirm HTTP status without exposing the key in shell history
curl -sS -o /dev/null -w "%{http_code}\n" \
  -H "xi-api-key: $ELEVENLABS_API_KEY" \
  https://api.elevenlabs.io/v1/user
```

## Escalation Diagnostics Checklist
- HTTP status code (`401`, `403`, `429`) and exact error body (`detail.status`, `detail.message`)
- Affected endpoint path and method (without including the raw API key)
- Whether the API key is scoped and which permissions are enabled
- Plan tier, current concurrency usage, and observed `retry-after` header
- Timestamp (UTC), region, and request volume leading up to the error
