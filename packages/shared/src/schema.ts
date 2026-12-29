import { z } from "zod";

export const SeveritySchema = z.enum(["P1", "P2", "P3", "P4"]);
export type Severity = z.infer<typeof SeveritySchema>;

export const ProductAreaSchema = z.enum([
  "elevenagents",
  "tts",
  "stt",
  "voice_cloning",
  "dubbing",
  "webhooks",
  "billing_auth",
  "other",
]);
export type ProductArea = z.infer<typeof ProductAreaSchema>;

export const IssueCategorySchema = z.enum([
  "outage_or_5xx",
  "auth_or_rate_limit",
  "audio_or_latency",
  "connection_failure",
  "webhook_failure",
  "sdk_integration",
  "billing_quota",
  "unknown",
]);
export type IssueCategory = z.infer<typeof IssueCategorySchema>;

export const PlanTierSchema = z.enum([
  "free",
  "starter",
  "creator",
  "pro",
  "scale",
  "business",
  "enterprise",
  "unknown",
]);
export type PlanTier = z.infer<typeof PlanTierSchema>;

export const EnvironmentSchema = z.enum([
  "production",
  "staging",
  "development",
  "unknown",
]);
export type Environment = z.infer<typeof EnvironmentSchema>;

export const RoutingQueueSchema = z.enum([
  "escalations-oncall",
  "tse-realtime-api",
  "tse-general",
  "support-l1",
]);
export type RoutingQueue = z.infer<typeof RoutingQueueSchema>;

export const TransportModeSchema = z.enum([
  "webrtc",
  "websocket",
  "rest",
  "webhook",
  "dashboard",
  "unknown",
]);
export type TransportMode = z.infer<typeof TransportModeSchema>;

export const TicketStatusSchema = z.enum(["open", "in_progress", "resolved"]);
export type TicketStatus = z.infer<typeof TicketStatusSchema>;

export const TriageTicketDraftSchema = z.object({
  title: z.string().max(160).optional(),
  summary: z.string().max(2000).optional(),
  productArea: ProductAreaSchema.optional(),
  issueCategory: IssueCategorySchema.optional(),
  environment: EnvironmentSchema.optional(),
  planTier: PlanTierSchema.optional(),
  errorCode: z.string().max(120).optional(),
  transportMode: TransportModeSchema.optional(),
  sdkOrClient: z.string().max(120).optional(),
  reproSteps: z.string().max(2000).optional(),
  impactSummary: z.string().max(500).optional(),
  customerEmail: z
    .string()
    .trim()
    .pipe(z.union([z.literal(""), z.string().email()]))
    .optional(),
  conversationId: z.string().max(160).optional(),
  suggestedSeverity: SeveritySchema.optional(),
});
export type TriageTicketDraft = z.infer<typeof TriageTicketDraftSchema>;

export const CreateTicketInputSchema = TriageTicketDraftSchema.extend({
  title: z.string().trim().min(3, "Title must be at least 3 characters").max(160),
  summary: z
    .string()
    .trim()
    .min(10, "Summary must be at least 10 characters")
    .max(2000),
});
export type CreateTicketInput = z.infer<typeof CreateTicketInputSchema>;

export const PostCallEvaluationSchema = z.object({
  criteriaId: z.string(),
  result: z.enum(["success", "failure", "unknown"]),
  rationale: z.string().optional(),
});
export type PostCallEvaluation = z.infer<typeof PostCallEvaluationSchema>;

export const PostCallAnalysisSchema = z.object({
  conversationId: z.string(),
  receivedAt: z.string(),
  eventType: z
    .enum(["post_call_transcription", "call_initiation_failure"])
    .optional(),
  failureReason: z.string().optional(),
  callSuccessful: z.enum(["success", "failure", "unknown"]).optional(),
  transcriptSummary: z.string().optional(),
  dataCollection: z.record(z.unknown()).default({}),
  evaluations: z.array(PostCallEvaluationSchema).default([]),
});
export type PostCallAnalysis = z.infer<typeof PostCallAnalysisSchema>;

export const UpdateTicketInputSchema = z
  .object({
    status: TicketStatusSchema.optional(),
    resolutionNotes: z.string().trim().max(2000).optional(),
  })
  .refine(
    (data) => data.status !== undefined || data.resolutionNotes !== undefined,
    { message: "At least one field (status or resolutionNotes) is required" },
  );
export type UpdateTicketInput = z.infer<typeof UpdateTicketInputSchema>;

export const TriageTicketSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  updatedAt: z.string().optional(),
  status: TicketStatusSchema,
  resolutionNotes: z.string().optional(),
  severity: SeveritySchema,
  assignedQueue: RoutingQueueSchema,
  routingReason: z.string(),
  title: z.string(),
  summary: z.string(),
  productArea: ProductAreaSchema,
  issueCategory: IssueCategorySchema,
  environment: EnvironmentSchema,
  planTier: PlanTierSchema,
  errorCode: z.string().optional(),
  transportMode: TransportModeSchema,
  sdkOrClient: z.string().optional(),
  reproSteps: z.string().optional(),
  impactSummary: z.string().optional(),
  customerEmail: z.string().optional(),
  conversationId: z.string().optional(),
  secretsRedacted: z.boolean().optional(),
  postCallAnalysis: PostCallAnalysisSchema.optional(),
});
export type TriageTicket = z.infer<typeof TriageTicketSchema>;

export const DocSuggestionSchema = z.object({
  id: z.string(),
  title: z.string(),
  url: z.string().url(),
  summary: z.string(),
  category: z.string().optional(),
});
export type DocSuggestion = z.infer<typeof DocSuggestionSchema>;
