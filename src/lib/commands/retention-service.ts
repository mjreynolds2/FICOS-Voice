import {
  AgencyPermission,
  AuditEventType,
  DataClassification,
  RetentionDeletionStatus,
  RetentionRedactionStatus,
  type PrismaClient,
} from "@/generated/prisma/client";
import { appendAudit, asJson } from "@/lib/commands/audit";
import { requireAgencyPermission } from "@/lib/commands/authorization";
import { ConflictError } from "@/lib/commands/errors";
import type { CommandContext } from "@/lib/commands/lead-service";

export async function classifyRecordForRetention(
  db: PrismaClient,
  context: CommandContext,
  input: {
    entityType: string;
    entityId: string;
    classification: DataClassification;
    retentionPolicyKey: string;
    retentionStartDate: Date;
    legalHold?: boolean;
  },
) {
  return db.$transaction(async (tx) => {
    await requireAgencyPermission(
      tx,
      context,
      AgencyPermission.RETENTION_REVIEWER,
    );
    const policy = await tx.retentionPolicy.findFirst({
      where: {
        agencyId: context.agencyId,
        stableKey: input.retentionPolicyKey,
        enabled: true,
      },
      orderBy: { version: "desc" },
    });
    if (!policy) {
      throw new ConflictError("The selected retention policy is unavailable.");
    }
    const scheduledDeletionDate = new Date(
      input.retentionStartDate.getTime() +
        policy.retentionDays * 24 * 60 * 60 * 1000,
    );
    return tx.retentionMetadata.upsert({
      where: {
        agencyId_entityType_entityId: {
          agencyId: context.agencyId,
          entityType: input.entityType,
          entityId: input.entityId,
        },
      },
      create: {
        agencyId: context.agencyId,
        entityType: input.entityType,
        entityId: input.entityId,
        classification: input.classification,
        retentionPolicyKey: policy.stableKey,
        retentionStartDate: input.retentionStartDate,
        scheduledDeletionDate,
        legalHold: input.legalHold ?? false,
        deletionStatus: RetentionDeletionStatus.NOT_ELIGIBLE,
        redactionStatus: RetentionRedactionStatus.NOT_REQUIRED,
      },
      update: {
        classification: input.classification,
        retentionPolicyKey: policy.stableKey,
        retentionStartDate: input.retentionStartDate,
        scheduledDeletionDate,
        legalHold: input.legalHold ?? false,
        deletionStatus: RetentionDeletionStatus.NOT_ELIGIBLE,
      },
    });
  });
}

export async function generateRetentionEligibilityPreview(
  db: PrismaClient,
  context: CommandContext,
  asOf = new Date(),
) {
  return db.$transaction(async (tx) => {
    await requireAgencyPermission(
      tx,
      context,
      AgencyPermission.RETENTION_REVIEWER,
    );
    const records = await tx.retentionMetadata.findMany({
      where: { agencyId: context.agencyId },
      orderBy: { scheduledDeletionDate: "asc" },
    });
    const policyKeys = new Set(
      (
        await tx.retentionPolicy.findMany({
          where: { agencyId: context.agencyId, enabled: true },
          select: { stableKey: true },
        })
      ).map((policy) => policy.stableKey),
    );
    const approachingBoundary = new Date(
      asOf.getTime() + 30 * 24 * 60 * 60 * 1000,
    );
    const serialize = (record: (typeof records)[number]) => ({
      id: record.id,
      entityType: record.entityType,
      entityId: record.entityId,
      classification: record.classification,
      scheduledDeletionDate: record.scheduledDeletionDate,
    });
    const eligibleRecords = records
      .filter(
        (record) =>
          !record.legalHold &&
          record.scheduledDeletionDate &&
          record.scheduledDeletionDate <= asOf,
      )
      .map(serialize);
    const approachingRecords = records
      .filter(
        (record) =>
          !record.legalHold &&
          record.scheduledDeletionDate &&
          record.scheduledDeletionDate > asOf &&
          record.scheduledDeletionDate <= approachingBoundary,
      )
      .map(serialize);
    const blockedByLegalHold = records
      .filter(
        (record) =>
          record.legalHold &&
          record.scheduledDeletionDate &&
          record.scheduledDeletionDate <= asOf,
      )
      .map(serialize);
    const missingPolicyRecords = records
      .filter((record) => !policyKeys.has(record.retentionPolicyKey))
      .map(serialize);
    const preview = await tx.retentionEligibilityPreview.create({
      data: {
        agencyId: context.agencyId,
        generatedByUserId: context.userId,
        asOf,
        eligibleRecords: asJson(eligibleRecords),
        approachingRecords: asJson(approachingRecords),
        blockedByLegalHold: asJson(blockedByLegalHold),
        missingPolicyRecords: asJson(missingPolicyRecords),
      },
    });
    await appendAudit(tx, context, {
      eventType: AuditEventType.RETENTION_PREVIEW_GENERATED,
      entityType: "RetentionEligibilityPreview",
      entityId: preview.id,
      summary: "Retention eligibility preview generated; no deletion occurred.",
      metadata: {
        eligibleCount: eligibleRecords.length,
        approachingCount: approachingRecords.length,
        legalHoldCount: blockedByLegalHold.length,
        automaticDeletionPerformed: false,
      },
    });
    return preview;
  });
}
