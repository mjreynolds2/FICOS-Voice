-- Existing inbox records predate opaque verification evidence. Any unfinished
-- record that would otherwise be execution-eligible is quarantined.
UPDATE "InboxMessage"
SET
    "status" = 'REJECTED',
    "signatureVerified" = false,
    "processingClaimToken" = NULL,
    "processingWorkerId" = NULL,
    "processingStartedAt" = NULL,
    "processingLeaseExpiresAt" = NULL,
    "failureCode" = 'MISSING_WEBHOOK_VERIFICATION_EVIDENCE',
    "failureMessage" = 'Legacy inbound message quarantined because trusted webhook evidence is unavailable.'
WHERE
    "verificationEvidenceId" IS NULL
    AND "status" IN ('RECEIVED', 'VALIDATED', 'PROCESSING', 'RETRY_SCHEDULED');

-- Executable inbox states must always remain bound to immutable evidence.
CREATE TRIGGER "InboxMessage_require_verification_evidence_insert"
BEFORE INSERT ON "InboxMessage"
WHEN
    NEW."status" IN ('VALIDATED', 'PROCESSING', 'RETRY_SCHEDULED')
    AND (
        NEW."signatureVerified" != 1
        OR NEW."verificationEvidenceId" IS NULL
    )
BEGIN
    SELECT RAISE(ABORT, 'Executable inbox records require verified webhook evidence');
END;

CREATE TRIGGER "InboxMessage_require_verification_evidence_update"
BEFORE UPDATE ON "InboxMessage"
WHEN
    NEW."status" IN ('VALIDATED', 'PROCESSING', 'RETRY_SCHEDULED')
    AND (
        NEW."signatureVerified" != 1
        OR NEW."verificationEvidenceId" IS NULL
    )
BEGIN
    SELECT RAISE(ABORT, 'Executable inbox records require verified webhook evidence');
END;

-- Rejected/unsigned provider input is permanently quarantined.
CREATE TRIGGER "InboxMessage_rejected_is_terminal"
BEFORE UPDATE ON "InboxMessage"
WHEN OLD."status" = 'REJECTED' AND NEW."status" != 'REJECTED'
BEGIN
    SELECT RAISE(ABORT, 'Rejected inbox records are terminal');
END;
