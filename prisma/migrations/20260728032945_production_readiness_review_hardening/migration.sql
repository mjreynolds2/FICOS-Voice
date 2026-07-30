-- CreateTable
CREATE TABLE "InboxMessageAttempt" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "inboxMessageId" TEXT NOT NULL,
    "attemptNumber" INTEGER NOT NULL,
    "startedAt" DATETIME NOT NULL,
    "completedAt" DATETIME NOT NULL,
    "outcome" TEXT NOT NULL,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "retryAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InboxMessageAttempt_inboxMessageId_fkey" FOREIGN KEY ("inboxMessageId") REFERENCES "InboxMessage" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_DurableJob" (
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
    "claimToken" TEXT,
    "claimGeneration" INTEGER NOT NULL DEFAULT 0,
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
INSERT INTO "new_DurableJob" ("agencyId", "attemptCount", "cancelledAt", "completedAt", "conversationId", "createdAt", "id", "idempotencyKey", "jobType", "lastErrorCode", "lastErrorMessage", "leaseExpiresAt", "lockedAt", "lockedBy", "maxAttempts", "payload", "priority", "queueName", "requestId", "scheduledAt", "status", "traceId", "updatedAt") SELECT "agencyId", "attemptCount", "cancelledAt", "completedAt", "conversationId", "createdAt", "id", "idempotencyKey", "jobType", "lastErrorCode", "lastErrorMessage", "leaseExpiresAt", "lockedAt", "lockedBy", "maxAttempts", "payload", "priority", "queueName", "requestId", "scheduledAt", "status", "traceId", "updatedAt" FROM "DurableJob";
DROP TABLE "DurableJob";
ALTER TABLE "new_DurableJob" RENAME TO "DurableJob";
CREATE INDEX "DurableJob_status_scheduledAt_priority_idx" ON "DurableJob"("status", "scheduledAt", "priority");
CREATE INDEX "DurableJob_agencyId_status_scheduledAt_idx" ON "DurableJob"("agencyId", "status", "scheduledAt");
CREATE INDEX "DurableJob_leaseExpiresAt_idx" ON "DurableJob"("leaseExpiresAt");
CREATE UNIQUE INDEX "DurableJob_queueName_idempotencyKey_key" ON "DurableJob"("queueName", "idempotencyKey");
CREATE TABLE "new_InboxMessage" (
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
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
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
INSERT INTO "new_InboxMessage" ("agencyId", "attemptCount", "conversationId", "eventType", "externalEventId", "failureCode", "failureMessage", "headers", "id", "idempotencyKey", "nextAttemptAt", "payload", "processedAt", "providerKind", "receivedAt", "replayKey", "requestId", "signatureVerified", "status", "traceId", "updatedAt") SELECT "agencyId", "attemptCount", "conversationId", "eventType", "externalEventId", "failureCode", "failureMessage", "headers", "id", "idempotencyKey", "nextAttemptAt", "payload", "processedAt", "providerKind", "receivedAt", "replayKey", "requestId", "signatureVerified", "status", "traceId", "updatedAt" FROM "InboxMessage";
DROP TABLE "InboxMessage";
ALTER TABLE "new_InboxMessage" RENAME TO "InboxMessage";
CREATE UNIQUE INDEX "InboxMessage_idempotencyKey_key" ON "InboxMessage"("idempotencyKey");
CREATE INDEX "InboxMessage_status_nextAttemptAt_idx" ON "InboxMessage"("status", "nextAttemptAt");
CREATE INDEX "InboxMessage_agencyId_providerKind_status_idx" ON "InboxMessage"("agencyId", "providerKind", "status");
CREATE UNIQUE INDEX "InboxMessage_providerKind_externalEventId_key" ON "InboxMessage"("providerKind", "externalEventId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "InboxMessageAttempt_inboxMessageId_startedAt_idx" ON "InboxMessageAttempt"("inboxMessageId", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "InboxMessageAttempt_inboxMessageId_attemptNumber_key" ON "InboxMessageAttempt"("inboxMessageId", "attemptNumber");

-- Inbound processing attempt evidence is append-only.
CREATE TRIGGER "InboxMessageAttempt_prevent_update"
BEFORE UPDATE ON "InboxMessageAttempt"
BEGIN
    SELECT RAISE(ABORT, 'InboxMessageAttempt records are immutable');
END;

CREATE TRIGGER "InboxMessageAttempt_prevent_delete"
BEFORE DELETE ON "InboxMessageAttempt"
BEGIN
    SELECT RAISE(ABORT, 'InboxMessageAttempt records are immutable');
END;
