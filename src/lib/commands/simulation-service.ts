import {
  ActorType,
  AgencyPermission,
  AuditEventType,
  Prisma,
  ProviderEventStatus,
  ProviderKind,
  ProviderRetryClassification,
  SimulationRunStatus,
  SimulationScenarioStatus,
  TimelineEventType,
  type PrismaClient,
} from "@/generated/prisma/client";
import { appendAudit, appendLeadTimeline, asJson } from "@/lib/commands/audit";
import { requireAgencyPermission } from "@/lib/commands/authorization";
import { NotFoundError } from "@/lib/commands/errors";
import type { CommandContext } from "@/lib/commands/lead-service";
import { createCorrelationIds } from "@/lib/observability/correlation";
import {
  sanitizeBusinessAuditMetadata,
  sanitizePersistenceValue,
} from "@/lib/privacy/persistence-sanitizer";
import { runDeterministicSimulations } from "@/lib/simulations";

function config(value: Prisma.JsonValue) {
  return JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
}

export async function recordProviderEvent(
  db: PrismaClient,
  context: CommandContext,
  input: {
    simulationSessionId?: string;
    providerKind: ProviderKind;
    externalEventId: string;
    eventType: string;
    retryClassification: ProviderRetryClassification;
    payload: Record<string, unknown>;
    idempotencyKey: string;
    occurredAt: Date;
    errorCode?: string;
  },
) {
  return db.$transaction(async (tx) => {
    await requireAgencyPermission(
      tx,
      context,
      AgencyPermission.SIMULATION_OPERATOR,
    );
    const existing = await tx.providerEvent.findFirst({
      where: {
        agencyId: context.agencyId,
        providerKind: input.providerKind,
        OR: [
          { externalEventId: input.externalEventId },
          { idempotencyKey: input.idempotencyKey },
        ],
      },
    });
    if (existing) {
      const correlation = createCorrelationIds(context);
      await tx.auditEvent.create({
        data: {
          agencyId: context.agencyId,
          actorUserId: context.userId,
          actorType: ActorType.SYSTEM,
          eventType: AuditEventType.PROVIDER_EVENT_DUPLICATE_IGNORED,
          entityType: "ProviderEvent",
          entityId: existing.id,
          summary: "Duplicate simulated provider event safely ignored.",
          ...correlation,
          metadata: asJson(
            sanitizeBusinessAuditMetadata({
              duplicateExternalEventId: input.externalEventId,
              duplicateIdempotencyKey: input.idempotencyKey,
              originalStatus: existing.status,
            }),
          ),
          occurredAt: new Date(),
        },
      });
      return { event: existing, duplicateIgnored: true };
    }
    const event = await tx.providerEvent.create({
      data: {
        agencyId: context.agencyId,
        simulationSessionId: input.simulationSessionId,
        providerKind: input.providerKind,
        externalEventId: input.externalEventId,
        eventType: input.eventType,
        status: ProviderEventStatus.ACCEPTED,
        retryClassification: input.retryClassification,
        payload: asJson(
          sanitizePersistenceValue(input.payload, { context: "provider" }),
        ),
        idempotencyKey: input.idempotencyKey,
        errorCode: input.errorCode,
        occurredAt: input.occurredAt,
      },
    });
    await appendAudit(tx, context, {
      eventType: AuditEventType.PROVIDER_EVENT_RECORDED,
      entityType: "ProviderEvent",
      entityId: event.id,
      summary: `Simulated ${input.providerKind} event recorded.`,
      metadata: { externalProviderContacted: false },
    });
    return { event, duplicateIgnored: false };
  });
}

export async function runAndPersistSimulations(
  db: PrismaClient,
  context: CommandContext,
  input: {
    label: string;
    leadId?: string;
  },
) {
  if (input.label.trim().length < 3) {
    throw new Error("A simulation run label is required.");
  }
  const activePolicies = await db.$transaction(async (tx) => {
    await requireAgencyPermission(
      tx,
      context,
      AgencyPermission.SIMULATION_OPERATOR,
    );
    if (input.leadId) {
      const lead = await tx.lead.findFirst({
        where: { id: input.leadId, agencyId: context.agencyId },
      });
      if (!lead) throw new NotFoundError("Lead not found for this agency.");
    }
    return tx.avaPolicy.findMany({
      where: {
        agencyId: context.agencyId,
        status: "ACTIVE",
        enabled: true,
      },
    });
  });
  const policySnapshot = Object.fromEntries(
    activePolicies.map((policy) => [
      policy.stableKey,
      config(policy.configuration),
    ]),
  );
  const reports = await runDeterministicSimulations(policySnapshot);
  return db.$transaction(async (tx) => {
    await requireAgencyPermission(
      tx,
      context,
      AgencyPermission.SIMULATION_OPERATOR,
    );
    const startedAt = new Date();
    const run = await tx.simulationRun.create({
      data: {
        agencyId: context.agencyId,
        status: SimulationRunStatus.RUNNING,
        label: input.label.trim(),
        policySnapshot: asJson(policySnapshot),
        startedAt,
        createdByUserId: context.userId,
      },
    });
    for (const [index, report] of reports.entries()) {
      const session = await tx.simulatedProviderSession.create({
        data: {
          agencyId: context.agencyId,
          leadId: input.leadId,
          simulationRunId: run.id,
          scenarioKey: report.scenarioKey,
          scenarioName: report.scenarioName,
          status: report.passed
            ? SimulationScenarioStatus.PASSED
            : SimulationScenarioStatus.FAILED,
          report: asJson(report),
          artifacts: asJson(report.artifacts),
          externalCallsMade: false,
          externalCrmWrites: false,
          aiModelContacted: false,
          startedAt: new Date(startedAt.getTime() + index * 1000),
          completedAt: new Date(startedAt.getTime() + index * 1000 + 500),
        },
      });
      for (const [eventIndex, event] of report.providerEvents.entries()) {
        await tx.providerEvent.create({
          data: {
            agencyId: context.agencyId,
            simulationSessionId: session.id,
            providerKind: ProviderKind[event.provider],
            externalEventId: `${run.id}:${report.scenarioKey}:${eventIndex}`,
            eventType: event.eventType,
            status: event.duplicateIgnored
              ? ProviderEventStatus.DUPLICATE_IGNORED
              : report.passed
                ? ProviderEventStatus.ACCEPTED
                : ProviderEventStatus.FAILED,
            retryClassification:
              ProviderRetryClassification[
                event.retryClassification as keyof typeof ProviderRetryClassification
              ] ?? ProviderRetryClassification.OPERATOR_REVIEW,
            payload: asJson({
              simulated: true,
              externalProviderContacted: false,
            }),
            idempotencyKey: `${run.id}:${event.idempotencyKey}:${eventIndex}`,
            occurredAt: new Date(startedAt.getTime() + index * 1000 + 250),
          },
        });
      }
    }
    const completed = await tx.simulationRun.update({
      where: { id: run.id },
      data: {
        status: reports.every((report) => report.passed)
          ? SimulationRunStatus.COMPLETED
          : SimulationRunStatus.FAILED,
        completedAt: new Date(),
      },
      include: { sessions: true },
    });
    await appendAudit(tx, context, {
      eventType: AuditEventType.SIMULATION_RUN_COMPLETED,
      entityType: "SimulationRun",
      entityId: run.id,
      leadId: input.leadId,
      summary: `Deterministic simulation run completed: ${reports.filter((report) => report.passed).length}/${reports.length} passed.`,
      metadata: {
        externalCallsMade: false,
        externalCrmWrites: false,
        aiModelContacted: false,
      },
    });
    if (input.leadId) {
      await appendLeadTimeline(tx, context, {
        leadId: input.leadId,
        eventType: TimelineEventType.SIMULATION_RUN_COMPLETED,
        summary: "Local deterministic provider simulations completed.",
        metadata: { simulationRunId: run.id },
      });
    }
    return completed;
  });
}
