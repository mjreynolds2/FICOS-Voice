-- CreateTable
CREATE TABLE "WebhookVerificationEvidence" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "providerKind" TEXT NOT NULL,
    "providerEventId" TEXT,
    "signatureVersion" TEXT NOT NULL,
    "signedTimestamp" DATETIME NOT NULL,
    "canonicalPayloadHash" TEXT NOT NULL,
    "replayIdentity" TEXT NOT NULL,
    "verifiedAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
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
    "verificationEvidenceId" TEXT,
    "replayKey" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "nextAttemptAt" DATETIME,
    "processedAt" DATETIME,
    "processingClaimToken" TEXT,
    "processingGeneration" INTEGER NOT NULL DEFAULT 0,
    "processingWorkerId" TEXT,
    "processingStartedAt" DATETIME,
    "processingLeaseExpiresAt" DATETIME,
    "failureCode" TEXT,
    "failureMessage" TEXT,
    "requestId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "traceId" TEXT NOT NULL,
    "receivedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "InboxMessage_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "InboxMessage_verificationEvidenceId_fkey" FOREIGN KEY ("verificationEvidenceId") REFERENCES "WebhookVerificationEvidence" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_InboxMessage" ("agencyId", "attemptCount", "conversationId", "eventType", "externalEventId", "failureCode", "failureMessage", "headers", "id", "idempotencyKey", "maxAttempts", "nextAttemptAt", "payload", "processedAt", "providerKind", "receivedAt", "replayKey", "requestId", "signatureVerified", "status", "traceId", "updatedAt") SELECT "agencyId", "attemptCount", "conversationId", "eventType", "externalEventId", "failureCode", "failureMessage", "headers", "id", "idempotencyKey", "maxAttempts", "nextAttemptAt", "payload", "processedAt", "providerKind", "receivedAt", "replayKey", "requestId", "signatureVerified", "status", "traceId", "updatedAt" FROM "InboxMessage";
DROP TABLE "InboxMessage";
ALTER TABLE "new_InboxMessage" RENAME TO "InboxMessage";
CREATE UNIQUE INDEX "InboxMessage_verificationEvidenceId_key" ON "InboxMessage"("verificationEvidenceId");
CREATE UNIQUE INDEX "InboxMessage_idempotencyKey_key" ON "InboxMessage"("idempotencyKey");
CREATE INDEX "InboxMessage_status_nextAttemptAt_idx" ON "InboxMessage"("status", "nextAttemptAt");
CREATE INDEX "InboxMessage_status_processingLeaseExpiresAt_idx" ON "InboxMessage"("status", "processingLeaseExpiresAt");
CREATE INDEX "InboxMessage_processingClaimToken_processingGeneration_idx" ON "InboxMessage"("processingClaimToken", "processingGeneration");
CREATE INDEX "InboxMessage_agencyId_providerKind_status_idx" ON "InboxMessage"("agencyId", "providerKind", "status");
CREATE UNIQUE INDEX "InboxMessage_providerKind_externalEventId_key" ON "InboxMessage"("providerKind", "externalEventId");
CREATE TABLE "new_OutboxMessage" (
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
    "deliveryClaimToken" TEXT,
    "deliveryGeneration" INTEGER NOT NULL DEFAULT 0,
    "deliveryWorkerId" TEXT,
    "deliveryStartedAt" DATETIME,
    "deliveryLeaseExpiresAt" DATETIME,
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
INSERT INTO "new_OutboxMessage" ("agencyId", "attemptCount", "conversationId", "createdAt", "deliveredAt", "headers", "id", "idempotencyKey", "lastErrorCode", "lastErrorMessage", "maxAttempts", "messageType", "payload", "providerKind", "requestId", "scheduledAt", "status", "traceId", "updatedAt") SELECT "agencyId", "attemptCount", "conversationId", "createdAt", "deliveredAt", "headers", "id", "idempotencyKey", "lastErrorCode", "lastErrorMessage", "maxAttempts", "messageType", "payload", "providerKind", "requestId", "scheduledAt", "status", "traceId", "updatedAt" FROM "OutboxMessage";
DROP TABLE "OutboxMessage";
ALTER TABLE "new_OutboxMessage" RENAME TO "OutboxMessage";
CREATE UNIQUE INDEX "OutboxMessage_idempotencyKey_key" ON "OutboxMessage"("idempotencyKey");
CREATE INDEX "OutboxMessage_status_scheduledAt_idx" ON "OutboxMessage"("status", "scheduledAt");
CREATE INDEX "OutboxMessage_status_deliveryLeaseExpiresAt_idx" ON "OutboxMessage"("status", "deliveryLeaseExpiresAt");
CREATE INDEX "OutboxMessage_deliveryClaimToken_deliveryGeneration_idx" ON "OutboxMessage"("deliveryClaimToken", "deliveryGeneration");
CREATE INDEX "OutboxMessage_agencyId_providerKind_status_idx" ON "OutboxMessage"("agencyId", "providerKind", "status");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE UNIQUE INDEX "WebhookVerificationEvidence_replayIdentity_key" ON "WebhookVerificationEvidence"("replayIdentity");

-- CreateIndex
CREATE INDEX "WebhookVerificationEvidence_providerKind_providerEventId_idx" ON "WebhookVerificationEvidence"("providerKind", "providerEventId");

-- CreateIndex
CREATE INDEX "WebhookVerificationEvidence_providerKind_canonicalPayloadHash_idx" ON "WebhookVerificationEvidence"("providerKind", "canonicalPayloadHash");

-- CreateIndex
CREATE INDEX "WebhookVerificationEvidence_verifiedAt_idx" ON "WebhookVerificationEvidence"("verifiedAt");

-- Verification evidence is security evidence and cannot be rewritten after use.
CREATE TRIGGER "WebhookVerificationEvidence_prevent_update"
BEFORE UPDATE ON "WebhookVerificationEvidence"
BEGIN
    SELECT RAISE(ABORT, 'WebhookVerificationEvidence records are immutable');
END;

CREATE TRIGGER "WebhookVerificationEvidence_prevent_delete"
BEFORE DELETE ON "WebhookVerificationEvidence"
BEGIN
    SELECT RAISE(ABORT, 'WebhookVerificationEvidence records are immutable');
END;
