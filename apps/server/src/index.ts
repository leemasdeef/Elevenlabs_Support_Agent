import { createApp } from "./app.js";
import { isConfiguredValue, readEnv } from "./env.js";

const env = readEnv();
const app = createApp({ env });

app.listen(env.PORT, () => {
  console.log(`Triage API server listening on http://localhost:${env.PORT}`);
  console.log(
    `  ELEVENLABS_API_KEY:       ${isConfiguredValue(env.ELEVENLABS_API_KEY) ? "configured" : "missing (demo fallback active)"}`,
  );
  console.log(
    `  ELEVENLABS_AGENT_ID:      ${isConfiguredValue(env.ELEVENLABS_AGENT_ID) ? "configured" : "missing"}`,
  );
  console.log(
    `  ELEVENLABS_WEBHOOK_SECRET: ${isConfiguredValue(env.ELEVENLABS_WEBHOOK_SECRET) ? "configured" : "missing"}`,
  );
});
