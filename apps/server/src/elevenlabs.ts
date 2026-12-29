import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";
import { isConfiguredValue } from "./env.js";

export interface ElevenLabsService {
  getSignedUrl(agentId: string): Promise<string>;
  getWebrtcToken(agentId: string): Promise<string>;
  constructWebhookEvent(
    rawBody: string,
    signature: string,
    secret: string,
  ): Promise<unknown>;
}

export function createElevenLabsService(apiKey?: string): ElevenLabsService {
  const client = isConfiguredValue(apiKey)
    ? new ElevenLabsClient({ apiKey })
    : new ElevenLabsClient({ apiKey: "unconfigured" });

  return {
    async getSignedUrl(agentId: string): Promise<string> {
      if (!isConfiguredValue(apiKey)) {
        throw new Error("ELEVENLABS_API_KEY is not configured");
      }
      const response = await client.conversationalAi.conversations.getSignedUrl({
        agentId,
      });
      return response.signedUrl;
    },
    async getWebrtcToken(agentId: string): Promise<string> {
      if (!isConfiguredValue(apiKey)) {
        throw new Error("ELEVENLABS_API_KEY is not configured");
      }
      const response =
        await client.conversationalAi.conversations.getWebrtcToken({
          agentId,
        });
      return response.token;
    },
    async constructWebhookEvent(
      rawBody: string,
      signature: string,
      secret: string,
    ): Promise<unknown> {
      return client.webhooks.constructEvent(rawBody, signature, secret);
    },
  };
}
