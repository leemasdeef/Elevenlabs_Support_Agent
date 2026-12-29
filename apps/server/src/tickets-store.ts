import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  type CreateTicketInput,
  type PostCallAnalysis,
  type TriageTicket,
  TriageTicketSchema,
  determineSeverityAndQueue,
} from "@triage/shared";

export class TicketStore {
  private readonly filePath: string;
  private tickets: TriageTicket[] = [];

  constructor(filePath?: string) {
    this.filePath = filePath ?? resolve(process.cwd(), "../../.data/tickets.json");
    this.load();
  }

  private load(): void {
    if (!existsSync(this.filePath)) {
      this.tickets = [];
      return;
    }
    try {
      const raw = JSON.parse(readFileSync(this.filePath, "utf8")) as unknown;
      if (Array.isArray(raw)) {
        this.tickets = raw
          .map((item) => TriageTicketSchema.safeParse(item))
          .filter((parsed): parsed is { success: true; data: TriageTicket } => parsed.success)
          .map((parsed) => parsed.data);
      }
    } catch {
      this.tickets = [];
    }
  }

  private save(): void {
    const dir = dirname(this.filePath);
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
    writeFileSync(this.filePath, JSON.stringify(this.tickets, null, 2), "utf8");
  }

  list(): TriageTicket[] {
    return [...this.tickets].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
  }

  create(input: CreateTicketInput): TriageTicket {
    const decision = determineSeverityAndQueue({
      productArea: input.productArea,
      issueCategory: input.issueCategory,
      environment: input.environment,
      planTier: input.planTier,
      errorCode: input.errorCode,
      impactSummary: input.impactSummary,
    });

    const ticket: TriageTicket = {
      id: `TSE-${randomUUID().slice(0, 8).toUpperCase()}`,
      createdAt: new Date().toISOString(),
      status: "open",
      severity: decision.severity,
      assignedQueue: decision.assignedQueue,
      routingReason: decision.routingReason,
      title: input.title,
      summary: input.summary,
      productArea: input.productArea ?? "other",
      issueCategory: input.issueCategory ?? "unknown",
      environment: input.environment ?? "unknown",
      planTier: input.planTier ?? "unknown",
      errorCode: input.errorCode || undefined,
      transportMode: input.transportMode ?? "unknown",
      sdkOrClient: input.sdkOrClient || undefined,
      reproSteps: input.reproSteps || undefined,
      impactSummary: input.impactSummary || undefined,
      customerEmail: input.customerEmail || undefined,
      conversationId: input.conversationId || undefined,
    };

    this.tickets.unshift(ticket);
    this.save();
    return ticket;
  }

  attachPostCallAnalysis(analysis: PostCallAnalysis): TriageTicket | null {
    const match = this.tickets.find(
      (ticket) => ticket.conversationId === analysis.conversationId,
    );
    if (!match) {
      return null;
    }
    match.postCallAnalysis = analysis;
    this.save();
    return match;
  }
}
