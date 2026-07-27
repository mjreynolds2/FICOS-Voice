"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  AnswerState,
  ApprovalDecisionType,
  ApprovalRequestType,
  ConsentStatus,
  ConversationMemoryCategory,
  ConversationState,
  ContactMethod,
  HandoffUrgency,
  LeadProductType,
  LeadStatus,
} from "@/generated/prisma/client";
import { requireAgencyContext } from "@/lib/auth/agency-context";
import {
  archiveLead,
  assignLead,
  changeLeadStatus,
  createLead,
  recordConsent,
  restoreLead,
  scheduleCallback,
  updateAutoIntake,
  updateHomeIntake,
  updateLead,
  upsertContact,
  upsertDriver,
  upsertVehicle,
} from "@/lib/commands/lead-service";
import { generateAndSaveDecisionPlan } from "@/lib/commands/decision-plan-service";
import {
  appendConversationMemory,
  createConversationWorkflow,
  createLicensedAgentHandoff,
  decideApproval,
  requestApproval,
  transitionConversation,
} from "@/lib/commands/ava-operating-service";
import {
  AuthorizationError,
  ConflictError,
  DuplicateLeadError,
  InvalidApprovalDecisionError,
  InvalidTransitionError,
  NotFoundError,
} from "@/lib/commands/errors";
import { prisma } from "@/lib/prisma";

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function optionalText(formData: FormData, key: string): string | undefined {
  return text(formData, key) || undefined;
}

function optionalNumber(formData: FormData, key: string): number | undefined {
  const value = optionalText(formData, key);
  if (!value) {
    return undefined;
  }
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function checked(formData: FormData, key: string): boolean {
  return formData.get(key) === "on";
}

function commandContext(
  context: Awaited<ReturnType<typeof requireAgencyContext>>,
) {
  return { agencyId: context.agencyId, userId: context.userId };
}

function messageFor(error: unknown): string {
  if (
    error instanceof AuthorizationError ||
    error instanceof ConflictError ||
    error instanceof InvalidApprovalDecisionError ||
    error instanceof InvalidTransitionError ||
    error instanceof NotFoundError
  ) {
    return error.message;
  }
  if (error instanceof Error && error.name === "ZodError") {
    return "Please review the submitted values and try again.";
  }
  return "The operation could not be completed.";
}

function leadDestination(leadId: string, notice?: string, error?: string) {
  const params = new URLSearchParams();
  if (notice) params.set("notice", notice);
  if (error) params.set("error", error);
  return `/dashboard/leads/${leadId}?${params.toString()}`;
}

function texasDateTime(value: string): Date {
  const utcGuess = new Date(`${value}:00Z`);
  const zonePart = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    timeZoneName: "shortOffset",
  })
    .formatToParts(utcGuess)
    .find((part) => part.type === "timeZoneName")?.value;
  const match = zonePart?.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
  const sign = match?.[1] ?? "-";
  const hours = (match?.[2] ?? "6").padStart(2, "0");
  const minutes = match?.[3] ?? "00";
  return new Date(`${value}:00${sign}${hours}:${minutes}`);
}

export async function createLeadAction(formData: FormData) {
  const context = await requireAgencyContext();
  let createdLeadId: string;
  try {
    const lead = await createLead(prisma, commandContext(context), {
      firstName: text(formData, "firstName"),
      lastName: text(formData, "lastName"),
      phone: optionalText(formData, "phone"),
      email: optionalText(formData, "email"),
      source: optionalText(formData, "source"),
      texasCounty: optionalText(formData, "texasCounty"),
      notes: optionalText(formData, "notes"),
      assignedToId: optionalText(formData, "assignedToId"),
      explicitProductType: text(
        formData,
        "explicitProductType",
      ) as LeadProductType,
    });
    revalidatePath("/dashboard");
    createdLeadId = lead.id;
  } catch (error) {
    if (error instanceof DuplicateLeadError) {
      redirect(
        leadDestination(
          error.leadId,
          "Matching lead already exists; duplicate creation was prevented",
        ),
      );
    }
    redirect(
      `/dashboard/leads/new?error=${encodeURIComponent(messageFor(error))}`,
    );
  }
  redirect(leadDestination(createdLeadId, "Lead created"));
}

export async function updateLeadAction(formData: FormData) {
  const context = await requireAgencyContext();
  const leadId = text(formData, "leadId");
  try {
    await updateLead(prisma, commandContext(context), {
      leadId,
      expectedVersion: Number(text(formData, "expectedVersion")),
      firstName: text(formData, "firstName"),
      lastName: text(formData, "lastName"),
      source: optionalText(formData, "source"),
      texasCounty: optionalText(formData, "texasCounty"),
      notes: optionalText(formData, "notes"),
      explicitProductType: text(
        formData,
        "explicitProductType",
      ) as LeadProductType,
    });
    revalidatePath("/dashboard");
    revalidatePath(`/dashboard/leads/${leadId}`);
  } catch (error) {
    redirect(
      `/dashboard/leads/${leadId}/edit?error=${encodeURIComponent(messageFor(error))}`,
    );
  }
  redirect(leadDestination(leadId, "Lead updated"));
}

export async function archiveLeadAction(formData: FormData) {
  const context = await requireAgencyContext();
  const leadId = text(formData, "leadId");
  try {
    await archiveLead(prisma, commandContext(context), { leadId });
    revalidatePath("/dashboard");
    revalidatePath(`/dashboard/leads/${leadId}`);
  } catch (error) {
    redirect(leadDestination(leadId, undefined, messageFor(error)));
  }
  redirect(leadDestination(leadId, "Lead archived"));
}

export async function restoreLeadAction(formData: FormData) {
  const context = await requireAgencyContext();
  const leadId = text(formData, "leadId");
  try {
    await restoreLead(prisma, commandContext(context), { leadId });
    revalidatePath("/dashboard");
    revalidatePath(`/dashboard/leads/${leadId}`);
  } catch (error) {
    redirect(leadDestination(leadId, undefined, messageFor(error)));
  }
  redirect(leadDestination(leadId, "Lead restored"));
}

export async function generateDecisionPlanAction(formData: FormData) {
  const context = await requireAgencyContext();
  const leadId = text(formData, "leadId");
  let planVersion: number;
  try {
    const result = await generateAndSaveDecisionPlan(
      prisma,
      commandContext(context),
      leadId,
    );
    planVersion = result.plan.planVersion;
    revalidatePath(`/dashboard/leads/${leadId}`);
    revalidatePath("/dashboard");
  } catch (error) {
    redirect(leadDestination(leadId, undefined, messageFor(error)));
  }
  redirect(
    leadDestination(
      leadId,
      `Deterministic call plan v${planVersion} generated`,
    ),
  );
}

export async function assignLeadAction(formData: FormData) {
  const context = await requireAgencyContext();
  const leadId = text(formData, "leadId");
  try {
    await assignLead(prisma, commandContext(context), {
      leadId,
      assignedToId: optionalText(formData, "assignedToId") ?? null,
    });
    revalidatePath("/dashboard");
    revalidatePath(`/dashboard/leads/${leadId}`);
  } catch (error) {
    redirect(leadDestination(leadId, undefined, messageFor(error)));
  }
  redirect(leadDestination(leadId, "Assignment updated"));
}

export async function changeLeadStatusAction(formData: FormData) {
  const context = await requireAgencyContext();
  const leadId = text(formData, "leadId");
  try {
    await changeLeadStatus(prisma, commandContext(context), {
      leadId,
      status: text(formData, "status") as LeadStatus,
    });
    revalidatePath("/dashboard");
    revalidatePath(`/dashboard/leads/${leadId}`);
  } catch (error) {
    redirect(leadDestination(leadId, undefined, messageFor(error)));
  }
  redirect(leadDestination(leadId, "Status updated"));
}

export async function recordConsentAction(formData: FormData) {
  const context = await requireAgencyContext();
  const leadId = text(formData, "leadId");
  try {
    await recordConsent(prisma, commandContext(context), {
      leadId,
      contactId: optionalText(formData, "contactId"),
      method: text(formData, "method") as ContactMethod,
      status: text(formData, "status") as ConsentStatus,
      source: text(formData, "source"),
      notes: optionalText(formData, "notes"),
    });
    revalidatePath(`/dashboard/leads/${leadId}`);
    revalidatePath("/dashboard");
  } catch (error) {
    redirect(leadDestination(leadId, undefined, messageFor(error)));
  }
  redirect(leadDestination(leadId, "Consent history appended"));
}

export async function upsertContactAction(formData: FormData) {
  const context = await requireAgencyContext();
  const leadId = text(formData, "leadId");
  try {
    await upsertContact(prisma, commandContext(context), {
      leadId,
      contactId: optionalText(formData, "contactId"),
      method: text(formData, "method") as ContactMethod,
      value: text(formData, "value"),
      label: optionalText(formData, "label"),
      isPrimary: checked(formData, "isPrimary"),
    });
    revalidatePath(`/dashboard/leads/${leadId}`);
    revalidatePath("/dashboard");
  } catch (error) {
    if (error instanceof DuplicateLeadError) {
      redirect(
        leadDestination(
          leadId,
          undefined,
          "That contact information belongs to another active lead.",
        ),
      );
    }
    redirect(leadDestination(leadId, undefined, messageFor(error)));
  }
  redirect(leadDestination(leadId, "Contact information saved"));
}

export async function upsertDriverAction(formData: FormData) {
  const context = await requireAgencyContext();
  const leadId = text(formData, "leadId");
  try {
    await upsertDriver(prisma, commandContext(context), {
      leadId,
      driverId: optionalText(formData, "driverId"),
      firstName: text(formData, "firstName"),
      lastName: text(formData, "lastName"),
      dateOfBirth: optionalText(formData, "dateOfBirth"),
      dateOfBirthState: text(formData, "dateOfBirthState") as AnswerState,
      licenseStateState: text(formData, "licenseStateState") as AnswerState,
      licenseNumber: optionalText(formData, "licenseNumber"),
      licenseNumberState: text(formData, "licenseNumberState") as AnswerState,
      isPrimary: checked(formData, "isPrimary"),
    });
    revalidatePath(`/dashboard/leads/${leadId}`);
    revalidatePath("/dashboard");
  } catch (error) {
    redirect(leadDestination(leadId, undefined, messageFor(error)));
  }
  redirect(leadDestination(leadId, "Driver saved"));
}

export async function upsertVehicleAction(formData: FormData) {
  const context = await requireAgencyContext();
  const leadId = text(formData, "leadId");
  try {
    await upsertVehicle(prisma, commandContext(context), {
      leadId,
      vehicleId: optionalText(formData, "vehicleId"),
      year: optionalNumber(formData, "year"),
      yearState: text(formData, "yearState") as AnswerState,
      make: optionalText(formData, "make"),
      makeState: text(formData, "makeState") as AnswerState,
      model: optionalText(formData, "model"),
      modelState: text(formData, "modelState") as AnswerState,
      vin: optionalText(formData, "vin"),
      vinState: text(formData, "vinState") as AnswerState,
      ownership: optionalText(formData, "ownership"),
      primaryUse: optionalText(formData, "primaryUse"),
      annualMileage: optionalNumber(formData, "annualMileage"),
    });
    revalidatePath(`/dashboard/leads/${leadId}`);
    revalidatePath("/dashboard");
  } catch (error) {
    redirect(leadDestination(leadId, undefined, messageFor(error)));
  }
  redirect(leadDestination(leadId, "Vehicle saved"));
}

export async function updateHomeIntakeAction(formData: FormData) {
  const context = await requireAgencyContext();
  const leadId = text(formData, "leadId");
  try {
    await updateHomeIntake(prisma, commandContext(context), {
      leadId,
      propertyAddressLine1: optionalText(formData, "propertyAddressLine1"),
      propertyAddressState: text(
        formData,
        "propertyAddressState",
      ) as AnswerState,
      propertyCity: optionalText(formData, "propertyCity"),
      propertyCityState: text(formData, "propertyCityState") as AnswerState,
      propertyPostalCode: optionalText(formData, "propertyPostalCode"),
      propertyPostalCodeState: text(
        formData,
        "propertyPostalCodeState",
      ) as AnswerState,
      texasCounty: optionalText(formData, "texasCounty"),
      texasCountyState: text(formData, "texasCountyState") as AnswerState,
      dwellingUse: optionalText(formData, "dwellingUse"),
      dwellingUseState: text(formData, "dwellingUseState") as AnswerState,
      ownership: optionalText(formData, "ownership"),
      ownershipState: text(formData, "ownershipState") as AnswerState,
      constructionType: optionalText(formData, "constructionType"),
      constructionTypeState: text(
        formData,
        "constructionTypeState",
      ) as AnswerState,
      yearBuilt: optionalNumber(formData, "yearBuilt"),
      yearBuiltState: text(formData, "yearBuiltState") as AnswerState,
      squareFeet: optionalNumber(formData, "squareFeet"),
      squareFeetState: text(formData, "squareFeetState") as AnswerState,
      roofYear: optionalNumber(formData, "roofYear"),
      roofYearState: text(formData, "roofYearState") as AnswerState,
      currentlyInsured:
        optionalText(formData, "currentlyInsured") === undefined
          ? undefined
          : text(formData, "currentlyInsured") === "true",
      currentlyInsuredState: text(
        formData,
        "currentlyInsuredState",
      ) as AnswerState,
      currentCarrier: optionalText(formData, "currentCarrier"),
      currentCarrierState: text(formData, "currentCarrierState") as AnswerState,
      desiredEffectiveDate: optionalText(formData, "desiredEffectiveDate"),
      desiredEffectiveState: text(
        formData,
        "desiredEffectiveState",
      ) as AnswerState,
      coverageNotes: optionalText(formData, "coverageNotes"),
    });
    revalidatePath(`/dashboard/leads/${leadId}`);
    revalidatePath("/dashboard");
  } catch (error) {
    redirect(leadDestination(leadId, undefined, messageFor(error)));
  }
  redirect(leadDestination(leadId, "Texas home intake saved"));
}

export async function updateAutoIntakeAction(formData: FormData) {
  const context = await requireAgencyContext();
  const leadId = text(formData, "leadId");
  try {
    await updateAutoIntake(prisma, commandContext(context), {
      leadId,
      currentlyInsured:
        optionalText(formData, "currentlyInsured") === undefined
          ? undefined
          : text(formData, "currentlyInsured") === "true",
      currentlyInsuredState: text(
        formData,
        "currentlyInsuredState",
      ) as AnswerState,
      currentCarrier: optionalText(formData, "currentCarrier"),
      currentCarrierState: text(formData, "currentCarrierState") as AnswerState,
      policyExpirationDate: optionalText(formData, "policyExpirationDate"),
      policyExpirationState: text(
        formData,
        "policyExpirationState",
      ) as AnswerState,
      desiredEffectiveDate: optionalText(formData, "desiredEffectiveDate"),
      desiredEffectiveState: text(
        formData,
        "desiredEffectiveState",
      ) as AnswerState,
      garagingAddressLine1: optionalText(formData, "garagingAddressLine1"),
      garagingAddressState: text(
        formData,
        "garagingAddressState",
      ) as AnswerState,
      garagingCity: optionalText(formData, "garagingCity"),
      garagingCityState: text(formData, "garagingCityState") as AnswerState,
      garagingPostalCode: optionalText(formData, "garagingPostalCode"),
      garagingPostalCodeState: text(
        formData,
        "garagingPostalCodeState",
      ) as AnswerState,
      coverageNotes: optionalText(formData, "coverageNotes"),
    });
    revalidatePath(`/dashboard/leads/${leadId}`);
    revalidatePath("/dashboard");
  } catch (error) {
    redirect(leadDestination(leadId, undefined, messageFor(error)));
  }
  redirect(leadDestination(leadId, "Texas auto intake saved"));
}

export async function scheduleCallbackAction(formData: FormData) {
  const context = await requireAgencyContext();
  const leadId = text(formData, "leadId");
  try {
    await scheduleCallback(prisma, commandContext(context), {
      leadId,
      dueAt: texasDateTime(text(formData, "dueAt")),
      title: text(formData, "title"),
    });
    revalidatePath(`/dashboard/leads/${leadId}`);
    revalidatePath("/dashboard");
  } catch (error) {
    redirect(leadDestination(leadId, undefined, messageFor(error)));
  }
  redirect(leadDestination(leadId, "Callback scheduled"));
}

export async function createConversationWorkflowAction(formData: FormData) {
  const context = await requireAgencyContext();
  const leadId = text(formData, "leadId");
  try {
    await createConversationWorkflow(prisma, commandContext(context), {
      leadId,
      decisionPlanId: optionalText(formData, "decisionPlanId"),
    });
    revalidatePath(`/dashboard/leads/${leadId}`);
    revalidatePath("/dashboard");
  } catch (error) {
    redirect(leadDestination(leadId, undefined, messageFor(error)));
  }
  redirect(leadDestination(leadId, "Local conversation workflow created"));
}

export async function transitionConversationAction(formData: FormData) {
  const context = await requireAgencyContext();
  const leadId = text(formData, "leadId");
  try {
    await transitionConversation(prisma, commandContext(context), {
      workflowId: text(formData, "workflowId"),
      expectedVersion: Number(text(formData, "expectedVersion")),
      toState: text(formData, "toState") as ConversationState,
      reason: text(formData, "reason"),
    });
    revalidatePath(`/dashboard/leads/${leadId}`);
    revalidatePath("/dashboard");
  } catch (error) {
    redirect(leadDestination(leadId, undefined, messageFor(error)));
  }
  redirect(leadDestination(leadId, "Conversation state recorded"));
}

export async function requestApprovalAction(formData: FormData) {
  const context = await requireAgencyContext();
  const leadId = text(formData, "leadId");
  try {
    await requestApproval(prisma, commandContext(context), {
      leadId,
      type: text(formData, "type") as ApprovalRequestType,
      decisionPlanId: optionalText(formData, "decisionPlanId"),
      plannedAgencyZoomCommandId: optionalText(
        formData,
        "plannedAgencyZoomCommandId",
      ),
      workflowId: optionalText(formData, "workflowId"),
      reason: text(formData, "reason"),
    });
    revalidatePath(`/dashboard/leads/${leadId}`);
    revalidatePath("/dashboard");
  } catch (error) {
    redirect(leadDestination(leadId, undefined, messageFor(error)));
  }
  redirect(leadDestination(leadId, "Human approval requested"));
}

export async function decideApprovalAction(formData: FormData) {
  const context = await requireAgencyContext();
  const leadId = text(formData, "leadId");
  try {
    await decideApproval(prisma, commandContext(context), {
      approvalRequestId: text(formData, "approvalRequestId"),
      decisionType: text(formData, "decisionType") as ApprovalDecisionType,
      reason: text(formData, "reason"),
    });
    revalidatePath(`/dashboard/leads/${leadId}`);
    revalidatePath("/dashboard");
  } catch (error) {
    redirect(leadDestination(leadId, undefined, messageFor(error)));
  }
  redirect(leadDestination(leadId, "Approval decision recorded"));
}

export async function createHandoffAction(formData: FormData) {
  const context = await requireAgencyContext();
  const leadId = text(formData, "leadId");
  try {
    await createLicensedAgentHandoff(prisma, commandContext(context), {
      leadId,
      decisionPlanId: optionalText(formData, "decisionPlanId"),
      workflowId: optionalText(formData, "workflowId"),
      reason: text(formData, "reason"),
      urgency: text(formData, "urgency") as HandoffUrgency,
      summary: text(formData, "summary"),
      assignedToUserId: optionalText(formData, "assignedToUserId"),
    });
    revalidatePath(`/dashboard/leads/${leadId}`);
    revalidatePath("/dashboard");
  } catch (error) {
    redirect(leadDestination(leadId, undefined, messageFor(error)));
  }
  redirect(
    leadDestination(leadId, "Structured licensed-agent handoff created"),
  );
}

export async function appendConversationMemoryAction(formData: FormData) {
  const context = await requireAgencyContext();
  const leadId = text(formData, "leadId");
  try {
    await appendConversationMemory(prisma, commandContext(context), {
      leadId,
      workflowId: optionalText(formData, "workflowId"),
      category: text(formData, "category") as ConversationMemoryCategory,
      summary: text(formData, "summary"),
      details: optionalText(formData, "details"),
      source: text(formData, "source"),
    });
    revalidatePath(`/dashboard/leads/${leadId}`);
  } catch (error) {
    redirect(leadDestination(leadId, undefined, messageFor(error)));
  }
  redirect(leadDestination(leadId, "Conversation memory appended"));
}
