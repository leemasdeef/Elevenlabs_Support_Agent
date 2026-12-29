import type {
  CreateTicketInput,
  TicketInsights,
  TriageTicket,
  UpdateTicketInput,
} from "@triage/shared";

const BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "";

export interface SessionStatus {
  apiKeyConfigured: boolean;
  agentIdConfigured: boolean;
  webhookSecretConfigured: boolean;
}

export interface DiagnosticsConfig {
  webhookSimulatorEnabled: boolean;
  secretMode: "configured" | "local_simulator" | "unconfigured";
}

export interface SimulateWebhookInput {
  conversationId: string;
  eventType: "post_call_transcription" | "call_initiation_failure";
  callSuccessful?: "success" | "failure" | "unknown";
  transcriptSummary?: string;
  failureReason?: string;
  tamperBody?: boolean;
  wrongSecret?: boolean;
  expiredTimestamp?: boolean;
}

export interface SimulateWebhookResult {
  webhookStatus: 200 | 400;
  verified: boolean;
  secretMode: "configured" | "local_simulator";
  signatureHeader: string;
  rawPayload: string;
  webhookResponse: Record<string, unknown>;
  matchedTicket: TriageTicket | null;
}

export interface TicketInsightsResponse {
  insights: TicketInsights;
  markdownDigest: string;
}

export interface KbSearchResult {
  id: string;
  title: string;
  url: string;
  category?: string;
  summary: string;
  score: number;
  snippet: string;
}

export interface KbDocFull {
  id: string;
  title: string;
  url: string;
  category?: string;
  summary: string;
  keywords?: string[];
  content: string;
}

export async function fetchSessionStatus(): Promise<SessionStatus> {
  const res = await fetch(`${BASE}/api/session/status`);
  if (!res.ok) throw new Error(`Status check failed (${res.status})`);
  return (await res.json()) as SessionStatus;
}

export async function fetchSignedUrl(): Promise<string> {
  const res = await fetch(`${BASE}/api/session/signed-url`);
  const data = (await res.json()) as {
    signedUrl?: string;
    error?: string;
    hint?: string;
  };
  if (!res.ok || !data.signedUrl) {
    throw new Error(
      [data.error ?? "Failed to fetch signed URL", data.hint]
        .filter(Boolean)
        .join(" — "),
    );
  }
  return data.signedUrl;
}

export async function fetchWebrtcToken(): Promise<string> {
  const res = await fetch(`${BASE}/api/session/webrtc-token`);
  const data = (await res.json()) as {
    token?: string;
    error?: string;
    hint?: string;
  };
  if (!res.ok || !data.token) {
    throw new Error(
      [data.error ?? "Failed to fetch WebRTC token", data.hint]
        .filter(Boolean)
        .join(" — "),
    );
  }
  return data.token;
}

export async function fetchTickets(): Promise<TriageTicket[]> {
  const res = await fetch(`${BASE}/api/tickets`);
  if (!res.ok) throw new Error(`Failed to fetch tickets (${res.status})`);
  const data = (await res.json()) as { tickets: TriageTicket[] };
  return data.tickets;
}

export async function submitTicket(
  input: CreateTicketInput,
): Promise<TriageTicket> {
  const res = await fetch(`${BASE}/api/tickets`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as {
    ticket?: TriageTicket;
    error?: string;
  };
  if (!res.ok || !data.ticket) {
    throw new Error(data.error ?? `Failed to submit ticket (${res.status})`);
  }
  return data.ticket;
}

export async function updateTicket(
  id: string,
  patch: UpdateTicketInput,
): Promise<TriageTicket> {
  const res = await fetch(`${BASE}/api/tickets/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  const data = (await res.json()) as {
    ticket?: TriageTicket;
    error?: string;
  };
  if (!res.ok || !data.ticket) {
    throw new Error(data.error ?? `Failed to update ticket (${res.status})`);
  }
  return data.ticket;
}

export async function deleteTicket(
  id: string,
): Promise<{ deleted: boolean; id: string }> {
  const res = await fetch(`${BASE}/api/tickets/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  const data = (await res.json()) as {
    deleted?: boolean;
    id?: string;
    error?: string;
  };
  if (!res.ok || !data.deleted) {
    throw new Error(data.error ?? `Failed to delete ticket (${res.status})`);
  }
  return { deleted: data.deleted, id: data.id ?? id };
}

export async function searchKb(query: string): Promise<KbSearchResult[]> {
  const res = await fetch(
    `${BASE}/api/kb/search?q=${encodeURIComponent(query)}`,
  );
  if (!res.ok) throw new Error(`KB search failed (${res.status})`);
  const data = (await res.json()) as { results: KbSearchResult[] };
  return data.results;
}

export async function fetchKbDoc(id: string): Promise<KbDocFull> {
  const res = await fetch(`${BASE}/api/kb/${encodeURIComponent(id)}`);
  const data = (await res.json()) as { doc?: KbDocFull; error?: string };
  if (!res.ok || !data.doc) {
    throw new Error(data.error ?? `Failed to load runbook (${res.status})`);
  }
  return data.doc;
}

export async function fetchTicketInsights(): Promise<TicketInsightsResponse> {
  const res = await fetch(`${BASE}/api/tickets/insights`);
  if (!res.ok) {
    throw new Error(`Failed to fetch ticket insights (${res.status})`);
  }
  return (await res.json()) as TicketInsightsResponse;
}

export async function fetchDiagnosticsConfig(): Promise<DiagnosticsConfig> {
  const res = await fetch(`${BASE}/api/diagnostics/config`);
  if (!res.ok) {
    throw new Error(`Failed to fetch diagnostics config (${res.status})`);
  }
  return (await res.json()) as DiagnosticsConfig;
}

export async function simulateWebhook(
  input: SimulateWebhookInput,
): Promise<SimulateWebhookResult> {
  const res = await fetch(`${BASE}/api/diagnostics/simulate-webhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as SimulateWebhookResult & { error?: string };
  if (!res.ok) {
    throw new Error(data.error ?? `Webhook simulation failed (${res.status})`);
  }
  return data;
}
