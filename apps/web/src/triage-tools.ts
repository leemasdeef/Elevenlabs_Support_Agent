import {
  EnvironmentSchema,
  IssueCategorySchema,
  PlanTierSchema,
  ProductAreaSchema,
  SeveritySchema,
  TransportModeSchema,
  type TriageTicketDraft,
  TriageTicketDraftSchema,
} from "@triage/shared";

export interface SanitizedTriageToolResult {
  patch: Partial<TriageTicketDraft>;
  acceptedFields: string[];
  ignoredFields: string[];
}

const ENUM_SCHEMAS = {
  productArea: ProductAreaSchema,
  issueCategory: IssueCategorySchema,
  environment: EnvironmentSchema,
  planTier: PlanTierSchema,
  transportMode: TransportModeSchema,
  suggestedSeverity: SeveritySchema,
} as const;

const STRING_FIELDS = [
  "title",
  "summary",
  "errorCode",
  "sdkOrClient",
  "reproSteps",
  "impactSummary",
  "conversationId",
] as const;

function normalizeEnumValue(field: keyof typeof ENUM_SCHEMAS, raw: string): string {
  const trimmed = raw.trim();
  if (field === "suggestedSeverity") {
    return trimmed.toUpperCase();
  }
  return trimmed.toLowerCase().replace(/[\s-]+/g, "_");
}

export function sanitizeTriageToolParams(
  params: Record<string, unknown>,
): SanitizedTriageToolResult {
  const patch: Partial<TriageTicketDraft> = {};
  const acceptedFields: string[] = [];
  const ignoredFields: string[] = [];

  for (const [key, rawValue] of Object.entries(params)) {
    if (key in ENUM_SCHEMAS) {
      const enumKey = key as keyof typeof ENUM_SCHEMAS;
      if (typeof rawValue !== "string") {
        ignoredFields.push(key);
        continue;
      }
      const normalized = normalizeEnumValue(enumKey, rawValue);
      const parsed = ENUM_SCHEMAS[enumKey].safeParse(normalized);
      if (parsed.success) {
        (patch as Record<string, unknown>)[enumKey] = parsed.data;
        acceptedFields.push(key);
      } else {
        ignoredFields.push(key);
      }
      continue;
    }

    if (key === "customerEmail") {
      if (typeof rawValue !== "string") {
        ignoredFields.push(key);
        continue;
      }
      const trimmed = rawValue.trim();
      const parsed = TriageTicketDraftSchema.shape.customerEmail.safeParse(trimmed);
      if (trimmed.length > 0 && parsed.success && typeof parsed.data === "string") {
        patch.customerEmail = parsed.data;
        acceptedFields.push(key);
      } else {
        ignoredFields.push(key);
      }
      continue;
    }

    if ((STRING_FIELDS as readonly string[]).includes(key)) {
      const strKey = key as (typeof STRING_FIELDS)[number];
      if (typeof rawValue !== "string") {
        ignoredFields.push(key);
        continue;
      }
      const trimmed = rawValue.trim();
      if (trimmed.length === 0) {
        ignoredFields.push(key);
        continue;
      }
      const fieldSchema = TriageTicketDraftSchema.shape[strKey];
      const parsed = fieldSchema.safeParse(trimmed);
      if (parsed.success && typeof parsed.data === "string") {
        patch[strKey] = parsed.data;
        acceptedFields.push(key);
      } else {
        ignoredFields.push(key);
      }
      continue;
    }

    ignoredFields.push(key);
  }

  return { patch, acceptedFields, ignoredFields };
}
