-- Milestone 6 trust-boundary hardening.
-- SQLite cannot express the evidence-content join as a CHECK constraint, so
-- guarded state transitions use triggers backed by immutable registration and
-- evidence tables. All table rebuilds execute in this migration transaction.

PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
BEGIN IMMEDIATE;

ALTER TABLE "DurableJob" ADD COLUMN "lastErrorFingerprint" TEXT;
UPDATE "DurableJob"
SET
  "lastErrorMessage" = 'An operation failure was recorded.',
  "lastErrorFingerprint" = 'legacy-unavailable'
WHERE "lastErrorMessage" IS NOT NULL;

ALTER TABLE "DurableJobAttempt" ADD COLUMN "errorFingerprint" TEXT;
UPDATE "DurableJobAttempt"
SET
  "errorMessage" = 'An operation failure was recorded.',
  "errorFingerprint" = 'legacy-unavailable'
WHERE "errorMessage" IS NOT NULL;

ALTER TABLE "InboxMessageAttempt" ADD COLUMN "errorFingerprint" TEXT;
UPDATE "InboxMessageAttempt"
SET
  "errorMessage" = 'An operation failure was recorded.',
  "errorFingerprint" = 'legacy-unavailable'
WHERE "errorMessage" IS NOT NULL;

CREATE TABLE "RuntimeSchemaMetadata" (
  "key" TEXT NOT NULL PRIMARY KEY,
  "value" TEXT NOT NULL,
  "updatedAt" DATETIME NOT NULL
);
INSERT INTO "RuntimeSchemaMetadata" ("key", "value", "updatedAt")
VALUES ('schemaVersion', 'milestone-6.3', CURRENT_TIMESTAMP);

CREATE TABLE "TrustedWebhookVerifierRegistration" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "verifierId" TEXT NOT NULL,
  "configVersion" TEXT NOT NULL,
  "providerKind" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "productionApproved" BOOLEAN NOT NULL DEFAULT false,
  "registeredAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "TrustedWebhookVerifierRegistration" (
  "id", "verifierId", "configVersion", "providerKind", "enabled",
  "productionApproved"
) VALUES (
  'verifier_ficos_crm_hmac_sha256_v1',
  'ficos.crm.hmac-sha256',
  '1',
  'CRM',
  true,
  true
);
CREATE UNIQUE INDEX "TrustedWebhookVerifierRegistration_verifierId_configVersion_key"
ON "TrustedWebhookVerifierRegistration"("verifierId", "configVersion");
CREATE INDEX "TrustedWebhookVerifierRegistration_providerKind_enabled_idx"
ON "TrustedWebhookVerifierRegistration"("providerKind", "enabled");

CREATE TABLE "new_WebhookVerificationEvidence" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "agencyId" TEXT,
  "agencyScopeKey" TEXT NOT NULL,
  "providerKind" TEXT NOT NULL,
  "providerEventId" TEXT NOT NULL,
  "verifierId" TEXT NOT NULL,
  "verifierConfigVersion" TEXT NOT NULL,
  "signatureVersion" TEXT NOT NULL,
  "signedTimestamp" DATETIME NOT NULL,
  "exactSignedPayloadHash" TEXT NOT NULL,
  "processingPayloadHash" TEXT NOT NULL,
  "replayIdentity" TEXT NOT NULL,
  "inboxBindingId" TEXT NOT NULL,
  "verifiedAt" DATETIME NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_WebhookVerificationEvidence" (
  "id", "agencyId", "agencyScopeKey", "providerKind", "providerEventId",
  "verifierId", "verifierConfigVersion", "signatureVersion",
  "signedTimestamp", "exactSignedPayloadHash", "processingPayloadHash",
  "replayIdentity", "inboxBindingId", "verifiedAt", "createdAt"
)
SELECT
  evidence."id",
  inbox."agencyId",
  COALESCE(inbox."agencyId", '__system__'),
  evidence."providerKind",
  COALESCE(evidence."providerEventId", inbox."externalEventId", 'legacy-' || evidence."id"),
  'legacy.unverified',
  '0',
  evidence."signatureVersion",
  evidence."signedTimestamp",
  evidence."canonicalPayloadHash",
  evidence."canonicalPayloadHash",
  evidence."replayIdentity",
  'legacy-evidence:' || evidence."id",
  evidence."verifiedAt",
  evidence."createdAt"
FROM "WebhookVerificationEvidence" evidence
LEFT JOIN "InboxMessage" inbox
  ON inbox."verificationEvidenceId" = evidence."id";

CREATE TABLE "new_InboxMessage" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "agencyId" TEXT,
  "agencyScopeKey" TEXT NOT NULL,
  "providerKind" TEXT NOT NULL,
  "externalEventId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "headers" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'RECEIVED',
  "signatureVerified" BOOLEAN NOT NULL,
  "verificationEvidenceId" TEXT,
  "verifierId" TEXT,
  "verifierConfigVersion" TEXT,
  "exactSignedPayloadHash" TEXT,
  "processingPayloadHash" TEXT,
  "evidenceReplayIdentity" TEXT,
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
  "failureFingerprint" TEXT,
  "legacyStatus" TEXT,
  "requestId" TEXT NOT NULL,
  "conversationId" TEXT NOT NULL,
  "traceId" TEXT NOT NULL,
  "receivedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "InboxMessage_agencyId_fkey"
    FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "InboxMessage_verificationEvidenceId_fkey"
    FOREIGN KEY ("verificationEvidenceId")
    REFERENCES "new_WebhookVerificationEvidence" ("id")
    ON DELETE RESTRICT ON UPDATE RESTRICT
);
INSERT INTO "new_InboxMessage" (
  "id", "agencyId", "agencyScopeKey", "providerKind", "externalEventId",
  "eventType", "payload", "headers", "status", "signatureVerified",
  "verificationEvidenceId", "replayKey", "idempotencyKey", "attemptCount",
  "maxAttempts", "nextAttemptAt", "processedAt", "processingGeneration",
  "failureCode", "failureMessage", "failureFingerprint", "legacyStatus",
  "requestId", "conversationId", "traceId", "receivedAt", "updatedAt"
)
SELECT
  "id",
  "agencyId",
  COALESCE("agencyId", '__system__'),
  "providerKind",
  "externalEventId",
  "eventType",
  "payload",
  "headers",
  CASE WHEN "status" = 'REJECTED' THEN 'REJECTED' ELSE 'QUARANTINED' END,
  false,
  NULL,
  "replayKey",
  "idempotencyKey",
  "attemptCount",
  "maxAttempts",
  "nextAttemptAt",
  "processedAt",
  "processingGeneration",
  CASE
    WHEN "status" = 'REJECTED' THEN COALESCE("failureCode", 'SIGNATURE_REJECTED')
    ELSE 'LEGACY_UNVERIFIED'
  END,
  CASE
    WHEN "status" = 'REJECTED' THEN 'An unverified inbound message was rejected.'
    ELSE 'Legacy inbound history was quarantined because exact signed-byte provenance is unavailable.'
  END,
  'legacy-unavailable',
  "status",
  "requestId",
  "conversationId",
  "traceId",
  "receivedAt",
  "updatedAt"
FROM "InboxMessage";

DROP TABLE "InboxMessage";
DROP TABLE "WebhookVerificationEvidence";
ALTER TABLE "new_WebhookVerificationEvidence"
RENAME TO "WebhookVerificationEvidence";
ALTER TABLE "new_InboxMessage" RENAME TO "InboxMessage";

CREATE UNIQUE INDEX "InboxMessage_verificationEvidenceId_key"
ON "InboxMessage"("verificationEvidenceId");
CREATE UNIQUE INDEX "InboxMessage_agencyScopeKey_idempotencyKey_key"
ON "InboxMessage"("agencyScopeKey", "idempotencyKey");
CREATE UNIQUE INDEX "InboxMessage_agencyScopeKey_providerKind_externalEventId_key"
ON "InboxMessage"("agencyScopeKey", "providerKind", "externalEventId");
CREATE INDEX "InboxMessage_status_nextAttemptAt_idx"
ON "InboxMessage"("status", "nextAttemptAt");
CREATE INDEX "InboxMessage_status_processingLeaseExpiresAt_idx"
ON "InboxMessage"("status", "processingLeaseExpiresAt");
CREATE INDEX "InboxMessage_processingClaimToken_processingGeneration_idx"
ON "InboxMessage"("processingClaimToken", "processingGeneration");
CREATE INDEX "InboxMessage_agencyId_providerKind_status_idx"
ON "InboxMessage"("agencyId", "providerKind", "status");

CREATE UNIQUE INDEX "WebhookVerificationEvidence_inboxBindingId_key"
ON "WebhookVerificationEvidence"("inboxBindingId");
CREATE UNIQUE INDEX "WebhookVerificationEvidence_agencyScopeKey_replayIdentity_key"
ON "WebhookVerificationEvidence"("agencyScopeKey", "replayIdentity");
CREATE INDEX "WebhookVerificationEvidence_agencyScopeKey_providerKind_providerEventId_idx"
ON "WebhookVerificationEvidence"("agencyScopeKey", "providerKind", "providerEventId");
CREATE INDEX "WebhookVerificationEvidence_verifierId_verifierConfigVersion_idx"
ON "WebhookVerificationEvidence"("verifierId", "verifierConfigVersion");
CREATE INDEX "WebhookVerificationEvidence_providerKind_exactSignedPayloadHash_idx"
ON "WebhookVerificationEvidence"("providerKind", "exactSignedPayloadHash");
CREATE INDEX "WebhookVerificationEvidence_providerKind_processingPayloadHash_idx"
ON "WebhookVerificationEvidence"("providerKind", "processingPayloadHash");
CREATE INDEX "WebhookVerificationEvidence_verifiedAt_idx"
ON "WebhookVerificationEvidence"("verifiedAt");

CREATE TABLE "new_OutboxMessage" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "agencyId" TEXT,
  "agencyScopeKey" TEXT NOT NULL,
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
  "lastErrorFingerprint" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "conversationId" TEXT NOT NULL,
  "traceId" TEXT NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "OutboxMessage_agencyId_fkey"
    FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_OutboxMessage" (
  "id", "agencyId", "agencyScopeKey", "providerKind", "messageType",
  "payload", "headers", "status", "attemptCount", "maxAttempts",
  "scheduledAt", "deliveredAt", "deliveryClaimToken", "deliveryGeneration",
  "deliveryWorkerId", "deliveryStartedAt", "deliveryLeaseExpiresAt",
  "lastErrorCode", "lastErrorMessage", "lastErrorFingerprint",
  "idempotencyKey", "requestId", "conversationId", "traceId", "createdAt",
  "updatedAt"
)
SELECT
  "id", "agencyId", COALESCE("agencyId", '__system__'), "providerKind",
  "messageType", "payload", "headers", "status", "attemptCount",
  "maxAttempts", "scheduledAt", "deliveredAt", "deliveryClaimToken",
  "deliveryGeneration", "deliveryWorkerId", "deliveryStartedAt",
  "deliveryLeaseExpiresAt", "lastErrorCode",
  CASE WHEN "lastErrorMessage" IS NULL THEN NULL ELSE 'An operation failure was recorded.' END,
  CASE WHEN "lastErrorMessage" IS NULL THEN NULL ELSE 'legacy-unavailable' END,
  "idempotencyKey", "requestId", "conversationId", "traceId", "createdAt",
  "updatedAt"
FROM "OutboxMessage";
DROP TABLE "OutboxMessage";
ALTER TABLE "new_OutboxMessage" RENAME TO "OutboxMessage";
CREATE UNIQUE INDEX "OutboxMessage_agencyScopeKey_providerKind_messageType_idempotencyKey_key"
ON "OutboxMessage"("agencyScopeKey", "providerKind", "messageType", "idempotencyKey");
CREATE INDEX "OutboxMessage_status_scheduledAt_idx"
ON "OutboxMessage"("status", "scheduledAt");
CREATE INDEX "OutboxMessage_status_deliveryLeaseExpiresAt_idx"
ON "OutboxMessage"("status", "deliveryLeaseExpiresAt");
CREATE INDEX "OutboxMessage_deliveryClaimToken_deliveryGeneration_idx"
ON "OutboxMessage"("deliveryClaimToken", "deliveryGeneration");
CREATE INDEX "OutboxMessage_agencyId_providerKind_status_idx"
ON "OutboxMessage"("agencyId", "providerKind", "status");

CREATE TABLE "new_WebhookReplayRecord" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "providerKind" TEXT NOT NULL,
  "agencyScopeKey" TEXT NOT NULL,
  "verifierId" TEXT NOT NULL,
  "verifierConfigVersion" TEXT NOT NULL,
  "replayKey" TEXT NOT NULL,
  "signatureHash" TEXT NOT NULL,
  "receivedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" DATETIME NOT NULL
);
INSERT INTO "new_WebhookReplayRecord" (
  "id", "providerKind", "agencyScopeKey", "verifierId",
  "verifierConfigVersion", "replayKey", "signatureHash", "receivedAt",
  "expiresAt"
)
SELECT
  "id", "providerKind", '__system__', 'legacy.unverified', '0',
  "replayKey", "signatureHash", "receivedAt", "expiresAt"
FROM "WebhookReplayRecord";
DROP TABLE "WebhookReplayRecord";
ALTER TABLE "new_WebhookReplayRecord" RENAME TO "WebhookReplayRecord";
CREATE UNIQUE INDEX "WebhookReplayRecord_agencyScopeKey_providerKind_replayKey_key"
ON "WebhookReplayRecord"("agencyScopeKey", "providerKind", "replayKey");
CREATE INDEX "WebhookReplayRecord_expiresAt_idx"
ON "WebhookReplayRecord"("expiresAt");

CREATE TABLE "new_DeadLetterJob" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "agencyId" TEXT,
  "jobId" TEXT NOT NULL,
  "queueName" TEXT NOT NULL,
  "jobType" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "failureCode" TEXT NOT NULL,
  "failureMessage" TEXT NOT NULL,
  "failureFingerprint" TEXT NOT NULL,
  "attempts" INTEGER NOT NULL,
  "requestId" TEXT NOT NULL,
  "conversationId" TEXT NOT NULL,
  "traceId" TEXT NOT NULL,
  "deadLetteredAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DeadLetterJob_agencyId_fkey"
    FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "DeadLetterJob_jobId_fkey"
    FOREIGN KEY ("jobId") REFERENCES "DurableJob" ("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_DeadLetterJob" (
  "id", "agencyId", "jobId", "queueName", "jobType", "payload",
  "failureCode", "failureMessage", "failureFingerprint", "attempts",
  "requestId", "conversationId", "traceId", "deadLetteredAt"
)
SELECT
  "id", "agencyId", "jobId", "queueName", "jobType", "payload",
  "failureCode", 'An operation failure was recorded.', 'legacy-unavailable',
  "attempts", "requestId", "conversationId", "traceId", "deadLetteredAt"
FROM "DeadLetterJob";
DROP TABLE "DeadLetterJob";
ALTER TABLE "new_DeadLetterJob" RENAME TO "DeadLetterJob";
CREATE UNIQUE INDEX "DeadLetterJob_jobId_key" ON "DeadLetterJob"("jobId");
CREATE INDEX "DeadLetterJob_agencyId_deadLetteredAt_idx"
ON "DeadLetterJob"("agencyId", "deadLetteredAt");
CREATE INDEX "DeadLetterJob_queueName_deadLetteredAt_idx"
ON "DeadLetterJob"("queueName", "deadLetteredAt");

-- Evidence and verifier registrations are permanent trust records.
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
CREATE TRIGGER "TrustedWebhookVerifierRegistration_prevent_update"
BEFORE UPDATE ON "TrustedWebhookVerifierRegistration"
BEGIN
  SELECT RAISE(ABORT, 'Trusted verifier registrations are migration-controlled');
END;
CREATE TRIGGER "TrustedWebhookVerifierRegistration_prevent_delete"
BEFORE DELETE ON "TrustedWebhookVerifierRegistration"
BEGIN
  SELECT RAISE(ABORT, 'Trusted verifier registrations are migration-controlled');
END;

-- Every accepted or attempted state must match all immutable evidence content
-- and an enabled registered verifier.
CREATE TRIGGER "InboxMessage_require_bound_evidence_insert"
BEFORE INSERT ON "InboxMessage"
WHEN NEW."status" IN (
  'VALIDATED', 'PROCESSING', 'RETRY_SCHEDULED', 'PROCESSED', 'FAILED',
  'DEAD_LETTER'
) AND NOT EXISTS (
  SELECT 1
  FROM "WebhookVerificationEvidence" evidence
  JOIN "TrustedWebhookVerifierRegistration" verifier
    ON verifier."verifierId" = evidence."verifierId"
   AND verifier."configVersion" = evidence."verifierConfigVersion"
   AND verifier."providerKind" = evidence."providerKind"
   AND verifier."enabled" = true
  WHERE evidence."id" = NEW."verificationEvidenceId"
    AND evidence."inboxBindingId" = NEW."id"
    AND evidence."agencyScopeKey" = NEW."agencyScopeKey"
    AND (
      evidence."agencyId" = NEW."agencyId"
      OR (evidence."agencyId" IS NULL AND NEW."agencyId" IS NULL)
    )
    AND evidence."providerKind" = NEW."providerKind"
    AND evidence."providerEventId" = NEW."externalEventId"
    AND evidence."verifierId" = NEW."verifierId"
    AND evidence."verifierConfigVersion" = NEW."verifierConfigVersion"
    AND evidence."exactSignedPayloadHash" = NEW."exactSignedPayloadHash"
    AND evidence."processingPayloadHash" = NEW."processingPayloadHash"
    AND evidence."replayIdentity" = NEW."evidenceReplayIdentity"
    AND NEW."signatureVerified" = true
)
BEGIN
  SELECT RAISE(ABORT, 'Inbox executable state does not match trusted evidence');
END;

CREATE TRIGGER "InboxMessage_require_bound_evidence_update"
BEFORE UPDATE ON "InboxMessage"
WHEN NEW."status" IN (
  'VALIDATED', 'PROCESSING', 'RETRY_SCHEDULED', 'PROCESSED', 'FAILED',
  'DEAD_LETTER'
) AND NOT EXISTS (
  SELECT 1
  FROM "WebhookVerificationEvidence" evidence
  JOIN "TrustedWebhookVerifierRegistration" verifier
    ON verifier."verifierId" = evidence."verifierId"
   AND verifier."configVersion" = evidence."verifierConfigVersion"
   AND verifier."providerKind" = evidence."providerKind"
   AND verifier."enabled" = true
  WHERE evidence."id" = NEW."verificationEvidenceId"
    AND evidence."inboxBindingId" = NEW."id"
    AND evidence."agencyScopeKey" = NEW."agencyScopeKey"
    AND (
      evidence."agencyId" = NEW."agencyId"
      OR (evidence."agencyId" IS NULL AND NEW."agencyId" IS NULL)
    )
    AND evidence."providerKind" = NEW."providerKind"
    AND evidence."providerEventId" = NEW."externalEventId"
    AND evidence."verifierId" = NEW."verifierId"
    AND evidence."verifierConfigVersion" = NEW."verifierConfigVersion"
    AND evidence."exactSignedPayloadHash" = NEW."exactSignedPayloadHash"
    AND evidence."processingPayloadHash" = NEW."processingPayloadHash"
    AND evidence."replayIdentity" = NEW."evidenceReplayIdentity"
    AND NEW."signatureVerified" = true
)
BEGIN
  SELECT RAISE(ABORT, 'Inbox executable state does not match trusted evidence');
END;

CREATE TRIGGER "InboxMessage_unverified_is_terminal"
BEFORE UPDATE ON "InboxMessage"
WHEN OLD."status" IN ('REJECTED', 'QUARANTINED')
  AND NEW."status" != OLD."status"
BEGIN
  SELECT RAISE(ABORT, 'Rejected and quarantined inbox records are terminal');
END;

CREATE TRIGGER "InboxMessage_bound_record_prevent_delete"
BEFORE DELETE ON "InboxMessage"
WHEN OLD."verificationEvidenceId" IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'Evidence-bound inbox records cannot be deleted');
END;

-- Rebuild immutable dead-letter triggers lost during table replacement.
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

PRAGMA foreign_key_check;
COMMIT;
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
