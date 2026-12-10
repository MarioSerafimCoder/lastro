import { z } from "zod";

export const intelligenceStates = [
  "available", "confirmed_zero", "pending", "unavailable", "delayed",
  "error", "privacy", "insufficient", "quota_blocked", "conditioned",
] as const;
export const evidenceLevels = ["insufficient", "initial", "repeated", "strategic"] as const;
export const scopes = ["all", "portfolio", "blog", "services", "projects"] as const;
export const clusters = ["C1", "C2", "C3", "C4"] as const;
export const audienceDimensionSchema = z.enum(["acquisition", "country", "city", "device", "landing", "language", "returning"]);
export type AudienceDimension = z.infer<typeof audienceDimensionSchema>;
export const intelligenceSourceSchema = z.enum(["ga4", "gsc", "studio", "derived"]);
export const periodSchema = z.object({
  start: z.iso.date(), end: z.iso.date(), timeZone: z.string().min(1).max(64),
}).strict().refine((p) => p.start <= p.end, { message: "Período invertido." });
export const measureSchema = z.object({
  metric: z.string().min(1).max(80), value: z.number().finite().nullable(),
  state: z.enum(intelligenceStates),
  unit: z.enum(["users", "sessions", "views", "events", "clicks", "impressions", "seconds", "ratio", "position", "views/article-day"]),
  numerator: z.number().finite().optional(), denominator: z.number().finite().nonnegative().optional(),
}).strict().refine((m) => m.denominator !== 0 || m.value === null, { message: "Denominador zero exige valor nulo." });
export const intelligenceFiltersSchema = z.object({
  start: z.iso.date().optional(), end: z.iso.date().optional(),
  days: z.union([z.literal(7), z.literal(28), z.literal(90)]).default(28),
  scope: z.enum(scopes).default("all"),
}).strict().refine((f) => (!f.start && !f.end) || (!!f.start && !!f.end && f.start <= f.end), { message: "Informe início e fim válidos." }).refine((f) => !f.start || (Date.parse(f.end!) - Date.parse(f.start)) / 86400000 < 90, { message: "O período personalizado deve ter no máximo 90 dias." });
export const coverageSchema = z.object({
  complete: z.boolean(), truncated: z.boolean(), privacy: z.boolean(), sampled: z.boolean(),
  rowCount: z.number().int().nonnegative().nullable(), returnedRows: z.number().int().nonnegative(),
  sourceTimeZone: z.string().max(64).nullable(), limitations: z.array(z.string().max(300)).max(20),
}).strict();
export const envelopeSchema = z.object({
  version: z.literal("intelligence-1.0"), state: z.enum(intelligenceStates), filterHash: z.string().max(128),
  requested: periodSchema, effective: periodSchema.nullable(), previous: periodSchema.nullable(),
  fetchedAt: z.iso.datetime().nullable(), expiresAt: z.iso.datetime().nullable(), stale: z.boolean(),
  source: intelligenceSourceSchema, snapshotId: z.string().max(180).nullable(), coverage: coverageSchema,
  data: z.unknown().nullable(), errorCode: z.string().max(80).nullable(), retryAt: z.iso.datetime().nullable(),
}).strict();
export const insightEvidenceSnapshotSchema = z.object({
  id: z.string().min(1).max(180), source: intelligenceSourceSchema, state: z.enum(intelligenceStates),
  complete: z.boolean(), truncated: z.boolean(), privacy: z.boolean(), sampled: z.boolean(),
  rowCount: z.number().int().nonnegative().nullable(), returnedRows: z.number().int().nonnegative(),
  timeZone: z.string().max(64).nullable(), limitations: z.array(z.string().max(300)).max(10),
}).strict();
const evidenceValueSchema = z.union([z.number().finite(), z.string().max(500), z.boolean(), z.null()]);
export const insightEvidenceSchema = z.object({
  snapshotIds: z.array(z.string().max(180)).max(12), rowKeys: z.array(z.string().max(240)).max(50),
  values: z.record(z.string().max(80), evidenceValueSchema),
  denominators: z.record(z.string().max(80), z.number().finite().nonnegative()),
  effectivePeriods: z.array(periodSchema).max(8), filters: z.record(z.string().max(80), evidenceValueSchema),
  coverage: z.array(insightEvidenceSnapshotSchema).max(12), strategyVersion: z.string().max(120).nullable(),
}).strict();
export const insightSchema = z.object({
  id: z.string().min(1).max(180), ruleId: z.string().regex(/^R0[1-9]$/), ruleVersion: z.string().min(1).max(32),
  maturity: z.enum(evidenceLevels), evidenceIds: z.array(z.string().max(180)).max(50), periods: z.array(periodSchema).max(2),
  changed: z.string().max(500), interpretation: z.string().max(1000), action: z.string().max(1000),
  limitations: z.array(z.string().max(500)).max(10), articleIds: z.array(z.string().max(180)).max(50),
  keywordIds: z.array(z.string().max(120)).max(50), briefId: z.string().max(120).nullable(),
  evidence: insightEvidenceSchema.optional(),
}).strict();
export const classificationInputSchema = z.object({
  expectedRevision: z.number().int().nonnegative(), cluster: z.enum(clusters).nullable(),
  topicId: z.string().max(120).nullable(), originVersion: z.string().min(1).max(120), reason: z.string().trim().min(1).max(300),
  evidenceIds: z.array(z.string().max(180)).max(10),
}).strict();
export const insightDecisionSchema = z.object({
  expectedRevision: z.number().int().nonnegative(), action: z.enum(["accepted", "dismissed"]), reason: z.string().trim().max(300).default(""),
}).strict();
export type IntelligenceState = typeof intelligenceStates[number];
export type EvidenceLevel = typeof evidenceLevels[number];
export type IntelligenceFilters = z.infer<typeof intelligenceFiltersSchema>;
export type IntelligenceEnvelope<T = unknown> = Omit<z.infer<typeof envelopeSchema>, "data"> & { data: T | null };
export type IntelligenceInsight = z.infer<typeof insightSchema>;
