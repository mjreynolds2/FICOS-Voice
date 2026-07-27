-- CreateTable
CREATE TABLE "AvaPolicy" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "stableKey" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "effectiveDate" DATETIME,
    "description" TEXT NOT NULL,
    "configuration" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "supersededById" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AvaPolicy_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AvaPolicy_supersededById_fkey" FOREIGN KEY ("supersededById") REFERENCES "AvaPolicy" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ConversationTransitionRule" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "stableKey" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "fromState" TEXT NOT NULL,
    "toState" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "effectiveDate" DATETIME,
    "description" TEXT NOT NULL,
    "configuration" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "supersededById" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ConversationTransitionRule_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ConversationTransitionRule_supersededById_fkey" FOREIGN KEY ("supersededById") REFERENCES "ConversationTransitionRule" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ConversationWorkflow" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "decisionPlanId" TEXT,
    "currentState" TEXT NOT NULL DEFAULT 'NEW',
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdByUserId" TEXT NOT NULL,
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" DATETIME,
    "closedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ConversationWorkflow_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ConversationWorkflow_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ConversationWorkflow_decisionPlanId_fkey" FOREIGN KEY ("decisionPlanId") REFERENCES "DecisionPlan" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ConversationWorkflow_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ConversationStateTransition" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "workflowId" TEXT NOT NULL,
    "fromState" TEXT NOT NULL,
    "toState" TEXT NOT NULL,
    "ruleKey" TEXT NOT NULL,
    "ruleVersion" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "metadata" JSONB,
    "occurredAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ConversationStateTransition_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ConversationStateTransition_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ConversationStateTransition_workflowId_fkey" FOREIGN KEY ("workflowId") REFERENCES "ConversationWorkflow" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ConversationStateTransition_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ApprovalRequest" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "decisionPlanId" TEXT,
    "plannedAgencyZoomCommandId" TEXT,
    "workflowId" TEXT,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reason" TEXT NOT NULL,
    "requestedByUserId" TEXT NOT NULL,
    "resubmittedFromId" TEXT,
    "decidedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ApprovalRequest_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ApprovalRequest_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ApprovalRequest_decisionPlanId_fkey" FOREIGN KEY ("decisionPlanId") REFERENCES "DecisionPlan" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ApprovalRequest_plannedAgencyZoomCommandId_fkey" FOREIGN KEY ("plannedAgencyZoomCommandId") REFERENCES "PlannedAgencyZoomCommand" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ApprovalRequest_workflowId_fkey" FOREIGN KEY ("workflowId") REFERENCES "ConversationWorkflow" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ApprovalRequest_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ApprovalRequest_resubmittedFromId_fkey" FOREIGN KEY ("resubmittedFromId") REFERENCES "ApprovalRequest" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ApprovalDecision" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "approvalRequestId" TEXT NOT NULL,
    "decisionType" TEXT NOT NULL,
    "previousStatus" TEXT NOT NULL,
    "resultingStatus" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "decidedByUserId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ApprovalDecision_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ApprovalDecision_approvalRequestId_fkey" FOREIGN KEY ("approvalRequestId") REFERENCES "ApprovalRequest" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ApprovalDecision_decidedByUserId_fkey" FOREIGN KEY ("decidedByUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AgencyZoomExecutionQueueItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "plannedCommandId" TEXT NOT NULL,
    "approvalRequestId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "payload" JSONB NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" DATETIME,
    "lastError" TEXT,
    "approvedAt" DATETIME,
    "executionStartedAt" DATETIME,
    "completedAt" DATETIME,
    "cancelledAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "AgencyZoomExecutionQueueItem_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AgencyZoomExecutionQueueItem_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AgencyZoomExecutionQueueItem_plannedCommandId_fkey" FOREIGN KEY ("plannedCommandId") REFERENCES "PlannedAgencyZoomCommand" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AgencyZoomExecutionQueueItem_approvalRequestId_fkey" FOREIGN KEY ("approvalRequestId") REFERENCES "ApprovalRequest" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "LicensedAgentHandoff" (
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
    "status" TEXT NOT NULL DEFAULT 'WAITING',
    "assignedToUserId" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "LicensedAgentHandoff_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "LicensedAgentHandoff_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "LicensedAgentHandoff_decisionPlanId_fkey" FOREIGN KEY ("decisionPlanId") REFERENCES "DecisionPlan" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "LicensedAgentHandoff_workflowId_fkey" FOREIGN KEY ("workflowId") REFERENCES "ConversationWorkflow" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "LicensedAgentHandoff_assignedToUserId_fkey" FOREIGN KEY ("assignedToUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "LicensedAgentHandoff_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ConversationMemoryEntry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "workflowId" TEXT,
    "category" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "details" JSONB NOT NULL,
    "source" TEXT NOT NULL,
    "capturedByUserId" TEXT NOT NULL,
    "occurredAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ConversationMemoryEntry_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ConversationMemoryEntry_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ConversationMemoryEntry_workflowId_fkey" FOREIGN KEY ("workflowId") REFERENCES "ConversationWorkflow" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ConversationMemoryEntry_capturedByUserId_fkey" FOREIGN KEY ("capturedByUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "AvaPolicy_agencyId_status_enabled_idx" ON "AvaPolicy"("agencyId", "status", "enabled");

-- CreateIndex
CREATE UNIQUE INDEX "AvaPolicy_agencyId_stableKey_version_key" ON "AvaPolicy"("agencyId", "stableKey", "version");

-- CreateIndex
CREATE INDEX "ConversationTransitionRule_agencyId_fromState_enabled_status_idx" ON "ConversationTransitionRule"("agencyId", "fromState", "enabled", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ConversationTransitionRule_agencyId_stableKey_version_key" ON "ConversationTransitionRule"("agencyId", "stableKey", "version");

-- CreateIndex
CREATE INDEX "ConversationWorkflow_agencyId_status_currentState_idx" ON "ConversationWorkflow"("agencyId", "status", "currentState");

-- CreateIndex
CREATE INDEX "ConversationWorkflow_leadId_createdAt_idx" ON "ConversationWorkflow"("leadId", "createdAt");

-- CreateIndex
CREATE INDEX "ConversationStateTransition_workflowId_occurredAt_idx" ON "ConversationStateTransition"("workflowId", "occurredAt");

-- CreateIndex
CREATE INDEX "ConversationStateTransition_agencyId_occurredAt_idx" ON "ConversationStateTransition"("agencyId", "occurredAt");

-- CreateIndex
CREATE INDEX "ApprovalRequest_agencyId_status_createdAt_idx" ON "ApprovalRequest"("agencyId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "ApprovalRequest_leadId_createdAt_idx" ON "ApprovalRequest"("leadId", "createdAt");

-- CreateIndex
CREATE INDEX "ApprovalRequest_plannedAgencyZoomCommandId_idx" ON "ApprovalRequest"("plannedAgencyZoomCommandId");

-- CreateIndex
CREATE INDEX "ApprovalDecision_approvalRequestId_createdAt_idx" ON "ApprovalDecision"("approvalRequestId", "createdAt");

-- CreateIndex
CREATE INDEX "ApprovalDecision_agencyId_createdAt_idx" ON "ApprovalDecision"("agencyId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AgencyZoomExecutionQueueItem_approvalRequestId_key" ON "AgencyZoomExecutionQueueItem"("approvalRequestId");

-- CreateIndex
CREATE INDEX "AgencyZoomExecutionQueueItem_agencyId_status_createdAt_idx" ON "AgencyZoomExecutionQueueItem"("agencyId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "AgencyZoomExecutionQueueItem_leadId_createdAt_idx" ON "AgencyZoomExecutionQueueItem"("leadId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AgencyZoomExecutionQueueItem_agencyId_idempotencyKey_key" ON "AgencyZoomExecutionQueueItem"("agencyId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "LicensedAgentHandoff_agencyId_status_urgency_createdAt_idx" ON "LicensedAgentHandoff"("agencyId", "status", "urgency", "createdAt");

-- CreateIndex
CREATE INDEX "LicensedAgentHandoff_leadId_createdAt_idx" ON "LicensedAgentHandoff"("leadId", "createdAt");

-- CreateIndex
CREATE INDEX "ConversationMemoryEntry_agencyId_category_occurredAt_idx" ON "ConversationMemoryEntry"("agencyId", "category", "occurredAt");

-- CreateIndex
CREATE INDEX "ConversationMemoryEntry_leadId_occurredAt_idx" ON "ConversationMemoryEntry"("leadId", "occurredAt");
