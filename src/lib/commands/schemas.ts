import { z } from "zod";
import {
  AnswerState,
  ConsentStatus,
  ContactMethod,
  LeadProductType,
  LeadStatus,
} from "@/generated/prisma/enums";

const optionalText = (maximum: number) =>
  z
    .string()
    .trim()
    .max(maximum)
    .optional()
    .transform((value) => value || undefined);

export const createLeadSchema = z
  .object({
    firstName: z.string().trim().min(1).max(80),
    lastName: z.string().trim().min(1).max(80),
    phone: optionalText(40),
    email: z
      .union([z.literal(""), z.email()])
      .optional()
      .transform((value) => value || undefined),
    source: optionalText(120),
    texasCounty: optionalText(80),
    notes: optionalText(2000),
    assignedToId: optionalText(128),
    explicitProductType: z
      .enum(LeadProductType)
      .default(LeadProductType.UNKNOWN),
  })
  .refine((value) => value.phone || value.email, {
    message: "Provide at least one phone number or email address.",
    path: ["phone"],
  });

export const updateLeadSchema = z.object({
  leadId: z.string().min(1),
  expectedVersion: z.number().int().positive(),
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  source: optionalText(120),
  texasCounty: optionalText(80),
  notes: optionalText(2000),
  explicitProductType: z.enum(LeadProductType).optional(),
});

export const leadReferenceSchema = z.object({
  leadId: z.string().min(1),
});

export const assignLeadSchema = leadReferenceSchema.extend({
  assignedToId: z.string().min(1).nullable(),
});

export const changeLeadStatusSchema = leadReferenceSchema.extend({
  status: z.enum(LeadStatus),
});

export const recordConsentSchema = leadReferenceSchema.extend({
  contactId: optionalText(128),
  method: z.enum(ContactMethod),
  status: z.enum(ConsentStatus),
  source: z.string().trim().min(2).max(120),
  notes: optionalText(1000),
});

export const upsertContactSchema = leadReferenceSchema.extend({
  contactId: optionalText(128),
  method: z.enum(ContactMethod),
  value: z.string().trim().min(3).max(200),
  label: optionalText(60),
  isPrimary: z.boolean().default(false),
});

export const upsertDriverSchema = leadReferenceSchema.extend({
  driverId: optionalText(128),
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  dateOfBirth: optionalText(20),
  dateOfBirthState: z.enum(AnswerState),
  licenseStateState: z.enum(AnswerState),
  licenseNumber: optionalText(80),
  licenseNumberState: z.enum(AnswerState),
  isPrimary: z.boolean().default(false),
});

export const upsertVehicleSchema = leadReferenceSchema.extend({
  vehicleId: optionalText(128),
  year: z.number().int().min(1900).max(2100).optional(),
  yearState: z.enum(AnswerState),
  make: optionalText(80),
  makeState: z.enum(AnswerState),
  model: optionalText(80),
  modelState: z.enum(AnswerState),
  vin: optionalText(40),
  vinState: z.enum(AnswerState),
  ownership: optionalText(80),
  primaryUse: optionalText(80),
  annualMileage: z.number().int().min(0).max(250000).optional(),
});

export const updateAutoIntakeSchema = leadReferenceSchema.extend({
  currentlyInsured: z.boolean().optional(),
  currentlyInsuredState: z.enum(AnswerState),
  currentCarrier: optionalText(120),
  currentCarrierState: z.enum(AnswerState),
  policyExpirationDate: optionalText(20),
  policyExpirationState: z.enum(AnswerState),
  desiredEffectiveDate: optionalText(20),
  desiredEffectiveState: z.enum(AnswerState),
  garagingAddressLine1: optionalText(160),
  garagingAddressState: z.enum(AnswerState),
  garagingCity: optionalText(80),
  garagingCityState: z.enum(AnswerState),
  garagingPostalCode: optionalText(10),
  garagingPostalCodeState: z.enum(AnswerState),
  coverageNotes: optionalText(2000),
});

export const updateHomeIntakeSchema = leadReferenceSchema.extend({
  propertyAddressLine1: optionalText(160),
  propertyAddressState: z.enum(AnswerState),
  propertyCity: optionalText(80),
  propertyCityState: z.enum(AnswerState),
  propertyPostalCode: optionalText(10),
  propertyPostalCodeState: z.enum(AnswerState),
  texasCounty: optionalText(80),
  texasCountyState: z.enum(AnswerState),
  dwellingUse: optionalText(80),
  dwellingUseState: z.enum(AnswerState),
  ownership: optionalText(80),
  ownershipState: z.enum(AnswerState),
  constructionType: optionalText(120),
  constructionTypeState: z.enum(AnswerState),
  yearBuilt: z.number().int().min(1800).max(2100).optional(),
  yearBuiltState: z.enum(AnswerState),
  squareFeet: z.number().int().min(1).max(100000).optional(),
  squareFeetState: z.enum(AnswerState),
  roofYear: z.number().int().min(1800).max(2100).optional(),
  roofYearState: z.enum(AnswerState),
  currentlyInsured: z.boolean().optional(),
  currentlyInsuredState: z.enum(AnswerState),
  currentCarrier: optionalText(120),
  currentCarrierState: z.enum(AnswerState),
  desiredEffectiveDate: optionalText(20),
  desiredEffectiveState: z.enum(AnswerState),
  coverageNotes: optionalText(2000),
});

export const scheduleCallbackSchema = leadReferenceSchema.extend({
  dueAt: z.date(),
  title: z.string().trim().min(2).max(160),
});

export type CreateLeadInput = z.input<typeof createLeadSchema>;
export type UpdateLeadInput = z.input<typeof updateLeadSchema>;
export type AssignLeadInput = z.input<typeof assignLeadSchema>;
export type ChangeLeadStatusInput = z.input<typeof changeLeadStatusSchema>;
export type RecordConsentInput = z.input<typeof recordConsentSchema>;
export type UpsertContactInput = z.input<typeof upsertContactSchema>;
export type UpsertDriverInput = z.input<typeof upsertDriverSchema>;
export type UpsertVehicleInput = z.input<typeof upsertVehicleSchema>;
export type UpdateAutoIntakeInput = z.input<typeof updateAutoIntakeSchema>;
export type UpdateHomeIntakeInput = z.input<typeof updateHomeIntakeSchema>;
export type ScheduleCallbackInput = z.input<typeof scheduleCallbackSchema>;
