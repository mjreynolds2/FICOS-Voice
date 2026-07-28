-- CreateTable
CREATE TABLE "AgencyPermissionGrant" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "membershipId" TEXT NOT NULL,
    "permission" TEXT NOT NULL,
    "grantedByUserId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "grantedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" DATETIME,
    CONSTRAINT "AgencyPermissionGrant_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AgencyPermissionGrant_membershipId_fkey" FOREIGN KEY ("membershipId") REFERENCES "AgencyMembership" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AgencyPermissionGrant_grantedByUserId_fkey" FOREIGN KEY ("grantedByUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "District" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "PolicyLifecycleEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "policyId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "fromStatus" TEXT,
    "toStatus" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "metadata" JSONB,
    "occurredAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PolicyLifecycleEvent_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PolicyLifecycleEvent_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "AvaPolicy" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PolicyLifecycleEvent_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PolicyImpactPreview" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "policyId" TEXT NOT NULL,
    "generatedByUserId" TEXT NOT NULL,
    "policyContentRevision" INTEGER NOT NULL,
    "activePolicyId" TEXT,
    "effectiveDate" DATETIME,
    "affectedAgencies" JSONB NOT NULL,
    "affectedConversationStates" JSONB NOT NULL,
    "affectedObjections" JSONB NOT NULL,
    "affectedTransferRules" JSONB NOT NULL,
    "affectedCallbackRules" JSONB NOT NULL,
    "affectedSimulations" JSONB NOT NULL,
    "conflicts" JSONB NOT NULL,
    "missingRequiredConfig" JSONB NOT NULL,
    "rollbackTargetId" TEXT,
    "validationWarnings" JSONB NOT NULL,
    "currentSimulationResults" JSONB NOT NULL,
    "proposedSimulationResults" JSONB NOT NULL,
    "behavioralDifferences" JSONB NOT NULL,
    "validForActivation" BOOLEAN NOT NULL,
    "generatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PolicyImpactPreview_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PolicyImpactPreview_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "AvaPolicy" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PolicyImpactPreview_generatedByUserId_fkey" FOREIGN KEY ("generatedByUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ObjectionPolicyRule" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "policyId" TEXT NOT NULL,
    "objectionKey" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "intentClassification" TEXT NOT NULL,
    "approvedResponseVariants" JSONB NOT NULL,
    "maximumAttempts" INTEGER NOT NULL,
    "followUpAction" TEXT NOT NULL,
    "transferEligible" BOOLEAN NOT NULL DEFAULT false,
    "callbackEligible" BOOLEAN NOT NULL DEFAULT false,
    "terminalCondition" TEXT NOT NULL,
    "complianceFlags" JSONB NOT NULL,
    "crmDisposition" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ObjectionPolicyRule_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "AvaPolicy" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "QueueOperatorEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "queueItemId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "fromStatus" TEXT NOT NULL,
    "toStatus" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "validation" JSONB,
    "metadata" JSONB,
    "occurredAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "QueueOperatorEvent_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "QueueOperatorEvent_queueItemId_fkey" FOREIGN KEY ("queueItemId") REFERENCES "AgencyZoomExecutionQueueItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "QueueOperatorEvent_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "HandoffDispositionEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "handoffId" TEXT NOT NULL,
    "fromStatus" TEXT NOT NULL,
    "toStatus" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "attemptedDestination" TEXT,
    "acceptingEmployeeId" TEXT,
    "customerStatus" TEXT,
    "transferDurationSeconds" INTEGER,
    "summaryDelivered" BOOLEAN,
    "completionReason" TEXT,
    "failureReason" TEXT,
    "retryEligible" BOOLEAN,
    "metadata" JSONB,
    "occurredAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HandoffDispositionEvent_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "HandoffDispositionEvent_handoffId_fkey" FOREIGN KEY ("handoffId") REFERENCES "LicensedAgentHandoff" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "HandoffDispositionEvent_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CallbackRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "workflowId" TEXT,
    "simulationSessionId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "customerRequestedAt" DATETIME NOT NULL,
    "timezone" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "assignedToUserId" TEXT,
    "preferredCommunicationMethod" TEXT NOT NULL,
    "notes" TEXT,
    "completionDisposition" TEXT,
    "agencyZoomCommandReferences" JSONB NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CallbackRecord_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CallbackRecord_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CallbackRecord_workflowId_fkey" FOREIGN KEY ("workflowId") REFERENCES "ConversationWorkflow" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "CallbackRecord_simulationSessionId_fkey" FOREIGN KEY ("simulationSessionId") REFERENCES "SimulatedProviderSession" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "CallbackRecord_assignedToUserId_fkey" FOREIGN KEY ("assignedToUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "CallbackRecord_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CallbackStatusEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "callbackId" TEXT NOT NULL,
    "fromStatus" TEXT NOT NULL,
    "toStatus" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "metadata" JSONB,
    "occurredAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CallbackStatusEvent_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CallbackStatusEvent_callbackId_fkey" FOREIGN KEY ("callbackId") REFERENCES "CallbackRecord" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CallbackStatusEvent_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CallbackAttempt" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "callbackId" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "attemptNumber" INTEGER NOT NULL,
    "outcome" TEXT NOT NULL,
    "notes" TEXT,
    "attemptedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CallbackAttempt_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CallbackAttempt_callbackId_fkey" FOREIGN KEY ("callbackId") REFERENCES "CallbackRecord" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CallbackAttempt_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "StructuredCrmNote" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "workflowId" TEXT,
    "simulationSessionId" TEXT,
    "category" TEXT NOT NULL,
    "structuredFields" JSONB NOT NULL,
    "summary" TEXT NOT NULL,
    "confidence" TEXT NOT NULL,
    "customerConfirmed" BOOLEAN NOT NULL,
    "agencyVisible" BOOLEAN NOT NULL DEFAULT true,
    "agencyZoomCommandMapping" JSONB NOT NULL,
    "creatorType" TEXT NOT NULL,
    "createdByUserId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StructuredCrmNote_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "StructuredCrmNote_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "StructuredCrmNote_workflowId_fkey" FOREIGN KEY ("workflowId") REFERENCES "ConversationWorkflow" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "StructuredCrmNote_simulationSessionId_fkey" FOREIGN KEY ("simulationSessionId") REFERENCES "SimulatedProviderSession" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "StructuredCrmNote_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "TransferTimeoutConfiguration" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "scope" TEXT NOT NULL,
    "agencyId" TEXT,
    "districtId" TEXT,
    "version" INTEGER NOT NULL,
    "timeoutSeconds" INTEGER NOT NULL DEFAULT 15,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "effectiveDate" DATETIME,
    "description" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TransferTimeoutConfiguration_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "TransferTimeoutConfiguration_districtId_fkey" FOREIGN KEY ("districtId") REFERENCES "District" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ProviderEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "simulationSessionId" TEXT,
    "providerKind" TEXT NOT NULL,
    "externalEventId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACCEPTED',
    "retryClassification" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "errorCode" TEXT,
    "occurredAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ProviderEvent_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ProviderEvent_simulationSessionId_fkey" FOREIGN KEY ("simulationSessionId") REFERENCES "SimulatedProviderSession" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SimulationRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "policyImpactPreviewId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "label" TEXT NOT NULL,
    "policySnapshot" JSONB NOT NULL,
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" DATETIME,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SimulationRun_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SimulationRun_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SimulatedProviderSession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "leadId" TEXT,
    "simulationRunId" TEXT NOT NULL,
    "scenarioKey" TEXT NOT NULL,
    "scenarioName" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "report" JSONB NOT NULL,
    "artifacts" JSONB NOT NULL,
    "externalCallsMade" BOOLEAN NOT NULL DEFAULT false,
    "externalCrmWrites" BOOLEAN NOT NULL DEFAULT false,
    "aiModelContacted" BOOLEAN NOT NULL DEFAULT false,
    "startedAt" DATETIME NOT NULL,
    "completedAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SimulatedProviderSession_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SimulatedProviderSession_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "SimulatedProviderSession_simulationRunId_fkey" FOREIGN KEY ("simulationRunId") REFERENCES "SimulationRun" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "RetentionPolicy" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "stableKey" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "recordType" TEXT NOT NULL,
    "classification" TEXT NOT NULL,
    "retentionDays" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "description" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RetentionPolicy_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "RetentionMetadata" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "classification" TEXT NOT NULL,
    "retentionPolicyKey" TEXT NOT NULL,
    "retentionStartDate" DATETIME NOT NULL,
    "scheduledDeletionDate" DATETIME,
    "legalHold" BOOLEAN NOT NULL DEFAULT false,
    "deletionStatus" TEXT NOT NULL DEFAULT 'NOT_ELIGIBLE',
    "redactionStatus" TEXT NOT NULL DEFAULT 'NOT_REQUIRED',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "RetentionMetadata_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "RetentionEligibilityPreview" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "generatedByUserId" TEXT NOT NULL,
    "asOf" DATETIME NOT NULL,
    "eligibleRecords" JSONB NOT NULL,
    "approachingRecords" JSONB NOT NULL,
    "blockedByLegalHold" JSONB NOT NULL,
    "missingPolicyRecords" JSONB NOT NULL,
    "generatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RetentionEligibilityPreview_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "RetentionEligibilityPreview_generatedByUserId_fkey" FOREIGN KEY ("generatedByUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Agency" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "phone" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'America/Chicago',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "districtId" TEXT,
    CONSTRAINT "Agency_districtId_fkey" FOREIGN KEY ("districtId") REFERENCES "District" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Agency" ("createdAt", "id", "name", "phone", "slug", "timezone", "updatedAt") SELECT "createdAt", "id", "name", "phone", "slug", "timezone", "updatedAt" FROM "Agency";
DROP TABLE "Agency";
ALTER TABLE "new_Agency" RENAME TO "Agency";
CREATE UNIQUE INDEX "Agency_slug_key" ON "Agency"("slug");
CREATE INDEX "Agency_districtId_idx" ON "Agency"("districtId");
CREATE TABLE "new_AgencyZoomExecutionQueueItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "plannedCommandId" TEXT NOT NULL,
    "approvalRequestId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "statusBeforeHold" TEXT,
    "payload" JSONB NOT NULL,
    "validationResult" JSONB,
    "idempotencyKey" TEXT NOT NULL,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" DATETIME,
    "lastError" TEXT,
    "holdReason" TEXT,
    "reviewedByUserId" TEXT,
    "reviewedAt" DATETIME,
    "approvedAt" DATETIME,
    "executionStartedAt" DATETIME,
    "completedAt" DATETIME,
    "cancelledAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "AgencyZoomExecutionQueueItem_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AgencyZoomExecutionQueueItem_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AgencyZoomExecutionQueueItem_plannedCommandId_fkey" FOREIGN KEY ("plannedCommandId") REFERENCES "PlannedAgencyZoomCommand" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AgencyZoomExecutionQueueItem_approvalRequestId_fkey" FOREIGN KEY ("approvalRequestId") REFERENCES "ApprovalRequest" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AgencyZoomExecutionQueueItem_reviewedByUserId_fkey" FOREIGN KEY ("reviewedByUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_AgencyZoomExecutionQueueItem" ("agencyId", "approvalRequestId", "approvedAt", "attemptCount", "cancelledAt", "completedAt", "createdAt", "executionStartedAt", "id", "idempotencyKey", "lastError", "leadId", "nextAttemptAt", "payload", "plannedCommandId", "status", "updatedAt") SELECT "agencyId", "approvalRequestId", "approvedAt", "attemptCount", "cancelledAt", "completedAt", "createdAt", "executionStartedAt", "id", "idempotencyKey", "lastError", "leadId", "nextAttemptAt", "payload", "plannedCommandId", "status", "updatedAt" FROM "AgencyZoomExecutionQueueItem";
DROP TABLE "AgencyZoomExecutionQueueItem";
ALTER TABLE "new_AgencyZoomExecutionQueueItem" RENAME TO "AgencyZoomExecutionQueueItem";
CREATE UNIQUE INDEX "AgencyZoomExecutionQueueItem_approvalRequestId_key" ON "AgencyZoomExecutionQueueItem"("approvalRequestId");
CREATE INDEX "AgencyZoomExecutionQueueItem_agencyId_status_createdAt_idx" ON "AgencyZoomExecutionQueueItem"("agencyId", "status", "createdAt");
CREATE INDEX "AgencyZoomExecutionQueueItem_leadId_createdAt_idx" ON "AgencyZoomExecutionQueueItem"("leadId", "createdAt");
CREATE UNIQUE INDEX "AgencyZoomExecutionQueueItem_agencyId_idempotencyKey_key" ON "AgencyZoomExecutionQueueItem"("agencyId", "idempotencyKey");
CREATE TABLE "new_AvaPolicy" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "stableKey" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "category" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "effectiveDate" DATETIME,
    "expirationDate" DATETIME,
    "description" TEXT NOT NULL,
    "configuration" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "approvalStatus" TEXT NOT NULL DEFAULT 'NOT_SUBMITTED',
    "authorId" TEXT,
    "reviewerId" TEXT,
    "submittedAt" DATETIME,
    "reviewedAt" DATETIME,
    "scheduledAt" DATETIME,
    "activatedAt" DATETIME,
    "supersededById" TEXT,
    "rollbackOfId" TEXT,
    "contentRevision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AvaPolicy_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AvaPolicy_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "AvaPolicy_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "AvaPolicy_supersededById_fkey" FOREIGN KEY ("supersededById") REFERENCES "AvaPolicy" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "AvaPolicy_rollbackOfId_fkey" FOREIGN KEY ("rollbackOfId") REFERENCES "AvaPolicy" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_AvaPolicy" ("agencyId", "category", "configuration", "createdAt", "description", "effectiveDate", "enabled", "id", "stableKey", "status", "supersededById", "version") SELECT "agencyId", "category", "configuration", "createdAt", "description", "effectiveDate", "enabled", "id", "stableKey", "status", "supersededById", "version" FROM "AvaPolicy";
DROP TABLE "AvaPolicy";
ALTER TABLE "new_AvaPolicy" RENAME TO "AvaPolicy";
UPDATE "AvaPolicy"
SET "category" = CASE "category"
    WHEN 'GREETING_STRATEGY' THEN 'GREETING'
    WHEN 'CONVERSATION_POLICY' THEN 'CONVERSATION'
    WHEN 'ESCALATION_POLICY' THEN 'ESCALATION'
    WHEN 'TRANSFER_POLICY' THEN 'TRANSFER'
    WHEN 'CALLBACK_POLICY' THEN 'CALLBACK'
    WHEN 'OBJECTION_POLICY' THEN 'OBJECTION_HANDLING'
    WHEN 'COMPLIANCE_POLICY' THEN 'COMPLIANCE'
    WHEN 'CONVERSATION_GOAL' THEN 'CONVERSATION'
    WHEN 'SUCCESS_METRIC' THEN 'SUCCESS_MEASUREMENT'
    ELSE "category"
END;
CREATE INDEX "AvaPolicy_agencyId_category_status_enabled_idx" ON "AvaPolicy"("agencyId", "category", "status", "enabled");
CREATE INDEX "AvaPolicy_agencyId_approvalStatus_createdAt_idx" ON "AvaPolicy"("agencyId", "approvalStatus", "createdAt");
CREATE INDEX "AvaPolicy_authorId_status_idx" ON "AvaPolicy"("authorId", "status");
CREATE UNIQUE INDEX "AvaPolicy_agencyId_stableKey_version_key" ON "AvaPolicy"("agencyId", "stableKey", "version");
CREATE TABLE "new_LicensedAgentHandoff" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "decisionPlanId" TEXT,
    "workflowId" TEXT,
    "reason" TEXT NOT NULL,
    "urgency" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "completedIntake" JSONB NOT NULL,
    "missingInformation" JSONB NOT NULL,
    "customerPreferences" JSONB NOT NULL,
    "plannedAgencyZoomActions" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PREPARED',
    "attemptedDestination" TEXT,
    "acceptedByUserId" TEXT,
    "customerStatus" TEXT,
    "transferDurationSeconds" INTEGER,
    "summaryDelivered" BOOLEAN NOT NULL DEFAULT false,
    "completionReason" TEXT,
    "failureReason" TEXT,
    "retryEligible" BOOLEAN NOT NULL DEFAULT false,
    "callbackId" TEXT,
    "assignedToUserId" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "LicensedAgentHandoff_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "LicensedAgentHandoff_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "LicensedAgentHandoff_decisionPlanId_fkey" FOREIGN KEY ("decisionPlanId") REFERENCES "DecisionPlan" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "LicensedAgentHandoff_workflowId_fkey" FOREIGN KEY ("workflowId") REFERENCES "ConversationWorkflow" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "LicensedAgentHandoff_assignedToUserId_fkey" FOREIGN KEY ("assignedToUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "LicensedAgentHandoff_acceptedByUserId_fkey" FOREIGN KEY ("acceptedByUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "LicensedAgentHandoff_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "LicensedAgentHandoff_callbackId_fkey" FOREIGN KEY ("callbackId") REFERENCES "CallbackRecord" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_LicensedAgentHandoff" ("agencyId", "assignedToUserId", "completedIntake", "createdAt", "createdByUserId", "customerPreferences", "decisionPlanId", "id", "leadId", "missingInformation", "plannedAgencyZoomActions", "reason", "status", "summary", "updatedAt", "urgency", "workflowId") SELECT "agencyId", "assignedToUserId", "completedIntake", "createdAt", "createdByUserId", "customerPreferences", "decisionPlanId", "id", "leadId", "missingInformation", "plannedAgencyZoomActions", "reason", "status", "summary", "updatedAt", "urgency", "workflowId" FROM "LicensedAgentHandoff";
DROP TABLE "LicensedAgentHandoff";
ALTER TABLE "new_LicensedAgentHandoff" RENAME TO "LicensedAgentHandoff";
UPDATE "LicensedAgentHandoff"
SET "status" = 'PREPARED'
WHERE "status" = 'WAITING';
CREATE UNIQUE INDEX "LicensedAgentHandoff_callbackId_key" ON "LicensedAgentHandoff"("callbackId");
CREATE INDEX "LicensedAgentHandoff_agencyId_status_urgency_createdAt_idx" ON "LicensedAgentHandoff"("agencyId", "status", "urgency", "createdAt");
CREATE INDEX "LicensedAgentHandoff_leadId_createdAt_idx" ON "LicensedAgentHandoff"("leadId", "createdAt");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "AgencyPermissionGrant_agencyId_permission_revokedAt_idx" ON "AgencyPermissionGrant"("agencyId", "permission", "revokedAt");

-- CreateIndex
CREATE UNIQUE INDEX "AgencyPermissionGrant_membershipId_permission_key" ON "AgencyPermissionGrant"("membershipId", "permission");

-- CreateIndex
CREATE UNIQUE INDEX "District_key_key" ON "District"("key");

-- CreateIndex
CREATE INDEX "PolicyLifecycleEvent_policyId_occurredAt_idx" ON "PolicyLifecycleEvent"("policyId", "occurredAt");

-- CreateIndex
CREATE INDEX "PolicyLifecycleEvent_agencyId_occurredAt_idx" ON "PolicyLifecycleEvent"("agencyId", "occurredAt");

-- CreateIndex
CREATE INDEX "PolicyImpactPreview_agencyId_generatedAt_idx" ON "PolicyImpactPreview"("agencyId", "generatedAt");

-- CreateIndex
CREATE INDEX "PolicyImpactPreview_policyId_generatedAt_idx" ON "PolicyImpactPreview"("policyId", "generatedAt");

-- CreateIndex
CREATE INDEX "ObjectionPolicyRule_objectionKey_idx" ON "ObjectionPolicyRule"("objectionKey");

-- CreateIndex
CREATE UNIQUE INDEX "ObjectionPolicyRule_policyId_objectionKey_key" ON "ObjectionPolicyRule"("policyId", "objectionKey");

-- CreateIndex
CREATE INDEX "QueueOperatorEvent_queueItemId_occurredAt_idx" ON "QueueOperatorEvent"("queueItemId", "occurredAt");

-- CreateIndex
CREATE INDEX "QueueOperatorEvent_agencyId_occurredAt_idx" ON "QueueOperatorEvent"("agencyId", "occurredAt");

-- CreateIndex
CREATE INDEX "HandoffDispositionEvent_handoffId_occurredAt_idx" ON "HandoffDispositionEvent"("handoffId", "occurredAt");

-- CreateIndex
CREATE INDEX "HandoffDispositionEvent_agencyId_occurredAt_idx" ON "HandoffDispositionEvent"("agencyId", "occurredAt");

-- CreateIndex
CREATE INDEX "CallbackRecord_agencyId_status_customerRequestedAt_idx" ON "CallbackRecord"("agencyId", "status", "customerRequestedAt");

-- CreateIndex
CREATE INDEX "CallbackRecord_leadId_createdAt_idx" ON "CallbackRecord"("leadId", "createdAt");

-- CreateIndex
CREATE INDEX "CallbackRecord_assignedToUserId_status_customerRequestedAt_idx" ON "CallbackRecord"("assignedToUserId", "status", "customerRequestedAt");

-- CreateIndex
CREATE INDEX "CallbackStatusEvent_callbackId_occurredAt_idx" ON "CallbackStatusEvent"("callbackId", "occurredAt");

-- CreateIndex
CREATE INDEX "CallbackStatusEvent_agencyId_occurredAt_idx" ON "CallbackStatusEvent"("agencyId", "occurredAt");

-- CreateIndex
CREATE INDEX "CallbackAttempt_agencyId_attemptedAt_idx" ON "CallbackAttempt"("agencyId", "attemptedAt");

-- CreateIndex
CREATE UNIQUE INDEX "CallbackAttempt_callbackId_attemptNumber_key" ON "CallbackAttempt"("callbackId", "attemptNumber");

-- CreateIndex
CREATE INDEX "StructuredCrmNote_agencyId_category_createdAt_idx" ON "StructuredCrmNote"("agencyId", "category", "createdAt");

-- CreateIndex
CREATE INDEX "StructuredCrmNote_leadId_createdAt_idx" ON "StructuredCrmNote"("leadId", "createdAt");

-- CreateIndex
CREATE INDEX "TransferTimeoutConfiguration_scope_enabled_effectiveDate_idx" ON "TransferTimeoutConfiguration"("scope", "enabled", "effectiveDate");

-- CreateIndex
CREATE INDEX "TransferTimeoutConfiguration_agencyId_enabled_idx" ON "TransferTimeoutConfiguration"("agencyId", "enabled");

-- CreateIndex
CREATE INDEX "TransferTimeoutConfiguration_districtId_enabled_idx" ON "TransferTimeoutConfiguration"("districtId", "enabled");

-- CreateIndex
CREATE INDEX "ProviderEvent_agencyId_providerKind_occurredAt_idx" ON "ProviderEvent"("agencyId", "providerKind", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "ProviderEvent_agencyId_providerKind_externalEventId_key" ON "ProviderEvent"("agencyId", "providerKind", "externalEventId");

-- CreateIndex
CREATE UNIQUE INDEX "ProviderEvent_agencyId_providerKind_idempotencyKey_key" ON "ProviderEvent"("agencyId", "providerKind", "idempotencyKey");

-- CreateIndex
CREATE INDEX "SimulationRun_agencyId_createdAt_idx" ON "SimulationRun"("agencyId", "createdAt");

-- CreateIndex
CREATE INDEX "SimulatedProviderSession_agencyId_createdAt_idx" ON "SimulatedProviderSession"("agencyId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SimulatedProviderSession_simulationRunId_scenarioKey_key" ON "SimulatedProviderSession"("simulationRunId", "scenarioKey");

-- CreateIndex
CREATE INDEX "RetentionPolicy_agencyId_recordType_enabled_idx" ON "RetentionPolicy"("agencyId", "recordType", "enabled");

-- CreateIndex
CREATE UNIQUE INDEX "RetentionPolicy_agencyId_stableKey_version_key" ON "RetentionPolicy"("agencyId", "stableKey", "version");

-- CreateIndex
CREATE INDEX "RetentionMetadata_agencyId_scheduledDeletionDate_deletionStatus_idx" ON "RetentionMetadata"("agencyId", "scheduledDeletionDate", "deletionStatus");

-- CreateIndex
CREATE INDEX "RetentionMetadata_agencyId_classification_idx" ON "RetentionMetadata"("agencyId", "classification");

-- CreateIndex
CREATE UNIQUE INDEX "RetentionMetadata_agencyId_entityType_entityId_key" ON "RetentionMetadata"("agencyId", "entityType", "entityId");

-- CreateIndex
CREATE INDEX "RetentionEligibilityPreview_agencyId_generatedAt_idx" ON "RetentionEligibilityPreview"("agencyId", "generatedAt");
