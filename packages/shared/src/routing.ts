import type {
  Environment,
  IssueCategory,
  PlanTier,
  ProductArea,
  RoutingQueue,
  Severity,
  TriageTicket,
} from "./schema.js";

export interface RoutingInput {
  productArea?: ProductArea;
  issueCategory?: IssueCategory;
  environment?: Environment;
  planTier?: PlanTier;
  errorCode?: string;
  impactSummary?: string;
}

export interface RoutingDecision {
  severity: Severity;
  assignedQueue: RoutingQueue;
  routingReason: string;
}

const HIGH_TIER_PLANS = new Set<PlanTier>(["business", "enterprise", "scale"]);

const SERVER_ERROR_PATTERN = /\b5\d{2}\b|outage|down|unavailable/i;
const AUTH_OR_RATE_PATTERN = /\b(401|403|429)\b|unauthorized|rate.?limit|quota/i;
const WIDESPREAD_IMPACT_PATTERN =
  /\ball\s+(?:(?:live|production|prod|active|customer|voice|api|outbound|inbound)\s+){0,2}(users|traffic|calls|agents|lines|requests)\b|complete\s+outage|total\s+outage/i;

export function determineSeverityAndQueue(input: RoutingInput): RoutingDecision {
  const productArea = input.productArea ?? "other";
  const category = input.issueCategory ?? "unknown";
  const environment = input.environment ?? "unknown";
  const planTier = input.planTier ?? "unknown";
  const errorText = `${input.errorCode ?? ""} ${input.impactSummary ?? ""}`;

  const isProd = environment === "production";
  const isHighTier = HIGH_TIER_PLANS.has(planTier);
  const hasWidespreadImpact = WIDESPREAD_IMPACT_PATTERN.test(errorText);
  const isOutageOr5xx =
    category === "outage_or_5xx" || SERVER_ERROR_PATTERN.test(errorText);
  const isAuthOrRateLimit =
    category === "auth_or_rate_limit" || AUTH_OR_RATE_PATTERN.test(errorText);

  if (
    isProd &&
    ((isOutageOr5xx && (isHighTier || hasWidespreadImpact)) ||
      (isHighTier &&
        hasWidespreadImpact &&
        (category === "connection_failure" || isAuthOrRateLimit)))
  ) {
    return {
      severity: "P1",
      assignedQueue: "escalations-oncall",
      routingReason:
        isOutageOr5xx
          ? "Production outage or 5xx error with widespread or high-tier customer impact."
          : "High-tier customer experiencing widespread production connection, auth, or rate-limit failure.",
    };
  }

  if (
    isProd &&
    (isOutageOr5xx || category === "connection_failure" || isAuthOrRateLimit)
  ) {
    return {
      severity: "P2",
      assignedQueue: "tse-realtime-api",
      routingReason:
        "Production API, authentication, rate-limit, or real-time connection failure.",
    };
  }

  if (
    environment === "unknown" &&
    category === "connection_failure" &&
    (productArea === "elevenagents" ||
      productArea === "tts" ||
      productArea === "stt")
  ) {
    return {
      severity: "P2",
      assignedQueue: "tse-realtime-api",
      routingReason:
        "Real-time voice/agent connection failure with unknown environment routed to specialist queue.",
    };
  }

  if (
    (environment === "staging" || environment === "development") &&
    category === "connection_failure"
  ) {
    return {
      severity: "P3",
      assignedQueue: "tse-general",
      routingReason:
        "Non-production connection failure routed to general TSE queue.",
    };
  }

  if (
    category === "webhook_failure" ||
    category === "sdk_integration" ||
    category === "audio_or_latency" ||
    category === "auth_or_rate_limit" ||
    isOutageOr5xx
  ) {
    return {
      severity: "P3",
      assignedQueue: "tse-general",
      routingReason:
        "Integration, webhook, audio quality, or non-production outage/auth issue for TSE triage.",
    };
  }

  if (category === "billing_quota") {
    return {
      severity: "P4",
      assignedQueue: "support-l1",
      routingReason: "Billing or credit quota inquiry suitable for L1 support.",
    };
  }

  return {
    severity: "P4",
    assignedQueue: "support-l1",
    routingReason: "General question or insufficient severity signal; default L1 queue.",
  };
}

export function formatTicketAsMarkdown(ticket: TriageTicket): string {
  const lines = [
    `## [${ticket.severity}] ${ticket.title}`,
    "",
    `- **Ticket ID:** \`${ticket.id}\``,
    `- **Status:** \`${ticket.status}\``,
    `- **Queue:** \`${ticket.assignedQueue}\``,
    `- **Routing Reason:** ${ticket.routingReason}`,
    `- **Product Area:** ${ticket.productArea}`,
    `- **Category:** ${ticket.issueCategory}`,
    `- **Environment:** ${ticket.environment}`,
    `- **Plan Tier:** ${ticket.planTier}`,
    `- **Transport:** ${ticket.transportMode}`,
    ticket.errorCode ? `- **Error Code:** \`${ticket.errorCode}\`` : null,
    ticket.sdkOrClient ? `- **SDK / Client:** ${ticket.sdkOrClient}` : null,
    ticket.customerEmail ? `- **Customer Email:** ${ticket.customerEmail}` : null,
    ticket.conversationId
      ? `- **Conversation ID:** \`${ticket.conversationId}\``
      : null,
    ticket.secretsRedacted
      ? `- **Secrets Redacted:** Yes (sensitive values were automatically scrubbed)`
      : null,
    "",
    "### Summary",
    ticket.summary,
  ];

  if (ticket.reproSteps) {
    lines.push("", "### Reproduction Steps", ticket.reproSteps);
  }
  if (ticket.impactSummary) {
    lines.push("", "### Impact", ticket.impactSummary);
  }
  if (ticket.resolutionNotes) {
    lines.push("", "### Resolution Notes", ticket.resolutionNotes);
  }
  if (ticket.postCallAnalysis) {
    lines.push(
      "",
      "### Post-Call Analysis",
      ticket.postCallAnalysis.eventType
        ? `- **Event Type:** \`${ticket.postCallAnalysis.eventType}\``
        : null,
      `- **Call Successful:** ${ticket.postCallAnalysis.callSuccessful ?? "unknown"}`,
      ticket.postCallAnalysis.failureReason
        ? `- **Failure Reason:** ${ticket.postCallAnalysis.failureReason}`
        : null,
      ticket.postCallAnalysis.transcriptSummary
        ? `- **Transcript Summary:** ${ticket.postCallAnalysis.transcriptSummary}`
        : null,
    );
  }

  return lines.filter((line): line is string => line !== null).join("\n");
}
