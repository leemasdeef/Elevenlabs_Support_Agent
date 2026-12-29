import { resolve } from "node:path";
import { isConfiguredValue, loadDotEnv } from "../apps/server/src/env.js";

/**
 * Lightweight API connectivity check inspired by the ElevenLabs API quickstart:
 * https://elevenlabs.io/docs/eleven-api/quickstart
 *
 * Usage:
 *   pnpm check:api           # Lists available voices (no credits used)
 *   pnpm check:api --tts     # Also generates a short test clip (output.mp3)
 */
async function main(): Promise<void> {
  loadDotEnv();
  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!isConfiguredValue(apiKey)) {
    console.error(
      "Missing ELEVENLABS_API_KEY. Copy .env.example to .env and set your API key.",
    );
    process.exit(1);
  }

  const { ElevenLabsClient } = await import("@elevenlabs/elevenlabs-js");
  const elevenlabs = new ElevenLabsClient({ apiKey });

  console.log("Checking ElevenLabs API connectivity...");
  try {
    const voicesResponse = await elevenlabs.voices.getAll();
    const voices = voicesResponse.voices ?? [];
    console.log(`Connected (voices_read)! Found ${voices.length} accessible voice(s).`);

    if (voices.length > 0) {
      const preview = voices
        .slice(0, 5)
        .map((v) => `${v.name} (${v.voiceId})`)
        .join(", ");
      console.log(`Sample voices: ${preview}`);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (!message.includes("missing_permissions") && !message.includes("voices_read")) {
      throw err;
    }
    console.log("Key does not have optional voices_read scope; checking ElevenAgents (convai_read)...");
    const res = await fetch("https://api.elevenlabs.io/v1/convai/agents", {
      headers: { "xi-api-key": apiKey },
    });
    if (!res.ok) {
      throw new Error(`ElevenAgents check failed (${res.status}): ${await res.text()}`);
    }
    const data = (await res.json()) as { agents?: Array<{ agent_id?: string; name?: string }> };
    console.log(`Connected (convai_read)! Found ${data.agents?.length ?? 0} existing agent(s).`);
  }

  if (process.argv.includes("--tts")) {
    const { writeFileSync } = await import("node:fs");
    console.log("Generating quickstart smoke-test clip (output.mp3)...");
    const audio = await elevenlabs.textToSpeech.convert("JBFqnCBsd6RMkjVDRZzb", {
      text: "ElevenLabs support triage agent connectivity check succeeded.",
      modelId: "eleven_flash_v2_5",
      outputFormat: "mp3_44100_128",
    });

    const reader = audio.getReader();
    const chunks: Uint8Array[] = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) chunks.push(value);
    }

    const buffer = Buffer.concat(chunks.map((c) => Buffer.from(c)));
    const outPath = resolve(process.cwd(), "output.mp3");
    writeFileSync(outPath, buffer);
    console.log(`Saved ${buffer.byteLength} bytes to ${outPath}`);
  }
}

main().catch((err: unknown) => {
  console.error("ElevenLabs API check failed:", err);
  process.exit(1);
});
