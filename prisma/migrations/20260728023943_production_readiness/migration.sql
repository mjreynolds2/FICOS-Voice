-- AlterTable
ALTER TABLE "AuditEvent" ADD COLUMN "conversationId" TEXT;
ALTER TABLE "AuditEvent" ADD COLUMN "requestId" TEXT;
ALTER TABLE "AuditEvent" ADD COLUMN "traceId" TEXT;

-- CreateTable
CREATE TABLE "DurableJob" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT,
    "queueName" TEXT NOT NULL,
    "jobType" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "priority" INTEGER NOT NULL DEFAULT 100,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "scheduledAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedAt" DATETIME,
    "lockedBy" TEXT,
    "leaseExpiresAt" DATETIME,
    "lastErrorCode" TEXT,
    "lastErrorMessage" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "traceId" TEXT NOT NULL,
    "completedAt" DATETIME,
    "cancelledAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "DurableJob_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "DurableJobAttempt" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "jobId" TEXT NOT NULL,
    "attemptNumber" INTEGER NOT NULL,
    "workerId" TEXT NOT NULL,
    "startedAt" DATETIME NOT NULL,
    "completedAt" DATETIME NOT NULL,
    "outcome" TEXT NOT NULL,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "retryAt" DATETIME,
    "durationMs" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DurableJobAttempt_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "DurableJob" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "DeadLetterJob" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT,
    "jobId" TEXT NOT NULL,
    "queueName" TEXT NOT NULL,
    "jobType" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "failureCode" TEXT NOT NULL,
    "failureMessage" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL,
    "requestId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "traceId" TEXT NOT NULL,
    "deadLetteredAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DeadLetterJob_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DeadLetterJob_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "DurableJob" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "OutboxMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT,
    "providerKind" TEXT NOT NULL,
    "messageType" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "headers" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "scheduledAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveredAt" DATETIME,
    "lastErrorCode" TEXT,
    "lastErrorMessage" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "traceId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "OutboxMessage_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "InboxMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT,
    "providerKind" TEXT NOT NULL,
    "externalEventId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "headers" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RECEIVED',
    "signatureVerified" BOOLEAN NOT NULL,
    "replayKey" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" DATETIME,
    "processedAt" DATETIME,
    "failureCode" TEXT,
    "failureMessage" TEXT,
    "requestId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "traceId" TEXT NOT NULL,
    "receivedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "InboxMessage_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "WebhookReplayRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "providerKind" TEXT NOT NULL,
    "replayKey" TEXT NOT NULL,
    "signatureHash" TEXT NOT NULL,
    "receivedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "TraceEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT,
    "requestId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "traceId" TEXT NOT NULL,
    "component" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "eventName" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "durationMs" INTEGER,
    "attributes" JSONB NOT NULL,
    "occurredAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TraceEvent_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MetricEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT,
    "metricKey" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "value" REAL NOT NULL,
    "labels" JSONB NOT NULL,
    "requestId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "traceId" TEXT NOT NULL,
    "recordedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MetricEvent_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SystemAuditEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT,
    "actorUserId" TEXT,
    "eventType" TEXT NOT NULL,
    "component" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "metadata" JSONB NOT NULL,
    "requestId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "traceId" TEXT NOT NULL,
    "occurredAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SystemAuditEvent_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "DurableJob_status_scheduledAt_priority_idx" ON "DurableJob"("status", "scheduledAt", "priority");

-- CreateIndex
CREATE INDEX "DurableJob_agencyId_status_scheduledAt_idx" ON "DurableJob"("agencyId", "status", "scheduledAt");

-- CreateIndex
CREATE INDEX "DurableJob_leaseExpiresAt_idx" ON "DurableJob"("leaseExpiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "DurableJob_queueName_idempotencyKey_key" ON "DurableJob"("queueName", "idempotencyKey");

-- CreateIndex
CREATE INDEX "DurableJobAttempt_jobId_startedAt_idx" ON "DurableJobAttempt"("jobId", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "DurableJobAttempt_jobId_attemptNumber_key" ON "DurableJobAttempt"("jobId", "attemptNumber");

-- CreateIndex
CREATE UNIQUE INDEX "DeadLetterJob_jobId_key" ON "DeadLetterJob"("jobId");

-- CreateIndex
CREATE INDEX "DeadLetterJob_agencyId_deadLetteredAt_idx" ON "DeadLetterJob"("agencyId", "deadLetteredAt");

-- CreateIndex
CREATE INDEX "DeadLetterJob_queueName_deadLetteredAt_idx" ON "DeadLetterJob"("queueName", "deadLetteredAt");

-- CreateIndex
CREATE UNIQUE INDEX "OutboxMessage_idempotencyKey_key" ON "OutboxMessage"("idempotencyKey");

-- CreateIndex
CREATE INDEX "OutboxMessage_status_scheduledAt_idx" ON "OutboxMessage"("status", "scheduledAt");

-- CreateIndex
CREATE INDEX "OutboxMessage_agencyId_providerKind_status_idx" ON "OutboxMessage"("agencyId", "providerKind", "status");

-- CreateIndex
CREATE UNIQUE INDEX "InboxMessage_idempotencyKey_key" ON "InboxMessage"("idempotencyKey");

-- CreateIndex
CREATE INDEX "InboxMessage_status_nextAttemptAt_idx" ON "InboxMessage"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "InboxMessage_agencyId_providerKind_status_idx" ON "InboxMessage"("agencyId", "providerKind", "status");

-- CreateIndex
CREATE UNIQUE INDEX "InboxMessage_providerKind_externalEventId_key" ON "InboxMessage"("providerKind", "externalEventId");

-- CreateIndex
CREATE INDEX "WebhookReplayRecord_expiresAt_idx" ON "WebhookReplayRecord"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "WebhookReplayRecord_providerKind_replayKey_key" ON "WebhookReplayRecord"("providerKind", "replayKey");

-- CreateIndex
CREATE INDEX "TraceEvent_traceId_occurredAt_idx" ON "TraceEvent"("traceId", "occurredAt");

-- CreateIndex
CREATE INDEX "TraceEvent_agencyId_component_occurredAt_idx" ON "TraceEvent"("agencyId", "component", "occurredAt");

-- CreateIndex
CREATE INDEX "MetricEvent_metricKey_recordedAt_idx" ON "MetricEvent"("metricKey", "recordedAt");

-- CreateIndex
CREATE INDEX "MetricEvent_agencyId_metricKey_recordedAt_idx" ON "MetricEvent"("agencyId", "metricKey", "recordedAt");

-- CreateIndex
CREATE INDEX "SystemAuditEvent_agencyId_occurredAt_idx" ON "SystemAuditEvent"("agencyId", "occurredAt");

-- CreateIndex
CREATE INDEX "SystemAuditEvent_eventType_occurredAt_idx" ON "SystemAuditEvent"("eventType", "occurredAt");

-- CreateIndex
CREATE INDEX "SystemAuditEvent_traceId_occurredAt_idx" ON "SystemAuditEvent"("traceId", "occurredAt");

-- CreateIndex
CREATE INDEX "AuditEvent_requestId_idx" ON "AuditEvent"("requestId");

-- CreateIndex
CREATE INDEX "AuditEvent_traceId_idx" ON "AuditEvent"("traceId");

-- Production-readiness operational evidence is append-only. Mutable queue state
-- remains on DurableJob, OutboxMessage, and InboxMessage; their attempt,
-- dead-letter, trace, metric, and audit evidence cannot be rewritten.
CREATE TRIGGER "DurableJobAttempt_prevent_update"
BEFORE UPDATE ON "DurableJobAttempt"
BEGIN
    SELECT RAISE(ABORT, 'DurableJobAttempt records are immutable');
END;

CREATE TRIGGER "DurableJobAttempt_prevent_delete"
BEFORE DELETE ON "DurableJobAttempt"
BEGIN
    SELECT RAISE(ABORT, 'DurableJobAttempt records are immutable');
END;

CREATE TRIGGER "DeadLetterJob_prevent_update"
BEFORE UPDATE ON "DeadLetterJob"
BEGIN
    SELECT RAISE(ABORT, 'DeadLetterJob records are immutable');
END;

CREATE TRIGGER "DeadLetterJob_prevent_delete"
BEFORE DELETE ON "DeadLetterJob"
BEGIN
    SELECT RAISE(ABORT, 'DeadLetterJob records are immutable');
END;

CREATE TRIGGER "TraceEvent_prevent_update"
BEFORE UPDATE ON "TraceEvent"
BEGIN
    SELECT RAISE(ABORT, 'TraceEvent records are immutable');
END;

CREATE TRIGGER "TraceEvent_prevent_delete"
BEFORE DELETE ON "TraceEvent"
BEGIN
    SELECT RAISE(ABORT, 'TraceEvent records are immutable');
END;

CREATE TRIGGER "MetricEvent_prevent_update"
BEFORE UPDATE ON "MetricEvent"
BEGIN
    SELECT RAISE(ABORT, 'MetricEvent records are immutable');
END;

CREATE TRIGGER "MetricEvent_prevent_delete"
BEFORE DELETE ON "MetricEvent"
BEGIN
    SELECT RAISE(ABORT, 'MetricEvent records are immutable');
END;

CREATE TRIGGER "SystemAuditEvent_prevent_update"
BEFORE UPDATE ON "SystemAuditEvent"
BEGIN
    SELECT RAISE(ABORT, 'SystemAuditEvent records are immutable');
END;

CREATE TRIGGER "SystemAuditEvent_prevent_delete"
BEFORE DELETE ON "SystemAuditEvent"
BEGIN
    SELECT RAISE(ABORT, 'SystemAuditEvent records are immutable');
END;
