# LLM Orchestration, Custom LLMs, Tools & RAG

Official Docs: https://elevenlabs.io/docs/eleven-agents/customization/llm/custom-llm

## Common Symptoms
- Agent hangs silently, times out, or repeats filler phrases when calling a Custom LLM
- Tool calls fail validation, receive missing parameters, or never execute (`client` vs `server` tool mismatch)
- Agent interrupts the user mid-sentence or waits too long before responding
- Dynamic variables render literally (e.g., `{{customer_name}}`) or Knowledge Base RAG returns irrelevant/missing facts

## Quick Triage Checks
1. **Custom LLM SSE Streaming & Latency Budget:** Custom LLM endpoints must speak OpenAI-compatible Server-Sent Events (`text/event-stream`) and flush the **first token quickly** (target `< 800 ms` TTFT). Disable proxy buffering (`X-Accel-Buffering: no`, `Cache-Control: no-cache`) and emit `[DONE]` cleanly at stream completion.
2. **Client vs. Server Tool JSON Schema:**
   - **Client tools** run in the browser/SDK and only mutate UI/local state; their exact `name` must be registered in `useConversation({ clientTools })`.
   - **Server tools** run over HTTP from ElevenLabs servers with explicit timeouts; keep `parameters` schemas flat, specify `required` fields accurately, and avoid ambiguous `oneOf`/`anyOf` unions that weaker models misformat.
3. **Tool Parameter Validation:** Always validate tool inputs defensively (e.g., Zod/Pydantic) and return a concise diagnostic string when `expects_response: true` so the LLM can self-correct instead of stalling.
4. **Turn-Taking & Interruption Tuning:** If the agent cuts users off, increase turn eagerness threshold / silence patience in conversation settings. If barge-in fails, confirm client echo cancellation is enabled (prefer WebRTC over raw WebSocket for voice).
5. **Dynamic Variables & KB RAG Debugging:** Verify every `{{var_name}}` in the system prompt is passed in `dynamic_variables` at session start (case-sensitive). For RAG misses, split dense walls of text into short heading-structured Markdown runbooks and check whether `usage_mode` is `"auto"` vs `"prompt"`.

## Diagnostic Snippets

### JavaScript / TypeScript (Node.js)
```typescript
// Minimal OpenAI-compatible SSE Custom LLM endpoint with safe headers
import type { Request, Response } from "express";

export async function handleCustomLlmSse(req: Request, res: Response) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no", // Prevent nginx from buffering SSE chunks
  });
  res.flushHeaders?.();

  const startedAt = Date.now();
  const chunks = ["I can help check ", "that error code right away."];

  for (const content of chunks) {
    const payload = JSON.stringify({
      id: "chatcmpl_triage_1",
      object: "chat.completion.chunk",
      choices: [{ index: 0, delta: { content }, finish_reason: null }],
    });
    res.write(`data: ${payload}\n\n`);
  }

  console.info("[custom-llm] stream complete", { elapsedMs: Date.now() - startedAt });
  res.write("data: [DONE]\n\n");
  res.end();
}
```

### Python
```python
import json
import time
from typing import Iterator

def validate_tool_args(args: dict, required: list[str]) -> tuple[bool, str]:
    """Defensively validate LLM tool call arguments before executing."""
    missing = [key for key in required if args.get(key) in (None, "")]
    if missing:
        return False, f"Missing required fields: {', '.join(missing)}"
    return True, "ok"

def stream_openai_sse(tokens: Iterator[str]) -> Iterator[str]:
    """Yield OpenAI-compatible SSE frames for an ElevenAgents Custom LLM."""
    started = time.perf_counter()
    first_token_ms = None
    for token in tokens:
        if first_token_ms is None:
            first_token_ms = (time.perf_counter() - started) * 1000
        frame = {
            "id": "chatcmpl_triage_1",
            "object": "chat.completion.chunk",
            "choices": [{"index": 0, "delta": {"content": token}, "finish_reason": None}],
        }
        yield f"data: {json.dumps(frame)}\n\n"
    yield "data: [DONE]\n\n"
```

## Escalation Diagnostics Checklist
- `agent_id`, `conversation_id`, and exact LLM model (or Custom LLM URL hostname — never include auth tokens)
- Measured Custom LLM TTFT and total stream duration (plus HTTP status/timeouts from proxy logs)
- Tool definition JSON (`type`, `name`, `expects_response`, `parameters` schema) and observed tool call payload
- List of `dynamic_variables` keys passed at session start and which placeholder failed to render
- Turn-taking / interruption settings and sample transcript snippet with timestamps (UTC)
