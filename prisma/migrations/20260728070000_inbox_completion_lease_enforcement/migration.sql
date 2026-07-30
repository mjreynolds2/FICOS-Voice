-- Database-time enforcement for fenced inbox completion.
PRAGMA foreign_keys=ON;
BEGIN IMMEDIATE;

DROP TRIGGER "InboxMessage_processing_claim_transition";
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

DROP TRIGGER IF EXISTS "InboxMessage_processing_claim_immutable";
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

DROP TRIGGER "InboxMessage_processing_completion_transition";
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

UPDATE "RuntimeSchemaMetadata"
SET "value" = 'milestone-6.5', "updatedAt" = CURRENT_TIMESTAMP
WHERE "key" = 'schemaVersion';

PRAGMA foreign_key_check;
COMMIT;
