-- Final Milestone 6 release trust integrity.
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
BEGIN IMMEDIATE;

ALTER TABLE "DurableJob"
ADD COLUMN "agencyScopeKey" TEXT NOT NULL DEFAULT '__system__';
UPDATE "DurableJob"
SET "agencyScopeKey" = COALESCE("agencyId", '__system__');
DROP INDEX "DurableJob_queueName_idempotencyKey_key";
CREATE UNIQUE INDEX "DurableJob_agencyScopeKey_queueName_jobType_idempotencyKey_key"
ON "DurableJob"(
  "agencyScopeKey", "queueName", "jobType", "idempotencyKey"
);

DROP TRIGGER "TrustedWebhookVerifierRegistration_prevent_update";
DROP TRIGGER "TrustedWebhookVerifierRegistration_prevent_delete";
ALTER TABLE "TrustedWebhookVerifierRegistration"
ADD COLUMN "configurationFingerprint" TEXT;

ALTER TABLE "WebhookVerificationEvidence"
ADD COLUMN "configurationFingerprint" TEXT;
ALTER TABLE "WebhookVerificationEvidence"
ADD COLUMN "intakeNonce" TEXT;

ALTER TABLE "InboxMessage" ADD COLUMN "intakeReceiptId" TEXT;
ALTER TABLE "InboxMessage" ADD COLUMN "processingResultClaimToken" TEXT;
CREATE UNIQUE INDEX "InboxMessage_intakeReceiptId_key"
ON "InboxMessage"("intakeReceiptId");

CREATE TABLE "WebhookIntakeReceipt" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "agencyId" TEXT,
  "agencyScopeKey" TEXT NOT NULL,
  "providerKind" TEXT NOT NULL,
  "externalEventId" TEXT NOT NULL,
  "replayRecordId" TEXT NOT NULL,
  "verificationEvidenceId" TEXT NOT NULL,
  "inboxId" TEXT NOT NULL,
  "verifierId" TEXT NOT NULL,
  "verifierConfigVersion" TEXT NOT NULL,
  "configurationFingerprint" TEXT NOT NULL,
  "exactSignedPayloadHash" TEXT NOT NULL,
  "processingPayloadHash" TEXT NOT NULL,
  "replayIdentity" TEXT NOT NULL,
  "intakeNonce" TEXT NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WebhookIntakeReceipt_replayRecordId_fkey"
    FOREIGN KEY ("replayRecordId") REFERENCES "WebhookReplayRecord" ("id")
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "WebhookIntakeReceipt_verificationEvidenceId_fkey"
    FOREIGN KEY ("verificationEvidenceId")
    REFERENCES "WebhookVerificationEvidence" ("id")
    ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX "WebhookIntakeReceipt_replayRecordId_key"
ON "WebhookIntakeReceipt"("replayRecordId");
CREATE UNIQUE INDEX "WebhookIntakeReceipt_verificationEvidenceId_key"
ON "WebhookIntakeReceipt"("verificationEvidenceId");
CREATE UNIQUE INDEX "WebhookIntakeReceipt_inboxId_key"
ON "WebhookIntakeReceipt"("inboxId");
CREATE UNIQUE INDEX "WebhookIntakeReceipt_intakeNonce_key"
ON "WebhookIntakeReceipt"("intakeNonce");
CREATE INDEX "WebhookIntakeReceipt_agencyScopeKey_providerKind_externalEventId_idx"
ON "WebhookIntakeReceipt"(
  "agencyScopeKey", "providerKind", "externalEventId"
);
CREATE INDEX "WebhookIntakeReceipt_verifierId_verifierConfigVersion_configurationFingerprint_idx"
ON "WebhookIntakeReceipt"(
  "verifierId", "verifierConfigVersion", "configurationFingerprint"
);

UPDATE "RuntimeSchemaMetadata"
SET "value" = 'milestone-6.4', "updatedAt" = CURRENT_TIMESTAMP
WHERE "key" = 'schemaVersion';

CREATE TRIGGER "TrustedWebhookVerifierRegistration_prevent_update"
BEFORE UPDATE ON "TrustedWebhookVerifierRegistration"
WHEN NOT (
  OLD."configurationFingerprint" IS NULL
  AND NEW."configurationFingerprint" IS NOT NULL
  AND length(NEW."configurationFingerprint") = 64
  AND NEW."configurationFingerprint" NOT GLOB '*[^0-9a-f]*'
  AND NEW."id" IS OLD."id"
  AND NEW."verifierId" IS OLD."verifierId"
  AND NEW."configVersion" IS OLD."configVersion"
  AND NEW."providerKind" IS OLD."providerKind"
  AND NEW."enabled" IS OLD."enabled"
  AND NEW."productionApproved" IS OLD."productionApproved"
  AND NEW."registeredAt" IS OLD."registeredAt"
)
BEGIN
  SELECT RAISE(ABORT, 'Trusted verifier registrations are migration-controlled');
END;
CREATE TRIGGER "TrustedWebhookVerifierRegistration_prevent_delete"
BEFORE DELETE ON "TrustedWebhookVerifierRegistration"
BEGIN
  SELECT RAISE(ABORT, 'Trusted verifier registrations are migration-controlled');
END;

CREATE TRIGGER "WebhookVerificationEvidence_require_replay_binding"
BEFORE INSERT ON "WebhookVerificationEvidence"
WHEN NOT EXISTS (
  SELECT 1
  FROM "WebhookReplayRecord" replay
  JOIN "TrustedWebhookVerifierRegistration" verifier
    ON verifier."verifierId" = NEW."verifierId"
   AND verifier."configVersion" = NEW."verifierConfigVersion"
   AND verifier."providerKind" = NEW."providerKind"
   AND verifier."configurationFingerprint" =
       NEW."configurationFingerprint"
   AND verifier."enabled" = true
  WHERE replay."agencyScopeKey" = NEW."agencyScopeKey"
    AND replay."providerKind" = NEW."providerKind"
    AND replay."verifierId" = NEW."verifierId"
    AND replay."verifierConfigVersion" = NEW."verifierConfigVersion"
    AND replay."replayKey" = NEW."replayIdentity"
)
BEGIN
  SELECT RAISE(ABORT, 'Webhook evidence lacks a reserved replay and approved verifier');
END;

CREATE TRIGGER "WebhookIntakeReceipt_require_complete_binding"
BEFORE INSERT ON "WebhookIntakeReceipt"
WHEN NOT EXISTS (
  SELECT 1
  FROM "WebhookReplayRecord" replay
  JOIN "WebhookVerificationEvidence" evidence
    ON evidence."id" = NEW."verificationEvidenceId"
  JOIN "TrustedWebhookVerifierRegistration" verifier
    ON verifier."verifierId" = NEW."verifierId"
   AND verifier."configVersion" = NEW."verifierConfigVersion"
   AND verifier."providerKind" = NEW."providerKind"
   AND verifier."configurationFingerprint" =
       NEW."configurationFingerprint"
   AND verifier."enabled" = true
  WHERE replay."id" = NEW."replayRecordId"
    AND replay."agencyScopeKey" = NEW."agencyScopeKey"
    AND replay."providerKind" = NEW."providerKind"
    AND replay."verifierId" = NEW."verifierId"
    AND replay."verifierConfigVersion" = NEW."verifierConfigVersion"
    AND replay."replayKey" = NEW."replayIdentity"
    AND evidence."agencyScopeKey" = NEW."agencyScopeKey"
    AND (
      evidence."agencyId" = NEW."agencyId"
      OR (evidence."agencyId" IS NULL AND NEW."agencyId" IS NULL)
    )
    AND evidence."providerKind" = NEW."providerKind"
    AND evidence."providerEventId" = NEW."externalEventId"
    AND evidence."verifierId" = NEW."verifierId"
    AND evidence."verifierConfigVersion" = NEW."verifierConfigVersion"
    AND evidence."configurationFingerprint" =
        NEW."configurationFingerprint"
    AND evidence."exactSignedPayloadHash" =
        NEW."exactSignedPayloadHash"
    AND evidence."processingPayloadHash" = NEW."processingPayloadHash"
    AND evidence."replayIdentity" = NEW."replayIdentity"
    AND evidence."inboxBindingId" = NEW."inboxId"
    AND evidence."intakeNonce" = NEW."intakeNonce"
)
BEGIN
  SELECT RAISE(ABORT, 'Webhook intake receipt lacks a complete trust binding');
END;

CREATE TRIGGER "WebhookIntakeReceipt_prevent_update"
BEFORE UPDATE ON "WebhookIntakeReceipt"
BEGIN
  SELECT RAISE(ABORT, 'Webhook intake receipts are immutable');
END;
CREATE TRIGGER "WebhookIntakeReceipt_prevent_delete"
BEFORE DELETE ON "WebhookIntakeReceipt"
BEGIN
  SELECT RAISE(ABORT, 'Webhook intake receipts are immutable');
END;
CREATE TRIGGER "WebhookReplayRecord_bound_prevent_update"
BEFORE UPDATE ON "WebhookReplayRecord"
WHEN EXISTS (
  SELECT 1 FROM "WebhookIntakeReceipt"
  WHERE "replayRecordId" = OLD."id"
)
BEGIN
  SELECT RAISE(ABORT, 'Accepted webhook replay reservations are immutable');
END;
CREATE TRIGGER "WebhookReplayRecord_bound_prevent_delete"
BEFORE DELETE ON "WebhookReplayRecord"
WHEN EXISTS (
  SELECT 1 FROM "WebhookIntakeReceipt"
  WHERE "replayRecordId" = OLD."id"
)
BEGIN
  SELECT RAISE(ABORT, 'Accepted webhook replay reservations are permanent');
END;

DROP TRIGGER "InboxMessage_require_bound_evidence_insert";
DROP TRIGGER "InboxMessage_require_bound_evidence_update";
DROP TRIGGER "InboxMessage_unverified_is_terminal";
DROP TRIGGER "InboxMessage_bound_record_prevent_delete";

CREATE TRIGGER "InboxMessage_require_intake_receipt_insert"
BEFORE INSERT ON "InboxMessage"
WHEN NEW."status" IN (
  'VALIDATED', 'PROCESSING', 'RETRY_SCHEDULED', 'PROCESSED', 'FAILED',
  'DEAD_LETTER'
) AND NOT EXISTS (
  SELECT 1
  FROM "WebhookIntakeReceipt" receipt
  JOIN "WebhookVerificationEvidence" evidence
    ON evidence."id" = receipt."verificationEvidenceId"
  JOIN "WebhookReplayRecord" replay
    ON replay."id" = receipt."replayRecordId"
  JOIN "TrustedWebhookVerifierRegistration" verifier
    ON verifier."verifierId" = receipt."verifierId"
   AND verifier."configVersion" = receipt."verifierConfigVersion"
   AND verifier."providerKind" = receipt."providerKind"
   AND verifier."configurationFingerprint" =
       receipt."configurationFingerprint"
   AND verifier."enabled" = true
  WHERE receipt."id" = NEW."intakeReceiptId"
    AND receipt."inboxId" = NEW."id"
    AND receipt."verificationEvidenceId" = NEW."verificationEvidenceId"
    AND receipt."agencyScopeKey" = NEW."agencyScopeKey"
    AND (
      receipt."agencyId" = NEW."agencyId"
      OR (receipt."agencyId" IS NULL AND NEW."agencyId" IS NULL)
    )
    AND receipt."providerKind" = NEW."providerKind"
    AND receipt."externalEventId" = NEW."externalEventId"
    AND receipt."verifierId" = NEW."verifierId"
    AND receipt."verifierConfigVersion" = NEW."verifierConfigVersion"
    AND receipt."exactSignedPayloadHash" = NEW."exactSignedPayloadHash"
    AND receipt."processingPayloadHash" = NEW."processingPayloadHash"
    AND receipt."replayIdentity" = NEW."evidenceReplayIdentity"
    AND NEW."replayKey" = receipt."replayIdentity"
    AND NEW."signatureVerified" = true
    AND evidence."intakeNonce" = receipt."intakeNonce"
    AND replay."replayKey" = receipt."replayIdentity"
)
BEGIN
  SELECT RAISE(ABORT, 'Inbox executable state lacks a trusted intake receipt');
END;

CREATE TRIGGER "InboxMessage_require_intake_receipt_update"
BEFORE UPDATE ON "InboxMessage"
WHEN NEW."status" IN (
  'VALIDATED', 'PROCESSING', 'RETRY_SCHEDULED', 'PROCESSED', 'FAILED',
  'DEAD_LETTER'
) AND NOT EXISTS (
  SELECT 1
  FROM "WebhookIntakeReceipt" receipt
  JOIN "WebhookVerificationEvidence" evidence
    ON evidence."id" = receipt."verificationEvidenceId"
  JOIN "WebhookReplayRecord" replay
    ON replay."id" = receipt."replayRecordId"
  JOIN "TrustedWebhookVerifierRegistration" verifier
    ON verifier."verifierId" = receipt."verifierId"
   AND verifier."configVersion" = receipt."verifierConfigVersion"
   AND verifier."providerKind" = receipt."providerKind"
   AND verifier."configurationFingerprint" =
       receipt."configurationFingerprint"
   AND verifier."enabled" = true
  WHERE receipt."id" = NEW."intakeReceiptId"
    AND receipt."inboxId" = NEW."id"
    AND receipt."verificationEvidenceId" = NEW."verificationEvidenceId"
    AND receipt."agencyScopeKey" = NEW."agencyScopeKey"
    AND (
      receipt."agencyId" = NEW."agencyId"
      OR (receipt."agencyId" IS NULL AND NEW."agencyId" IS NULL)
    )
    AND receipt."providerKind" = NEW."providerKind"
    AND receipt."externalEventId" = NEW."externalEventId"
    AND receipt."verifierId" = NEW."verifierId"
    AND receipt."verifierConfigVersion" = NEW."verifierConfigVersion"
    AND receipt."exactSignedPayloadHash" = NEW."exactSignedPayloadHash"
    AND receipt."processingPayloadHash" = NEW."processingPayloadHash"
    AND receipt."replayIdentity" = NEW."evidenceReplayIdentity"
    AND NEW."replayKey" = receipt."replayIdentity"
    AND NEW."signatureVerified" = true
    AND evidence."intakeNonce" = receipt."intakeNonce"
    AND replay."replayKey" = receipt."replayIdentity"
)
BEGIN
  SELECT RAISE(ABORT, 'Inbox executable state lacks a trusted intake receipt');
END;

CREATE TRIGGER "InboxMessage_trusted_fields_immutable"
BEFORE UPDATE ON "InboxMessage"
WHEN OLD."intakeReceiptId" IS NOT NULL AND (
  NEW."agencyId" IS NOT OLD."agencyId"
  OR NEW."agencyScopeKey" IS NOT OLD."agencyScopeKey"
  OR NEW."providerKind" IS NOT OLD."providerKind"
  OR NEW."externalEventId" IS NOT OLD."externalEventId"
  OR NEW."eventType" IS NOT OLD."eventType"
  OR NEW."payload" IS NOT OLD."payload"
  OR NEW."headers" IS NOT OLD."headers"
  OR NEW."signatureVerified" IS NOT OLD."signatureVerified"
  OR NEW."verificationEvidenceId" IS NOT OLD."verificationEvidenceId"
  OR NEW."intakeReceiptId" IS NOT OLD."intakeReceiptId"
  OR NEW."verifierId" IS NOT OLD."verifierId"
  OR NEW."verifierConfigVersion" IS NOT OLD."verifierConfigVersion"
  OR NEW."exactSignedPayloadHash" IS NOT OLD."exactSignedPayloadHash"
  OR NEW."processingPayloadHash" IS NOT OLD."processingPayloadHash"
  OR NEW."evidenceReplayIdentity" IS NOT OLD."evidenceReplayIdentity"
  OR NEW."replayKey" IS NOT OLD."replayKey"
  OR NEW."idempotencyKey" IS NOT OLD."idempotencyKey"
)
BEGIN
  SELECT RAISE(ABORT, 'Trusted webhook intake fields are immutable');
END;

CREATE TRIGGER "InboxMessage_terminal_states"
BEFORE UPDATE ON "InboxMessage"
WHEN OLD."status" IN (
  'PROCESSED', 'FAILED', 'DEAD_LETTER', 'REJECTED', 'QUARANTINED'
) AND NEW."status" != OLD."status"
BEGIN
  SELECT RAISE(ABORT, 'Terminal inbox states cannot be reopened');
END;

CREATE TRIGGER "InboxMessage_legal_state_graph"
BEFORE UPDATE ON "InboxMessage"
WHEN OLD."status" != NEW."status" AND NOT (
  (OLD."status" = 'RECEIVED' AND NEW."status" IN ('REJECTED', 'QUARANTINED'))
  OR (OLD."status" = 'VALIDATED' AND NEW."status" = 'PROCESSING')
  OR (
    OLD."status" = 'PROCESSING'
    AND NEW."status" IN (
      'PROCESSED', 'RETRY_SCHEDULED', 'FAILED', 'DEAD_LETTER'
    )
  )
  OR (
    OLD."status" = 'RETRY_SCHEDULED'
    AND NEW."status" = 'PROCESSING'
  )
)
BEGIN
  SELECT RAISE(ABORT, 'Illegal inbox state transition');
END;

CREATE TRIGGER "InboxMessage_processing_claim_transition"
BEFORE UPDATE ON "InboxMessage"
WHEN NEW."status" = 'PROCESSING' AND OLD."status" IN (
  'VALIDATED', 'RETRY_SCHEDULED'
) AND (
  NEW."processingClaimToken" IS NULL
  OR NEW."processingResultClaimToken" IS NOT NULL
  OR NEW."processingWorkerId" IS NULL
  OR NEW."processingStartedAt" IS NULL
  OR NEW."processingLeaseExpiresAt" IS NULL
  OR NEW."processingGeneration" != OLD."processingGeneration" + 1
  OR NEW."attemptCount" != OLD."attemptCount"
  OR NEW."attemptCount" >= NEW."maxAttempts"
  OR (
    OLD."status" = 'RETRY_SCHEDULED'
    AND (
      OLD."nextAttemptAt" IS NULL
      OR julianday(OLD."nextAttemptAt") >
         julianday(NEW."processingStartedAt")
    )
  )
)
BEGIN
  SELECT RAISE(ABORT, 'Inbox processing claim transition is invalid');
END;

CREATE TRIGGER "InboxMessage_processing_claim_immutable"
BEFORE UPDATE ON "InboxMessage"
WHEN OLD."status" = 'PROCESSING' AND NEW."status" = 'PROCESSING' AND (
  NEW."processingClaimToken" IS NOT OLD."processingClaimToken"
  OR NEW."processingGeneration" != OLD."processingGeneration"
  OR NEW."processingWorkerId" IS NOT OLD."processingWorkerId"
  OR NEW."processingStartedAt" IS NOT OLD."processingStartedAt"
  OR NEW."processingLeaseExpiresAt" IS NOT OLD."processingLeaseExpiresAt"
)
BEGIN
  SELECT RAISE(ABORT, 'Active inbox processing claims are immutable');
END;

CREATE TRIGGER "InboxMessage_processing_completion_transition"
BEFORE UPDATE ON "InboxMessage"
WHEN OLD."status" = 'PROCESSING'
  AND NEW."status" IN (
    'PROCESSED', 'RETRY_SCHEDULED', 'FAILED', 'DEAD_LETTER'
  )
  AND (
    OLD."processingClaimToken" IS NULL
    OR OLD."processingWorkerId" IS NULL
    OR OLD."processingLeaseExpiresAt" IS NULL
    OR (
      julianday(OLD."processingLeaseExpiresAt") <= julianday('now')
      AND NOT (
        NEW."status" IN ('RETRY_SCHEDULED', 'DEAD_LETTER')
        AND NEW."failureCode" IN ('LEASE_EXPIRED', 'RETRY_EXHAUSTED')
      )
    )
    OR NEW."processingClaimToken" IS NOT NULL
    OR NEW."processingResultClaimToken" IS NOT OLD."processingClaimToken"
    OR NEW."processingWorkerId" IS NOT NULL
    OR NEW."processingLeaseExpiresAt" IS NOT NULL
    OR NEW."processingGeneration" != OLD."processingGeneration"
    OR NEW."attemptCount" != OLD."attemptCount" + 1
    OR (
      NEW."status" = 'RETRY_SCHEDULED'
      AND (
        NEW."nextAttemptAt" IS NULL
        OR NEW."attemptCount" >= NEW."maxAttempts"
      )
    )
  )
BEGIN
  SELECT RAISE(ABORT, 'Inbox processing completion transition is invalid');
END;

CREATE TRIGGER "InboxMessage_bound_record_prevent_delete"
BEFORE DELETE ON "InboxMessage"
WHEN OLD."intakeReceiptId" IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'Receipt-bound inbox records cannot be deleted');
END;

PRAGMA foreign_key_check;
COMMIT;
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
