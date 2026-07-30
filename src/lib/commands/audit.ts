import {
  ActorType,
  type AuditEventType,
  Prisma,
  type TimelineEventType,
} from "@/generated/prisma/client";
import type { CommandContext } from "@/lib/commands/lead-service";
import { createCorrelationIds } from "@/lib/observability/correlation";
import { sanitizeBusinessAuditMetadata } from "@/lib/privacy/persistence-sanitizer";

type Transaction = Prisma.TransactionClient;

export function asJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

export async function appendAudit(
  tx: Transaction,
  context: CommandContext,
  input: {
    eventType: AuditEventType;
    entityType: string;
    entityId: string;
    summary: string;
    leadId?: string;
    metadata?: unknown;
    occurredAt?: Date;
  },
) {
  const correlation = createCorrelationIds(context);
  return tx.auditEvent.create({
    data: {
      agencyId: context.agencyId,
      leadId: input.leadId,
      actorUserId: context.userId,
      actorType: ActorType.HUMAN,
      eventType: input.eventType,
      entityType: input.entityType,
      entityId: input.entityId,
      summary: input.summary,
      ...correlation,
      metadata:
        input.metadata === undefined
          ? undefined
          : asJson(sanitizeBusinessAuditMetadata(input.metadata)),
      occurredAt: input.occurredAt ?? new Date(),
    },
  });
}

export async function appendLeadTimeline(
  tx: Transaction,
  context: CommandContext,
  input: {
    leadId: string;
    eventType: TimelineEventType;
    summary: string;
    metadata?: unknown;
    occurredAt?: Date;
  },
) {
  return tx.timelineEvent.create({
    data: {
      agencyId: context.agencyId,
      leadId: input.leadId,
      actorUserId: context.userId,
      actorType: ActorType.HUMAN,
      eventType: input.eventType,
      summary: input.summary,
      metadata:
        input.metadata === undefined
          ? undefined
          : asJson(sanitizeBusinessAuditMetadata(input.metadata)),
      occurredAt: input.occurredAt ?? new Date(),
    },
  });
}
