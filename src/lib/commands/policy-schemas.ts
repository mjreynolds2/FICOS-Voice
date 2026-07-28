import { z } from "zod";
import { AvaPolicyCategory } from "@/generated/prisma/enums";

const optionalDate = z.date().optional().nullable();
const policyConfiguration = z.record(z.string(), z.unknown());

export const createPolicyVersionSchema = z.object({
  stableKey: z
    .string()
    .trim()
    .min(3)
    .max(120)
    .regex(/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/),
  category: z.enum(AvaPolicyCategory),
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().min(3).max(2000),
  configuration: policyConfiguration,
  effectiveDate: optionalDate,
  expirationDate: optionalDate,
  enabled: z.boolean().default(true),
  basedOnPolicyId: z.string().trim().optional(),
});

export const updatePolicyDraftSchema = z.object({
  policyId: z.string().min(1),
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().min(3).max(2000),
  configuration: policyConfiguration,
  effectiveDate: optionalDate,
  expirationDate: optionalDate,
  enabled: z.boolean(),
});

export const policyReasonSchema = z.object({
  policyId: z.string().min(1),
  reason: z.string().trim().min(3).max(1000),
});

export const reviewPolicySchema = policyReasonSchema.extend({
  decision: z.enum(["APPROVE", "REQUEST_CHANGES", "REJECT"]),
});

export const schedulePolicySchema = policyReasonSchema.extend({
  activationAt: z.date(),
});

export const activatePolicySchema = policyReasonSchema.extend({
  emergencyOverride: z.boolean().default(false),
});

export type CreatePolicyVersionInput = z.input<
  typeof createPolicyVersionSchema
>;
export type UpdatePolicyDraftInput = z.input<typeof updatePolicyDraftSchema>;
export type PolicyReasonInput = z.input<typeof policyReasonSchema>;
export type ReviewPolicyInput = z.input<typeof reviewPolicySchema>;
export type SchedulePolicyInput = z.input<typeof schedulePolicySchema>;
export type ActivatePolicyInput = z.input<typeof activatePolicySchema>;
