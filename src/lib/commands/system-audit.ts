import {
  type Prisma,
  type PrismaClient,
  type SystemAuditEventType,
} from "@/generated/prisma/client";
import { asJson } from "@/lib/commands/audit";
import type { CorrelationIds } from "@/lib/observability/correlation";
import { sanitizePersistenceValue } from "@/lib/privacy/persistence-sanitizer";

type AuditDatabase = PrismaClient | Prisma.TransactionClient;

export async function appendSystemAudit(
  db: AuditDatabase,
  input: {
    agencyId?: string;
    actorUserId?: string;
    eventType: SystemAuditEventType;
    component: string;
    entityType: string;
    entityId: string;
    summary: string;
    metadata?: unknown;
    correlation: CorrelationIds;
  },
) {
  return db.systemAuditEvent.create({
    data: {
      agencyId: input.agencyId,
      actorUserId: input.actorUserId,
      eventType: input.eventType,
      component: input.component,
      entityType: input.entityType,
      entityId: input.entityId,
      summary: input.summary,
      metadata: asJson(
        sanitizePersistenceValue(input.metadata ?? {}, { context: "audit" }),
      ),
      ...input.correlation,
    },
  });
}
