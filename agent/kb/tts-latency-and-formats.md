# TTS Streaming Latency, Output Formats & Models

Official Docs: https://elevenlabs.io/docs/eleven-api/best-practices/latency-optimization

## Common Symptoms
- High time-to-first-byte (TTFB)
- Choppy playback or buffering between chunks
- Format mismatch with telephony (Twilio/SIP) or Web Audio

## Quick Triage Checks
1. **Use streaming endpoints:** Switch from buffered conversion to streaming/WebSocket endpoints when playback latency matters.
2. **Pick the right model:** Higher-quality expressive models trade latency for prosody; test lower-latency Flash/Turbo models for conversational real-time agents.
3. **Match `output_format` to client:** Use `ulaw_8000` for telephony/PSTN, `pcm_16000` or `pcm_24000` for low-overhead audio pipelines, and `mp3_44100_128` for standard downloads.
4. **Geography & network:** Confirm whether latency comes from app-server buffering vs. ElevenLabs TTFB by timing headers/first chunk separately.
5. **Diagnostics to gather:** `model_id`, `output_format`, average text chunk length, streaming vs buffered call, client region, and measured TTFB in ms.
