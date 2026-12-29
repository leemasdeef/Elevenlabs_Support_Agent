import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type CreateTicketInput,
  type PostCallAnalysis,
  PostCallAnalysisSchema,
  type TicketStatus,
  type TriageTicket,
  TriageTicketSchema,
  determineSeverityAndQueue,
} from "@triage/shared";

interface PersistedStoreState {
  version: 1;
  tickets: TriageTicket[];
  pendingAnalyses: Record<string, PostCallAnalysis>;
}

export const DEFAULT_MAX_PENDING_ANALYSES = 200;

export interface TicketStoreOptions {
  maxPendingAnalyses?: number;
}

export interface AttachAnalysisResult {
  matchedTicket: TriageTicket | null;
  buffered: boolean;
}

export interface CreateTicketRecordInput extends CreateTicketInput {
  secretsRedacted?: boolean;
}

export function resolveDefaultTicketsStorePath(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 8; i++) {
    if (existsSync(resolve(dir, "pnpm-workspace.yaml"))) {
      return resolve(dir, ".data/tickets.json");
    }
    const parent = resolve(dir, "..");
    if (parent === dir) break;
    dir = parent;
  }
  return resolve(process.cwd(), ".data/tickets.json");
}

function parseTicketsArray(items: unknown[]): TriageTicket[] {
  return items
    .map((item) => TriageTicketSchema.safeParse(item))
    .filter(
      (parsed): parsed is { success: true; data: TriageTicket } =>
        parsed.success,
    )
    .map((parsed) => parsed.data);
}

export class TicketStore {
  private readonly filePath: string;
  private readonly maxPendingAnalyses: number;
  private tickets: TriageTicket[] = [];
  private pendingAnalyses = new Map<string, PostCallAnalysis>();

  constructor(filePath?: string, options: TicketStoreOptions = {}) {
    this.filePath = filePath ?? resolveDefaultTicketsStorePath();
    this.maxPendingAnalyses = Math.max(
      0,
      options.maxPendingAnalyses ?? DEFAULT_MAX_PENDING_ANALYSES,
    );
    this.load();
  }

  private prunePendingAnalyses(): void {
    const overflow = this.pendingAnalyses.size - this.maxPendingAnalyses;
    if (overflow <= 0) {
      return;
    }

    const entries = [...this.pendingAnalyses.entries()].map(
      ([conversationId, analysis], index) => ({
        conversationId,
        receivedAt: analysis.receivedAt,
        receivedAtMs: Date.parse(analysis.receivedAt),
        index,
      }),
    );

    entries.sort((a, b) => {
      const bothValidDates =
        !Number.isNaN(a.receivedAtMs) && !Number.isNaN(b.receivedAtMs);
      if (bothValidDates && a.receivedAtMs !== b.receivedAtMs) {
        return a.receivedAtMs - b.receivedAtMs;
      }
      const lexical = a.receivedAt.localeCompare(b.receivedAt);
      if (lexical !== 0) {
        return lexical;
      }
      return a.index - b.index;
    });

    for (let i = 0; i < overflow; i++) {
      const victim = entries[i];
      if (victim) {
        this.pendingAnalyses.delete(victim.conversationId);
      }
    }
  }

  get path(): string {
    return this.filePath;
  }

  private backupCorruptFile(reason: unknown): void {
    const backupPath = `${this.filePath}.corrupt.${Date.now()}`;
    console.warn(
      `[TicketStore] Corrupt store at ${this.filePath}; backing up to ${backupPath}:`,
      reason instanceof Error ? reason.message : reason,
    );
    try {
      renameSync(this.filePath, backupPath);
    } catch (backupError) {
      console.warn(
        `[TicketStore] Failed to back up corrupt store ${this.filePath}:`,
        backupError instanceof Error ? backupError.message : backupError,
      );
    }
  }

  private load(): void {
    if (!existsSync(this.filePath)) {
      this.tickets = [];
      this.pendingAnalyses.clear();
      return;
    }

    try {
      const raw = JSON.parse(readFileSync(this.filePath, "utf8")) as unknown;

      // Backwards compatibility with legacy raw TriageTicket[] format.
      if (Array.isArray(raw)) {
        this.tickets = parseTicketsArray(raw);
        this.pendingAnalyses.clear();
        return;
      }

      if (
        raw !== null &&
        typeof raw === "object" &&
        "tickets" in raw &&
        Array.isArray((raw as { tickets: unknown }).tickets)
      ) {
        const obj = raw as {
          tickets: unknown[];
          pendingAnalyses?: unknown;
        };
        this.tickets = parseTicketsArray(obj.tickets);
        this.pendingAnalyses.clear();

        if (
          obj.pendingAnalyses !== null &&
          obj.pendingAnalyses !== undefined &&
          typeof obj.pendingAnalyses === "object" &&
          !Array.isArray(obj.pendingAnalyses)
        ) {
          for (const [conversationId, value] of Object.entries(
            obj.pendingAnalyses as Record<string, unknown>,
          )) {
            const parsed = PostCallAnalysisSchema.safeParse(value);
            if (parsed.success) {
              this.pendingAnalyses.set(conversationId, parsed.data);
            }
          }
          this.prunePendingAnalyses();
        }
        return;
      }

      this.backupCorruptFile("Unexpected JSON structure");
      this.tickets = [];
      this.pendingAnalyses.clear();
    } catch (error) {
      this.backupCorruptFile(error);
      this.tickets = [];
      this.pendingAnalyses.clear();
    }
  }

  private save(): void {
    const dir = dirname(this.filePath);
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }

    const payload: PersistedStoreState = {
      version: 1,
      tickets: this.tickets,
      pendingAnalyses: Object.fromEntries(this.pendingAnalyses.entries()),
    };

    const tempPath = `${this.filePath}.${process.pid}.${randomUUID()}.tmp`;
    writeFileSync(tempPath, JSON.stringify(payload, null, 2), "utf8");
    renameSync(tempPath, this.filePath);
  }

  list(): TriageTicket[] {
    return [...this.tickets].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
  }

  getById(id: string): TriageTicket | null {
    return this.tickets.find((ticket) => ticket.id === id) ?? null;
  }

  pendingCount(): number {
    return this.pendingAnalyses.size;
  }

  update(
    id: string,
    patch: {
      status?: TicketStatus;
      resolutionNotes?: string;
      secretsRedacted?: boolean;
    },
  ): TriageTicket | null {
    const match = this.tickets.find((ticket) => ticket.id === id);
    if (!match) {
      return null;
    }

    if (patch.status !== undefined) {
      match.status = patch.status;
    }
    if (patch.resolutionNotes !== undefined) {
      match.resolutionNotes = patch.resolutionNotes || undefined;
    }
    if (patch.secretsRedacted) {
      match.secretsRedacted = true;
    }
    match.updatedAt = new Date().toISOString();

    this.save();
    return match;
  }

  delete(id: string): boolean {
    const index = this.tickets.findIndex((ticket) => ticket.id === id);
    if (index === -1) {
      return false;
    }
    this.tickets.splice(index, 1);
    this.save();
    return true;
  }

  create(input: CreateTicketRecordInput): TriageTicket {
    const decision = determineSeverityAndQueue({
      productArea: input.productArea,
      issueCategory: input.issueCategory,
      environment: input.environment,
      planTier: input.planTier,
      errorCode: input.errorCode,
      impactSummary: input.impactSummary,
    });

    const conversationId = input.conversationId || undefined;
    const bufferedAnalysis = conversationId
      ? this.pendingAnalyses.get(conversationId)
      : undefined;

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
      conversationId,
      secretsRedacted: input.secretsRedacted || undefined,
      postCallAnalysis: bufferedAnalysis,
    };

    if (conversationId && bufferedAnalysis) {
      this.pendingAnalyses.delete(conversationId);
    }

    this.tickets.unshift(ticket);
    this.save();
    return ticket;
  }

  attachPostCallAnalysis(analysis: PostCallAnalysis): AttachAnalysisResult {
    const match = this.tickets.find(
      (ticket) => ticket.conversationId === analysis.conversationId,
    );
    if (!match) {
      this.pendingAnalyses.delete(analysis.conversationId);
      this.pendingAnalyses.set(analysis.conversationId, analysis);
      this.prunePendingAnalyses();
      this.save();
      return { matchedTicket: null, buffered: true };
    }

    match.postCallAnalysis = analysis;
    this.pendingAnalyses.delete(analysis.conversationId);
    this.save();
    return { matchedTicket: match, buffered: false };
  }
}
