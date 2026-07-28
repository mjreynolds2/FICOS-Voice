import { z } from "zod";
import {
  CallbackAttemptOutcome,
  CallbackStatus,
  ContactMethod,
  HandoffStatus,
  NoteConfidence,
  StructuredNoteCategory,
} from "@/generated/prisma/enums";
import { TEXAS_TIME_ZONES } from "@/lib/operations/texas-time";

export const createCallbackSchema = z.object({
  leadId: z.string().min(1),
  workflowId: z.string().optional(),
  customerRequestedAt: z.date(),
  timezone: z.enum(TEXAS_TIME_ZONES),
  reason: z.string().trim().min(3).max(1000),
  assignedToUserId: z.string().optional(),
  preferredCommunicationMethod: z.enum(ContactMethod),
  notes: z.string().trim().max(2000).optional(),
  agencyZoomCommandReferences: z
    .array(z.record(z.string(), z.unknown()))
    .default([]),
});

export const transitionCallbackSchema = z.object({
  callbackId: z.string().min(1),
  toStatus: z.enum(CallbackStatus),
  reason: z.string().trim().min(3).max(1000),
  assignedToUserId: z.string().optional(),
  customerRequestedAt: z.date().optional(),
  completionDisposition: z.string().trim().max(1000).optional(),
});

export const recordCallbackAttemptSchema = z.object({
  callbackId: z.string().min(1),
  outcome: z.enum(CallbackAttemptOutcome),
  notes: z.string().trim().max(2000).optional(),
});

export const transitionHandoffSchema = z.object({
  handoffId: z.string().min(1),
  toStatus: z.enum(HandoffStatus),
  reason: z.string().trim().min(3).max(1000),
  attemptedDestination: z.string().trim().max(250).optional(),
  acceptingEmployeeId: z.string().optional(),
  customerStatus: z.string().trim().max(250).optional(),
  transferDurationSeconds: z.number().int().min(0).max(3600).optional(),
  summaryDelivered: z.boolean().optional(),
  completionReason: z.string().trim().max(1000).optional(),
  failureReason: z.string().trim().max(1000).optional(),
  retryEligible: z.boolean().optional(),
  callbackAt: z.date().optional(),
  callbackTimezone: z.enum(TEXAS_TIME_ZONES).optional(),
});

export const createStructuredNoteSchema = z.object({
  leadId: z.string().min(1),
  workflowId: z.string().optional(),
  category: z.enum(StructuredNoteCategory),
  structuredFields: z.record(z.string(), z.unknown()),
  summary: z.string().trim().min(3).max(1000),
  confidence: z.enum(NoteConfidence),
  customerConfirmed: z.boolean(),
  agencyVisible: z.boolean().default(true),
  agencyZoomCommandMapping: z.record(z.string(), z.unknown()),
});

export type CreateCallbackInput = z.input<typeof createCallbackSchema>;
export type TransitionCallbackInput = z.input<typeof transitionCallbackSchema>;
export type RecordCallbackAttemptInput = z.input<
  typeof recordCallbackAttemptSchema
>;
export type TransitionHandoffInput = z.input<typeof transitionHandoffSchema>;
export type CreateStructuredNoteInput = z.input<
  typeof createStructuredNoteSchema
>;
