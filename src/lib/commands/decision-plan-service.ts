import {
  ActorType,
  AgencyZoomCommandType,
  AuditEventType,
  ClassificationConfidence,
  ClassifiedLeadType,
  CommandExecutionTiming,
  ConsentStatus,
  PlannedCommandLifecycle,
  Prisma,
  ProductRecommendation,
  ReadinessStatus,
  type PrismaClient,
  TimelineEventType,
} from "@/generated/prisma/client";
import { AuthorizationError, NotFoundError } from "@/lib/commands/errors";
import type { CommandContext } from "@/lib/commands/lead-service";
import { createCorrelationIds } from "@/lib/observability/correlation";
import { sanitizeBusinessAuditMetadata } from "@/lib/privacy/persistence-sanitizer";
import { generateDecisionPlan } from "@/lib/decision-engine/engine";
import type { DecisionEngineInput } from "@/lib/decision-engine/types";

type Transaction = Prisma.TransactionClient;

const decisionLeadInclude = {
  contacts: true,
  consentRecords: true,
  autoIntake: {
    include: {
      drivers: true,
      vehicles: true,
    },
  },
  homeIntake: true,
  agencyZoomProfile: true,
} satisfies Prisma.LeadInclude;

type DecisionLead = Prisma.LeadGetPayload<{
  include: typeof decisionLeadInclude;
}>;

function json(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

async function assertMembership(
  db: Pick<PrismaClient, "agencyMembership"> | Transaction,
  context: CommandContext,
) {
  const membership = await db.agencyMembership.findUnique({
    where: {
      userId_agencyId: {
        userId: context.userId,
        agencyId: context.agencyId,
      },
    },
    select: { id: true },
  });
  if (!membership) throw new AuthorizationError();
}

export function buildDecisionEngineInput(
  lead: DecisionLead,
): DecisionEngineInput {
  return {
    lead: {
      id: lead.id,
      agencyId: lead.agencyId,
      firstName: lead.firstName,
      lastName: lead.lastName,
      explicitProductType: lead.explicitProductType,
      status: lead.status,
      source: lead.source,
      archivedAt: lead.archivedAt?.toISOString() ?? null,
      nextCallbackAt: lead.nextCallbackAt?.toISOString() ?? null,
      version: lead.version,
      assignedToId: lead.assignedToId,
    },
    contacts: lead.contacts.map((contact) => ({
      id: contact.id,
      method: contact.method,
      value: contact.value,
      isPrimary: contact.isPrimary,
    })),
    consentRecords: lead.consentRecords.map((record) => ({
      id: record.id,
      contactId: record.contactId,
      method: record.method,
      status: record.status,
      source: record.source,
      capturedAt: record.capturedAt.toISOString(),
    })),
    autoIntake: lead.autoIntake
      ? {
          completionState: lead.autoIntake.completionState,
          currentlyInsured: lead.autoIntake.currentlyInsured,
          currentlyInsuredState: lead.autoIntake.currentlyInsuredState,
          currentCarrierState: lead.autoIntake.currentCarrierState,
          policyExpirationState: lead.autoIntake.policyExpirationState,
          desiredEffectiveState: lead.autoIntake.desiredEffectiveState,
          garagingAddressState: lead.autoIntake.garagingAddressState,
          garagingCityState: lead.autoIntake.garagingCityState,
          garagingPostalCodeState: lead.autoIntake.garagingPostalCodeState,
          drivers: lead.autoIntake.drivers.map((driver) => ({
            firstName: driver.firstName,
            lastName: driver.lastName,
            dateOfBirthState: driver.dateOfBirthState,
            licenseStateState: driver.licenseStateState,
            licenseNumberState: driver.licenseNumberState,
          })),
          vehicles: lead.autoIntake.vehicles.map((vehicle) => ({
            yearState: vehicle.yearState,
            makeState: vehicle.makeState,
            modelState: vehicle.modelState,
            vinState: vehicle.vinState,
            ownership: vehicle.ownership,
          })),
        }
      : null,
    homeIntake: lead.homeIntake
      ? {
          completionState: lead.homeIntake.completionState,
          propertyAddressState: lead.homeIntake.propertyAddressState,
          propertyCityState: lead.homeIntake.propertyCityState,
          propertyPostalCodeState: lead.homeIntake.propertyPostalCodeState,
          dwellingUseState: lead.homeIntake.dwellingUseState,
          ownershipState: lead.homeIntake.ownershipState,
          constructionTypeState: lead.homeIntake.constructionTypeState,
          yearBuiltState: lead.homeIntake.yearBuiltState,
          squareFeetState: lead.homeIntake.squareFeetState,
          roofYearState: lead.homeIntake.roofYearState,
          currentlyInsured: lead.homeIntake.currentlyInsured,
          currentlyInsuredState: lead.homeIntake.currentlyInsuredState,
          currentCarrierState: lead.homeIntake.currentCarrierState,
          desiredEffectiveState: lead.homeIntake.desiredEffectiveState,
        }
      : null,
    agencyZoom: lead.agencyZoomProfile
      ? {
          agencyZoomLeadId: lead.agencyZoomProfile.agencyZoomLeadId,
          source: lead.agencyZoomProfile.source,
          vendorName: lead.agencyZoomProfile.vendorName,
          pipeline: lead.agencyZoomProfile.pipeline,
          stage: lead.agencyZoomProfile.stage,
          externalStatus: lead.agencyZoomProfile.externalStatus,
          externalAssignee: lead.agencyZoomProfile.externalAssignee,
          tags: lead.agencyZoomProfile.tags,
          customFields: lead.agencyZoomProfile.customFields,
          importedFieldMappings: lead.agencyZoomProfile.importedFieldMappings,
          importedFilename: lead.agencyZoomProfile.importedFilename,
          importedAt: lead.agencyZoomProfile.importedAt?.toISOString() ?? null,
          rawExternalProductType: lead.agencyZoomProfile.rawExternalProductType,
          originalImportMetadata: lead.agencyZoomProfile.originalImportMetadata,
          lastSynchronizedAt:
            lead.agencyZoomProfile.lastSynchronizedAt?.toISOString() ?? null,
          externalRecordVersion: lead.agencyZoomProfile.externalRecordVersion,
        }
      : null,
  };
}

async function writePlanEvent(
  tx: Transaction,
  context: CommandContext,
  leadId: string,
  planId: string,
  planVersion: number,
  type: "GENERATED" | "SUPERSEDED",
  previousPlanId?: string,
) {
  const occurredAt = new Date();
  const summary =
    type === "GENERATED"
      ? `Deterministic Texas decision plan v${planVersion} generated.`
      : `Decision plan v${planVersion} superseded the prior immutable plan.`;
  const metadata = json(
    sanitizeBusinessAuditMetadata({
      planId,
      planVersion,
      previousPlanId: previousPlanId ?? null,
      externalActionExecuted: false,
      aiModelContacted: false,
      callPlaced: false,
    }),
  );
  const correlation = createCorrelationIds(context);
  await Promise.all([
    tx.auditEvent.create({
      data: {
        agencyId: context.agencyId,
        leadId,
        actorUserId: context.userId,
        actorType: ActorType.HUMAN,
        eventType:
          type === "GENERATED"
            ? AuditEventType.DECISION_PLAN_GENERATED
            : AuditEventType.DECISION_PLAN_SUPERSEDED,
        entityType: "DecisionPlan",
        entityId: planId,
        summary,
        ...correlation,
        metadata,
        occurredAt,
      },
    }),
    tx.timelineEvent.create({
      data: {
        agencyId: context.agencyId,
        leadId,
        actorUserId: context.userId,
        actorType: ActorType.HUMAN,
        eventType:
          type === "GENERATED"
            ? TimelineEventType.DECISION_PLAN_GENERATED
            : TimelineEventType.DECISION_PLAN_SUPERSEDED,
        summary,
        metadata,
        occurredAt,
      },
    }),
  ]);
}

export async function generateAndSaveDecisionPlan(
  db: PrismaClient,
  context: CommandContext,
  leadId: string,
) {
  return db.$transaction(async (tx) => {
    await assertMembership(tx, context);
    const lead = await tx.lead.findFirst({
      where: { id: leadId, agencyId: context.agencyId },
      include: decisionLeadInclude,
    });
    if (!lead) {
      throw new NotFoundError("Lead not found for this agency.");
    }

    const output = generateDecisionPlan(buildDecisionEngineInput(lead));
    const previous = await tx.decisionPlan.findFirst({
      where: { leadId: lead.id, agencyId: context.agencyId },
      orderBy: { planVersion: "desc" },
      select: { id: true, planVersion: true },
    });
    const planVersion = (previous?.planVersion ?? 0) + 1;
    const plan = await tx.decisionPlan.create({
      data: {
        agencyId: context.agencyId,
        leadId: lead.id,
        planVersion,
        engineVersion: output.engineVersion,
        texasRulesVersion: output.texasRulesVersion,
        promptSetVersion: output.promptSetVersion,
        leadVersion: lead.version,
        classifiedLeadType:
          ClassifiedLeadType[output.classification.classifiedLeadType],
        classificationConfidence:
          ClassificationConfidence[output.classification.confidence],
        readinessStatus: ReadinessStatus[output.readiness.status],
        readinessScore: output.readiness.score,
        effectiveConsentState:
          ConsentStatus[output.consent.effectiveConsentState],
        productRecommendation:
          ProductRecommendation[output.productRecommendations.primary],
        bundleOpportunity: output.bundleOpportunity.exists,
        classificationResult: json(output.classification),
        readinessResult: json(output.readiness),
        consentEvaluation: json(output.consent),
        missingInformation: json(output.missingInformation),
        questionPlan: json(output.questions),
        productRecommendations: json(output.productRecommendations),
        recommendedCallFlow: json(output.callFlow),
        recommendedNextAction: json(output.nextAction),
        promptReferences: json(output.promptReferences),
        previousPlanId: previous?.id,
        generatedByUserId: context.userId,
        plannedAgencyZoomCommands: {
          create: output.agencyZoomCommands.map((command) => ({
            commandType: AgencyZoomCommandType[command.commandType],
            lifecycleState: PlannedCommandLifecycle[command.lifecycleState],
            reason: command.reason,
            requiredInputs: json(command.requiredInputs),
            currentKnownValues: json(command.currentKnownValues),
            missingRequiredValues: json(command.missingRequiredValues),
            readyToExecute: command.readyToExecute,
            idempotencyBasis: command.idempotencyBasis,
            originatingEngineVersion: command.originatingEngineVersion,
            executionTiming: CommandExecutionTiming[command.executionTiming],
            requiresHumanApproval: command.requiresHumanApproval,
          })),
        },
      },
      include: { plannedAgencyZoomCommands: true },
    });

    await writePlanEvent(
      tx,
      context,
      lead.id,
      plan.id,
      plan.planVersion,
      "GENERATED",
      previous?.id,
    );
    if (previous) {
      await writePlanEvent(
        tx,
        context,
        lead.id,
        plan.id,
        plan.planVersion,
        "SUPERSEDED",
        previous.id,
      );
    }
    return { plan, output };
  });
}

export async function getAuthorizedDecisionPlan(
  db: PrismaClient,
  context: CommandContext,
  planId: string,
) {
  await assertMembership(db, context);
  const plan = await db.decisionPlan.findFirst({
    where: {
      id: planId,
      agencyId: context.agencyId,
      lead: { agencyId: context.agencyId },
    },
    include: { plannedAgencyZoomCommands: true },
  });
  if (!plan) throw new NotFoundError("Decision plan not found.");
  return plan;
}
