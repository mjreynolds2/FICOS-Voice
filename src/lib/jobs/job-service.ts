import {
  DurableJobStatus,
  JobAttemptOutcome,
  Prisma,
  SystemAuditEventType,
  type DurableJob,
  type PrismaClient,
} from "@/generated/prisma/client";
import { asJson } from "@/lib/commands/audit";
import { LostJobClaimError, StaleJobLeaseError } from "@/lib/commands/errors";
import { appendSystemAudit } from "@/lib/commands/system-audit";
import { calculateBackoff } from "@/lib/jobs/backoff";
import type { CorrelationIds } from "@/lib/observability/correlation";
import {
  sanitizePersistenceValue,
  serializePersistenceSafeFailure,
  type PersistenceSafeFailure,
} from "@/lib/privacy/persistence-sanitizer";
import { retrySqliteContention } from "@/lib/persistence/sqlite-contention";
import { secureId } from "@/lib/security/ids";

export type EnqueueJobInput = {
  agencyId?: string;
  queueName: string;
  jobType: string;
  payload: unknown;
  idempotencyKey: string;
  correlation: CorrelationIds;
  priority?: number;
  maxAttempts?: number;
  scheduledAt?: Date;
};

export type JobClaim = {
  workerId: string;
  claimToken: string;
  claimGeneration: number;
};

function jobAgencyScopeKey(agencyId?: string): string {
  return agencyId ?? "__system__";
}

function isUniqueConstraint(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

function correlationFor(job: DurableJob): CorrelationIds {
  return {
    requestId: job.requestId,
    conversationId: job.conversationId,
    traceId: job.traceId,
  };
}

export function claimFromJob(job: DurableJob): JobClaim {
  if (!job.lockedBy || !job.claimToken) {
    throw new LostJobClaimError(job.id);
  }
  return {
    workerId: job.lockedBy,
    claimToken: job.claimToken,
    claimGeneration: job.claimGeneration,
  };
}

export class DurableJobService {
  constructor(
    private readonly db: PrismaClient,
    private readonly options: {
      baseBackoffMs?: number;
      leaseMs?: number;
      contentionAttempts?: number;
      contentionBaseDelayMs?: number;
    } = {},
  ) {}

  private withContentionRetry<T>(
    operationName: string,
    operation: () => Promise<T>,
  ): Promise<T> {
    return retrySqliteContention(operationName, operation, {
      attempts: this.options.contentionAttempts,
      baseDelayMs: this.options.contentionBaseDelayMs,
    });
  }

  async enqueue(input: EnqueueJobInput) {
    try {
      return await this.withContentionRetry("job.enqueue", () =>
        this.db.$transaction(async (tx) => {
          const now = new Date();
          const scheduledAt = input.scheduledAt ?? now;
          const job = await tx.durableJob.create({
            data: {
              agencyId: input.agencyId,
              agencyScopeKey: jobAgencyScopeKey(input.agencyId),
              queueName: input.queueName,
              jobType: input.jobType,
              payload: asJson(
                sanitizePersistenceValue(input.payload, { context: "job" }),
              ),
              idempotencyKey: input.idempotencyKey,
              priority: input.priority ?? 100,
              maxAttempts: input.maxAttempts ?? 5,
              scheduledAt,
              status:
                scheduledAt > now
                  ? DurableJobStatus.SCHEDULED
                  : DurableJobStatus.PENDING,
              ...input.correlation,
            },
          });
          await appendSystemAudit(tx, {
            agencyId: input.agencyId,
            eventType: SystemAuditEventType.JOB_ENQUEUED,
            component: "jobs",
            entityType: "DurableJob",
            entityId: job.id,
            summary: `Job ${job.jobType} was queued.`,
            correlation: input.correlation,
          });
          return { job, duplicate: false };
        }),
      );
    } catch (error) {
      if (!isUniqueConstraint(error)) throw error;
      const job = await this.db.durableJob.findUnique({
        where: {
          agencyScopeKey_queueName_jobType_idempotencyKey: {
            agencyScopeKey: jobAgencyScopeKey(input.agencyId),
            queueName: input.queueName,
            jobType: input.jobType,
            idempotencyKey: input.idempotencyKey,
          },
        },
      });
      if (!job) throw error;
      return { job, duplicate: true };
    }
  }

  async claimNext(queueName: string, workerId: string, now = new Date()) {
    return this.withContentionRetry("job.claim", () =>
      this.db.$transaction(async (tx) => {
        const candidate = await tx.durableJob.findFirst({
          where: {
            queueName,
            status: {
              in: [
                DurableJobStatus.PENDING,
                DurableJobStatus.SCHEDULED,
                DurableJobStatus.RETRY_SCHEDULED,
              ],
            },
            scheduledAt: { lte: now },
          },
          orderBy: [
            { priority: "asc" },
            { scheduledAt: "asc" },
            { createdAt: "asc" },
          ],
        });
        if (!candidate || candidate.attemptCount >= candidate.maxAttempts) {
          return null;
        }
        const leaseExpiresAt = new Date(
          now.getTime() + (this.options.leaseMs ?? 30_000),
        );
        const claimToken = secureId("claim");
        const claimed = await tx.durableJob.updateMany({
          where: {
            id: candidate.id,
            status: candidate.status,
            lockedAt: null,
            claimGeneration: candidate.claimGeneration,
          },
          data: {
            status: DurableJobStatus.PROCESSING,
            lockedAt: now,
            lockedBy: workerId,
            leaseExpiresAt,
            claimToken,
            claimGeneration: { increment: 1 },
          },
        });
        return claimed.count === 1
          ? tx.durableJob.findUnique({ where: { id: candidate.id } })
          : null;
      }),
    );
  }

  async complete(jobId: string, claim: JobClaim, now = new Date()) {
    return this.finishAttempt(jobId, claim, {
      now,
      outcome: JobAttemptOutcome.COMPLETED,
    });
  }

  async fail(
    jobId: string,
    claim: JobClaim,
    error: { code: string; message: string; retryable: boolean },
    now = new Date(),
  ) {
    return this.finishAttempt(jobId, claim, {
      now,
      outcome: error.retryable
        ? JobAttemptOutcome.RETRY_SCHEDULED
        : JobAttemptOutcome.DEAD_LETTERED,
      error,
    });
  }

  private async finishAttempt(
    jobId: string,
    claim: JobClaim,
    input: {
      now: Date;
      outcome: JobAttemptOutcome;
      error?: { code: string; message: string; retryable: boolean };
    },
  ) {
    return this.withContentionRetry("job.finish", () =>
      this.db.$transaction(async (tx) => {
        const job = await tx.durableJob.findUnique({ where: { id: jobId } });
        this.assertCurrentClaim(job, claim, input.now);
        const attemptNumber = job.attemptCount + 1;
        const exhausted = attemptNumber >= job.maxAttempts;
        const completed = input.outcome === JobAttemptOutcome.COMPLETED;
        const retry =
          !completed && Boolean(input.error?.retryable) && !exhausted;
        const status = completed
          ? DurableJobStatus.COMPLETED
          : retry
            ? DurableJobStatus.RETRY_SCHEDULED
            : DurableJobStatus.DEAD_LETTER;
        const retryAt = retry
          ? new Date(
              input.now.getTime() +
                calculateBackoff(attemptNumber, {
                  baseDelayMs: this.options.baseBackoffMs ?? 1000,
                }),
            )
          : undefined;
        const safeFailure = input.error
          ? serializePersistenceSafeFailure(input.error)
          : undefined;
        const updatedCount = await tx.durableJob.updateMany({
          where: {
            id: job.id,
            status: DurableJobStatus.PROCESSING,
            lockedBy: claim.workerId,
            claimToken: claim.claimToken,
            claimGeneration: claim.claimGeneration,
            leaseExpiresAt: { gt: input.now },
            attemptCount: job.attemptCount,
          },
          data: {
            status,
            attemptCount: { increment: 1 },
            scheduledAt: retryAt,
            lockedAt: null,
            lockedBy: null,
            leaseExpiresAt: null,
            claimToken: null,
            lastErrorCode:
              !completed && !retry && input.error?.retryable
                ? "RETRY_EXHAUSTED"
                : safeFailure?.machineCode,
            lastErrorMessage: safeFailure?.summary,
            lastErrorFingerprint: safeFailure?.diagnosticFingerprint,
            completedAt: completed ? input.now : undefined,
          },
        });
        if (updatedCount.count !== 1) {
          const current = await tx.durableJob.findUnique({
            where: { id: jobId },
          });
          this.assertCurrentClaim(current, claim, input.now);
          throw new LostJobClaimError(jobId);
        }
        await tx.durableJobAttempt.create({
          data: {
            jobId: job.id,
            attemptNumber,
            workerId: claim.workerId,
            startedAt: job.lockedAt ?? input.now,
            completedAt: input.now,
            outcome: completed
              ? JobAttemptOutcome.COMPLETED
              : retry
                ? JobAttemptOutcome.RETRY_SCHEDULED
                : JobAttemptOutcome.DEAD_LETTERED,
            errorCode:
              !completed && !retry && input.error?.retryable
                ? "RETRY_EXHAUSTED"
                : safeFailure?.machineCode,
            errorMessage: safeFailure?.summary,
            errorFingerprint: safeFailure?.diagnosticFingerprint,
            retryAt,
            durationMs: Math.max(
              0,
              input.now.getTime() - (job.lockedAt ?? input.now).getTime(),
            ),
          },
        });
        if (!completed && !retry) {
          await this.appendDeadLetter(
            tx,
            job,
            attemptNumber,
            input.error?.retryable
              ? { ...safeFailure!, machineCode: "RETRY_EXHAUSTED" }
              : safeFailure,
          );
        }
        await appendSystemAudit(tx, {
          agencyId: job.agencyId ?? undefined,
          eventType: retry
            ? SystemAuditEventType.JOB_RETRIED
            : !completed
              ? SystemAuditEventType.JOB_DEAD_LETTERED
              : SystemAuditEventType.QUEUE_OPERATION,
          component: "jobs",
          entityType: "DurableJob",
          entityId: job.id,
          summary: completed
            ? "Job completed."
            : retry
              ? "Job scheduled for retry."
              : "Job moved to dead letter.",
          metadata: { attemptNumber, claimGeneration: claim.claimGeneration },
          correlation: correlationFor(job),
        });
        return tx.durableJob.findUniqueOrThrow({ where: { id: job.id } });
      }),
    );
  }

  async recoverExpiredLeases(now = new Date()): Promise<number> {
    const expired = await this.withContentionRetry("job.recovery.scan", () =>
      this.db.durableJob.findMany({
        where: {
          status: DurableJobStatus.PROCESSING,
          leaseExpiresAt: { lte: now },
        },
        orderBy: [{ leaseExpiresAt: "asc" }, { id: "asc" }],
      }),
    );
    let recovered = 0;
    for (const job of expired) {
      const changed = await this.withContentionRetry("job.recovery", () =>
        this.db.$transaction(async (tx) => {
          const attemptNumber = job.attemptCount + 1;
          const retry = attemptNumber < job.maxAttempts;
          const retryAt = retry
            ? new Date(
                now.getTime() +
                  calculateBackoff(attemptNumber, {
                    baseDelayMs: this.options.baseBackoffMs ?? 1000,
                  }),
              )
            : undefined;
          const safeFailure = serializePersistenceSafeFailure({
            code: "LEASE_EXPIRED",
            message: "The worker lease expired before completion.",
            retryable: true,
          });
          const updated = await tx.durableJob.updateMany({
            where: {
              id: job.id,
              status: DurableJobStatus.PROCESSING,
              lockedBy: job.lockedBy,
              claimToken: job.claimToken,
              claimGeneration: job.claimGeneration,
              leaseExpiresAt: { lte: now },
              attemptCount: job.attemptCount,
            },
            data: {
              status: retry
                ? DurableJobStatus.RETRY_SCHEDULED
                : DurableJobStatus.DEAD_LETTER,
              attemptCount: { increment: 1 },
              scheduledAt: retryAt,
              lockedAt: null,
              lockedBy: null,
              leaseExpiresAt: null,
              claimToken: null,
              lastErrorCode: retry ? "LEASE_EXPIRED" : "RETRY_EXHAUSTED",
              lastErrorMessage: safeFailure.summary,
              lastErrorFingerprint: safeFailure.diagnosticFingerprint,
            },
          });
          if (updated.count !== 1) return false;
          await tx.durableJobAttempt.create({
            data: {
              jobId: job.id,
              attemptNumber,
              workerId: job.lockedBy ?? "unknown-worker",
              startedAt: job.lockedAt ?? now,
              completedAt: now,
              outcome: retry
                ? JobAttemptOutcome.RETRY_SCHEDULED
                : JobAttemptOutcome.DEAD_LETTERED,
              errorCode: retry ? "LEASE_EXPIRED" : "RETRY_EXHAUSTED",
              errorMessage: safeFailure.summary,
              errorFingerprint: safeFailure.diagnosticFingerprint,
              retryAt,
              durationMs: Math.max(
                0,
                now.getTime() - (job.lockedAt ?? now).getTime(),
              ),
            },
          });
          if (!retry) {
            await this.appendDeadLetter(tx, job, attemptNumber, {
              ...safeFailure,
              machineCode: "RETRY_EXHAUSTED",
            });
          }
          await appendSystemAudit(tx, {
            agencyId: job.agencyId ?? undefined,
            eventType: retry
              ? SystemAuditEventType.JOB_RETRIED
              : SystemAuditEventType.JOB_DEAD_LETTERED,
            component: "jobs.recovery",
            entityType: "DurableJob",
            entityId: job.id,
            summary: retry
              ? "Expired job lease recorded and scheduled for retry."
              : "Expired job lease exhausted retries and was dead-lettered.",
            metadata: {
              attemptNumber,
              expiredClaimGeneration: job.claimGeneration,
            },
            correlation: correlationFor(job),
          });
          return true;
        }),
      );
      if (changed) recovered += 1;
    }
    return recovered;
  }

  private assertCurrentClaim(
    job: DurableJob | null,
    claim: JobClaim,
    now: Date,
  ): asserts job is DurableJob {
    if (
      !job ||
      job.status !== DurableJobStatus.PROCESSING ||
      job.lockedBy !== claim.workerId ||
      job.claimToken !== claim.claimToken ||
      job.claimGeneration !== claim.claimGeneration
    ) {
      throw new LostJobClaimError(job?.id ?? "unknown");
    }
    if (!job.leaseExpiresAt || job.leaseExpiresAt <= now) {
      throw new StaleJobLeaseError(job.id);
    }
  }

  private async appendDeadLetter(
    tx: Prisma.TransactionClient,
    job: DurableJob,
    attempts: number,
    failure: PersistenceSafeFailure = serializePersistenceSafeFailure({
      code: "NON_RETRYABLE",
      retryable: false,
    }),
  ) {
    await tx.deadLetterJob.create({
      data: {
        agencyId: job.agencyId,
        jobId: job.id,
        queueName: job.queueName,
        jobType: job.jobType,
        payload: job.payload === null ? Prisma.JsonNull : asJson(job.payload),
        failureCode: failure.machineCode,
        failureMessage: failure.summary,
        failureFingerprint: failure.diagnosticFingerprint,
        attempts,
        requestId: job.requestId,
        conversationId: job.conversationId,
        traceId: job.traceId,
      },
    });
  }
}
