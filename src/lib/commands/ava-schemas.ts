import { z } from "zod";
import {
  ApprovalDecisionType,
  ApprovalRequestType,
  ConversationMemoryCategory,
  ConversationState,
  ExecutionQueueStatus,
  HandoffUrgency,
} from "@/generated/prisma/enums";

const optionalId = z
  .string()
  .trim()
  .optional()
  .transform((value) => value || undefined);

export const createConversationWorkflowSchema = z.object({
  leadId: z.string().min(1),
  decisionPlanId: optionalId,
});

export const transitionConversationSchema = z.object({
  workflowId: z.string().min(1),
  expectedVersion: z.number().int().positive(),
  toState: z.enum(ConversationState),
  reason: z.string().trim().min(3).max(500),
});

export const requestApprovalSchema = z
  .object({
    leadId: z.string().min(1),
    type: z.enum(ApprovalRequestType),
    decisionPlanId: optionalId,
    plannedAgencyZoomCommandId: optionalId,
    workflowId: optionalId,
    reason: z.string().trim().min(3).max(1000),
  })
  .superRefine((value, context) => {
    if (
      value.type === ApprovalRequestType.AGENCY_ZOOM_COMMAND_EXECUTION &&
      !value.plannedAgencyZoomCommandId
    ) {
      context.addIssue({
        code: "custom",
        path: ["plannedAgencyZoomCommandId"],
        message: "A planned AgencyZoom command is required.",
      });
    }
    if (value.type === ApprovalRequestType.CALL_PLAN && !value.decisionPlanId) {
      context.addIssue({
        code: "custom",
        path: ["decisionPlanId"],
        message: "A decision plan is required.",
      });
    }
  });

export const decideApprovalSchema = z.object({
  approvalRequestId: z.string().min(1),
  decisionType: z.enum(ApprovalDecisionType),
  reason: z.string().trim().min(3).max(1000),
});

export const transitionExecutionQueueSchema = z.object({
  queueItemId: z.string().min(1),
  toStatus: z.enum(ExecutionQueueStatus),
  reason: z.string().trim().min(3).max(1000),
  errorMessage: z.string().trim().max(2000).optional(),
  nextAttemptAt: z.date().optional(),
});

export const createHandoffSchema = z.object({
  leadId: z.string().min(1),
  decisionPlanId: optionalId,
  workflowId: optionalId,
  reason: z.string().trim().min(3).max(500),
  urgency: z.enum(HandoffUrgency),
  summary: z.string().trim().min(3).max(3000),
  assignedToUserId: optionalId,
});

export const appendConversationMemorySchema = z.object({
  leadId: z.string().min(1),
  workflowId: optionalId,
  category: z.enum(ConversationMemoryCategory),
  summary: z.string().trim().min(2).max(1000),
  details: z.string().trim().max(3000).optional(),
  source: z.string().trim().min(2).max(200),
});

export type CreateConversationWorkflowInput = z.input<
  typeof createConversationWorkflowSchema
>;
export type TransitionConversationInput = z.input<
  typeof transitionConversationSchema
>;
export type RequestApprovalInput = z.input<typeof requestApprovalSchema>;
export type DecideApprovalInput = z.input<typeof decideApprovalSchema>;
export type TransitionExecutionQueueInput = z.input<
  typeof transitionExecutionQueueSchema
>;
export type CreateHandoffInput = z.input<typeof createHandoffSchema>;
export type AppendConversationMemoryInput = z.input<
  typeof appendConversationMemorySchema
>;
