import type {
  Environment,
  IssueCategory,
  ProductArea,
  Severity,
  TransportMode,
  TriageTicket,
} from "./schema.js";

export interface ErrorCodeCount {
  code: string;
  count: number;
}

export interface ProductGapCandidate {
  key: string;
  productArea: ProductArea;
  issueCategory: IssueCategory;
  count: number;
  highestSeverity: Severity;
  ticketIds: string[];
  errorCodes: string[];
  environments: Environment[];
  reason: string;
  recommendedAction: string;
}

export interface TicketInsights {
  totalTickets: number;
  openCount: number;
  inProgressCount: number;
  resolvedCount: number;
  secretsRedactedCount: number;
  postCallEnrichedCount: number;
  bySeverity: Record<Severity, number>;
  byProductArea: Partial<Record<ProductArea, number>>;
  byIssueCategory: Partial<Record<IssueCategory, number>>;
  byEnvironment: Partial<Record<Environment, number>>;
  byTransportMode: Partial<Record<TransportMode, number>>;
  topErrorCodes: ErrorCodeCount[];
  productGaps: ProductGapCandidate[];
}

const SEVERITY_RANK: Record<Severity, number> = {
  P1: 0,
  P2: 1,
  P3: 2,
  P4: 3,
};

function normalizeErrorCode(value?: string): string | null {
  if (!value) return null;
  const normalized = value.trim().replace(/\s+/g, " ").toUpperCase();
  return normalized.length > 0 ? normalized : null;
}

function incrementRecord<K extends string>(
  record: Partial<Record<K, number>>,
  key: K,
): void {
  record[key] = (record[key] ?? 0) + 1;
}

function getRecommendedAction(
  productArea: ProductArea,
  issueCategory: IssueCategory,
): string {
  if (productArea === "webhooks" || issueCategory === "webhook_failure") {
    return "Audit webhook signature docs/SDK examples for raw-body parsing order, add retry/backoff diagnostics, and verify timestamp tolerance guidance.";
  }
  if (issueCategory === "outage_or_5xx") {
    return `Correlate ${productArea} 5xx spikes with regional deploy logs, verify circuit-breaker/fallback behavior, and link incidents to a post-mortem.`;
  }
  if (
    productArea === "elevenagents" &&
    issueCategory === "connection_failure"
  ) {
    return "Inspect signed-URL/WebRTC token minting latency, ICE/TURN fallback telemetry, and SDK reconnect handling across impacted client versions.";
  }
  if (issueCategory === "auth_or_rate_limit") {
    return "Review scoped API key error messages, 429 Retry-After headers, and dashboard guidance for least-privilege key rotation.";
  }
  if (issueCategory === "audio_or_latency") {
    return `Profile end-to-end latency and codec negotiation for ${productArea} (TTFB, jitter, buffering) and publish transport-tuning recommendations.`;
  }
  if (issueCategory === "sdk_integration") {
    return `Reproduce with the reported ${productArea} SDK version, tighten TypeScript/Python integration docs, and consider adding a targeted runnable example.`;
  }
  if (issueCategory === "billing_quota") {
    return "Clarify credit consumption breakdowns and quota-threshold alerting in the dashboard and billing API responses.";
  }
  return `Triage recurring (${productArea}, ${issueCategory}) reports with engineering to identify missing diagnostics or documentation gaps.`;
}

interface ClusterAccumulator {
  key: string;
  productArea: ProductArea;
  issueCategory: IssueCategory;
  count: number;
  highestSeverity: Severity;
  ticketIds: string[];
  errorCodes: Set<string>;
  environments: Set<Environment>;
}

export function computeTicketInsights(tickets: TriageTicket[]): TicketInsights {
  const bySeverity: Record<Severity, number> = {
    P1: 0,
    P2: 0,
    P3: 0,
    P4: 0,
  };
  const byProductArea: Partial<Record<ProductArea, number>> = {};
  const byIssueCategory: Partial<Record<IssueCategory, number>> = {};
  const byEnvironment: Partial<Record<Environment, number>> = {};
  const byTransportMode: Partial<Record<TransportMode, number>> = {};
  const errorCodeCounts = new Map<string, number>();
  const clusters = new Map<string, ClusterAccumulator>();

  let openCount = 0;
  let inProgressCount = 0;
  let resolvedCount = 0;
  let secretsRedactedCount = 0;
  let postCallEnrichedCount = 0;

  for (const ticket of tickets) {
    if (ticket.status === "open") openCount += 1;
    else if (ticket.status === "in_progress") inProgressCount += 1;
    else if (ticket.status === "resolved") resolvedCount += 1;

    if (ticket.secretsRedacted) secretsRedactedCount += 1;
    if (ticket.postCallAnalysis) postCallEnrichedCount += 1;

    bySeverity[ticket.severity] += 1;
    incrementRecord(byProductArea, ticket.productArea);
    incrementRecord(byIssueCategory, ticket.issueCategory);
    incrementRecord(byEnvironment, ticket.environment);
    incrementRecord(byTransportMode, ticket.transportMode);

    const normalizedError = normalizeErrorCode(ticket.errorCode);
    if (normalizedError) {
      errorCodeCounts.set(
        normalizedError,
        (errorCodeCounts.get(normalizedError) ?? 0) + 1,
      );
    }

    const clusterKey = `${ticket.productArea}:${ticket.issueCategory}`;
    let cluster = clusters.get(clusterKey);
    if (!cluster) {
      cluster = {
        key: clusterKey,
        productArea: ticket.productArea,
        issueCategory: ticket.issueCategory,
        count: 0,
        highestSeverity: ticket.severity,
        ticketIds: [],
        errorCodes: new Set<string>(),
        environments: new Set<Environment>(),
      };
      clusters.set(clusterKey, cluster);
    }

    cluster.count += 1;
    if (SEVERITY_RANK[ticket.severity] < SEVERITY_RANK[cluster.highestSeverity]) {
      cluster.highestSeverity = ticket.severity;
    }
    cluster.ticketIds.push(ticket.id);
    if (normalizedError) cluster.errorCodes.add(normalizedError);
    cluster.environments.add(ticket.environment);
  }

  const topErrorCodes: ErrorCodeCount[] = [...errorCodeCounts.entries()]
    .map(([code, count]) => ({ code, count }))
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code))
    .slice(0, 5);

  const productGaps: ProductGapCandidate[] = [];
  for (const cluster of clusters.values()) {
    if (cluster.count < 2 && cluster.highestSeverity !== "P1") {
      continue;
    }

    let reason: string;
    if (cluster.highestSeverity === "P1" && cluster.count >= 2) {
      reason = `Active P1 cluster with ${cluster.count} matching tickets in (${cluster.productArea}, ${cluster.issueCategory}).`;
    } else if (cluster.highestSeverity === "P1") {
      reason = `Single P1 incident in (${cluster.productArea}, ${cluster.issueCategory}) warrants immediate engineering review.`;
    } else {
      reason = `${cluster.count} recurring tickets share (${cluster.productArea}, ${cluster.issueCategory}).`;
    }

    productGaps.push({
      key: cluster.key,
      productArea: cluster.productArea,
      issueCategory: cluster.issueCategory,
      count: cluster.count,
      highestSeverity: cluster.highestSeverity,
      ticketIds: cluster.ticketIds,
      errorCodes: [...cluster.errorCodes].sort(),
      environments: [...cluster.environments].sort(),
      reason,
      recommendedAction: getRecommendedAction(
        cluster.productArea,
        cluster.issueCategory,
      ),
    });
  }

  productGaps.sort(
    (a, b) =>
      SEVERITY_RANK[a.highestSeverity] - SEVERITY_RANK[b.highestSeverity] ||
      b.count - a.count ||
      a.key.localeCompare(b.key),
  );

  return {
    totalTickets: tickets.length,
    openCount,
    inProgressCount,
    resolvedCount,
    secretsRedactedCount,
    postCallEnrichedCount,
    bySeverity,
    byProductArea,
    byIssueCategory,
    byEnvironment,
    byTransportMode,
    topErrorCodes,
    productGaps,
  };
}

export function formatProductGapDigest(insights: TicketInsights): string {
  const lines: string[] = [
    "# Engineering & Product Gap Digest",
    "",
    "## Executive Summary",
    `- **Total Tickets:** ${insights.totalTickets} (Open: ${insights.openCount}, In Progress: ${insights.inProgressCount}, Resolved: ${insights.resolvedCount})`,
    `- **By Severity:** P1: ${insights.bySeverity.P1} · P2: ${insights.bySeverity.P2} · P3: ${insights.bySeverity.P3} · P4: ${insights.bySeverity.P4}`,
    `- **Post-Call Enriched:** ${insights.postCallEnrichedCount} · **Secrets Redacted:** ${insights.secretsRedactedCount}`,
    "",
    "## Top Recurring Error Codes",
  ];

  if (insights.topErrorCodes.length === 0) {
    lines.push("- None reported.");
  } else {
    for (const item of insights.topErrorCodes) {
      lines.push(`- \`${item.code}\`: ${item.count}`);
    }
  }

  lines.push("", "## Prioritized Product Gap Candidates");

  if (insights.productGaps.length === 0) {
    lines.push("- No recurring clusters or P1 incidents detected.");
  } else {
    for (const gap of insights.productGaps) {
      lines.push(
        "",
        `### [${gap.highestSeverity}] ${gap.productArea} / ${gap.issueCategory} (${gap.count} ${gap.count === 1 ? "ticket" : "tickets"})`,
        `- **Cluster Key:** \`${gap.key}\``,
        `- **Tickets:** ${gap.ticketIds.map((id) => `\`${id}\``).join(", ")}`,
        `- **Environments:** ${gap.environments.join(", ")}`,
      );
      if (gap.errorCodes.length > 0) {
        lines.push(
          `- **Error Codes:** ${gap.errorCodes.map((code) => `\`${code}\``).join(", ")}`,
        );
      }
      lines.push(
        `- **Why Flagged:** ${gap.reason}`,
        `- **Recommended Action:** ${gap.recommendedAction}`,
      );
    }
  }

  return lines.join("\n");
}
