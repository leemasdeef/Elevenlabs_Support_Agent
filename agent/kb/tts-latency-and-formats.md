# TTS Streaming Latency, Output Formats & Models

Official Docs: https://elevenlabs.io/docs/eleven-api/guides/how-to/best-practices/latency-optimization

## Common Symptoms
- High time-to-first-byte (TTFB)
- Choppy playback or buffering between audio chunks
- Format mismatch with telephony (Twilio/SIP) or Web Audio (`pcm` vs `mp3` vs `ulaw`)

## Quick Triage Checks
1. **Use streaming endpoints:** Switch from buffered conversion to HTTP streaming (`/stream`) or WebSocket streaming when real-time playback latency matters.
2. **Pick the right model:** Higher-quality expressive models trade latency for prosody; test low-latency Flash/Turbo models for conversational agents.
3. **Match `output_format` to client:** Use `ulaw_8000` for telephony/PSTN, `pcm_16000` or `pcm_24000` for low-overhead audio pipelines, and `mp3_44100_128` for standard downloads.
4. **Isolate network vs. synthesis TTFB:** Time the gap from request send to first received byte separately from total download/playback duration.
5. **Avoid tiny or huge bursts:** Chunk text on natural phrase boundaries when streaming from an LLM so audio begins quickly without hurting prosody.

## Diagnostic Snippets

### JavaScript / TypeScript (Node.js)
```javascript
// Measure TTS streaming TTFB without buffering the entire file first
export async function measureTtsTtfb({ apiKey, voiceId, text, modelId = "eleven_flash_v2_5", outputFormat = "pcm_16000" }) {
  const startedAt = performance.now();
  const res = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}/stream?output_format=${outputFormat}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "xi-api-key": apiKey },
      body: JSON.stringify({ text, model_id: modelId }),
    },
  );
  if (!res.ok || !res.body) throw new Error(`TTS failed: ${res.status}`);

  const reader = res.body.getReader();
  const { value: firstChunk } = await reader.read();
  const ttfbMs = Math.round(performance.now() - startedAt);
  await reader.cancel();
  return { ttfbMs, firstChunkBytes: firstChunk?.byteLength ?? 0, outputFormat, modelId };
}
```

### Python
```python
import time
import requests

def measure_tts_ttfb(api_key: str, voice_id: str, text: str, model_id: str = "eleven_flash_v2_5", output_format: str = "ulaw_8000") -> dict:
    started = time.perf_counter()
    url = f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id}/stream"
    with requests.post(
        url,
        params={"output_format": output_format},
        headers={"xi-api-key": api_key, "Content-Type": "application/json"},
        json={"text": text, "model_id": model_id},
        stream=True,
        timeout=30,
    ) as res:
        res.raise_for_status()
        first_chunk = next(res.iter_content(chunk_size=1024), b"")
        ttfb_ms = round((time.perf_counter() - started) * 1000)
        return {"ttfb_ms": ttfb_ms, "first_chunk_bytes": len(first_chunk), "model_id": model_id, "output_format": output_format}
```

## Escalation Diagnostics Checklist
- `model_id`, `output_format`, and `voice_id`
- Streaming vs. buffered endpoint path (REST `/stream` vs. WebSocket vs. non-streaming)
- Average input text chunk length and whether audio is transcoded client-side
- Measured TTFB (ms) vs. total playback duration and client region/ISP
- Plan tier and timestamp (UTC) of latency spikes
