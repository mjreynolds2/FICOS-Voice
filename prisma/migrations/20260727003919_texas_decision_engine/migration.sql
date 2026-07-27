-- CreateTable
CREATE TABLE "AgencyZoomLeadProfile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "leadId" TEXT NOT NULL,
    "agencyZoomLeadId" TEXT,
    "source" TEXT,
    "vendorName" TEXT,
    "pipeline" TEXT,
    "stage" TEXT,
    "externalStatus" TEXT,
    "externalAssignee" TEXT,
    "tags" JSONB,
    "customFields" JSONB,
    "importedFieldMappings" JSONB,
    "importedFilename" TEXT,
    "importedAt" DATETIME,
    "rawExternalProductType" TEXT,
    "originalImportMetadata" JSONB,
    "lastSynchronizedAt" DATETIME,
    "externalRecordVersion" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "AgencyZoomLeadProfile_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PromptAsset" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "stableKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "category" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "productType" TEXT,
    "texasOnly" BOOLEAN NOT NULL DEFAULT true,
    "activatedAt" DATETIME,
    "supersededById" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PromptAsset_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PromptAsset_supersededById_fkey" FOREIGN KEY ("supersededById") REFERENCES "PromptAsset" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "DecisionPlan" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "planVersion" INTEGER NOT NULL,
    "engineVersion" TEXT NOT NULL,
    "texasRulesVersion" TEXT NOT NULL,
    "promptSetVersion" TEXT NOT NULL,
    "leadVersion" INTEGER NOT NULL,
    "classifiedLeadType" TEXT NOT NULL,
    "classificationConfidence" TEXT NOT NULL,
    "readinessStatus" TEXT NOT NULL,
    "readinessScore" INTEGER NOT NULL,
    "effectiveConsentState" TEXT NOT NULL,
    "productRecommendation" TEXT NOT NULL,
    "bundleOpportunity" BOOLEAN NOT NULL,
    "classificationResult" JSONB NOT NULL,
    "readinessResult" JSONB NOT NULL,
    "consentEvaluation" JSONB NOT NULL,
    "missingInformation" JSONB NOT NULL,
    "questionPlan" JSONB NOT NULL,
    "productRecommendations" JSONB NOT NULL,
    "recommendedCallFlow" JSONB NOT NULL,
    "recommendedNextAction" JSONB NOT NULL,
    "promptReferences" JSONB NOT NULL,
    "previousPlanId" TEXT,
    "generatedByUserId" TEXT NOT NULL,
    "generatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DecisionPlan_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DecisionPlan_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DecisionPlan_generatedByUserId_fkey" FOREIGN KEY ("generatedByUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "DecisionPlan_previousPlanId_fkey" FOREIGN KEY ("previousPlanId") REFERENCES "DecisionPlan" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PlannedAgencyZoomCommand" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "decisionPlanId" TEXT NOT NULL,
    "commandType" TEXT NOT NULL,
    "lifecycleState" TEXT NOT NULL DEFAULT 'RECOMMENDED',
    "reason" TEXT NOT NULL,
    "requiredInputs" JSONB NOT NULL,
    "currentKnownValues" JSONB NOT NULL,
    "missingRequiredValues" JSONB NOT NULL,
    "readyToExecute" BOOLEAN NOT NULL,
    "idempotencyBasis" TEXT NOT NULL,
    "originatingEngineVersion" TEXT NOT NULL,
    "executionTiming" TEXT NOT NULL,
    "requiresHumanApproval" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PlannedAgencyZoomCommand_decisionPlanId_fkey" FOREIGN KEY ("decisionPlanId") REFERENCES "DecisionPlan" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_AutoIntake" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "leadId" TEXT NOT NULL,
    "completionState" TEXT NOT NULL DEFAULT 'NOT_STARTED',
    "currentlyInsured" BOOLEAN,
    "currentlyInsuredState" TEXT NOT NULL DEFAULT 'NOT_ASKED',
    "currentlyInsuredUnknown" BOOLEAN NOT NULL DEFAULT false,
    "currentCarrier" TEXT,
    "currentCarrierState" TEXT NOT NULL DEFAULT 'NOT_ASKED',
    "currentCarrierUnknown" BOOLEAN NOT NULL DEFAULT false,
    "policyExpirationDate" DATETIME,
    "policyExpirationState" TEXT NOT NULL DEFAULT 'NOT_ASKED',
    "policyExpirationUnknown" BOOLEAN NOT NULL DEFAULT false,
    "desiredEffectiveDate" DATETIME,
    "desiredEffectiveState" TEXT NOT NULL DEFAULT 'NOT_ASKED',
    "desiredEffectiveUnknown" BOOLEAN NOT NULL DEFAULT false,
    "garagingAddressLine1" TEXT,
    "garagingAddressState" TEXT NOT NULL DEFAULT 'NOT_ASKED',
    "garagingCity" TEXT,
    "garagingCityState" TEXT NOT NULL DEFAULT 'NOT_ASKED',
    "garagingPostalCode" TEXT,
    "garagingPostalCodeState" TEXT NOT NULL DEFAULT 'NOT_ASKED',
    "coverageNotes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "AutoIntake_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_AutoIntake" ("completionState", "coverageNotes", "createdAt", "currentCarrier", "currentCarrierState", "currentCarrierUnknown", "currentlyInsured", "currentlyInsuredState", "currentlyInsuredUnknown", "desiredEffectiveDate", "desiredEffectiveState", "desiredEffectiveUnknown", "id", "leadId", "policyExpirationDate", "policyExpirationState", "policyExpirationUnknown", "updatedAt") SELECT "completionState", "coverageNotes", "createdAt", "currentCarrier", "currentCarrierState", "currentCarrierUnknown", "currentlyInsured", "currentlyInsuredState", "currentlyInsuredUnknown", "desiredEffectiveDate", "desiredEffectiveState", "desiredEffectiveUnknown", "id", "leadId", "policyExpirationDate", "policyExpirationState", "policyExpirationUnknown", "updatedAt" FROM "AutoIntake";
DROP TABLE "AutoIntake";
ALTER TABLE "new_AutoIntake" RENAME TO "AutoIntake";
CREATE UNIQUE INDEX "AutoIntake_leadId_key" ON "AutoIntake"("leadId");
CREATE TABLE "new_HomeIntake" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "leadId" TEXT NOT NULL,
    "completionState" TEXT NOT NULL DEFAULT 'NOT_STARTED',
    "propertyAddressLine1" TEXT,
    "propertyAddressState" TEXT NOT NULL DEFAULT 'NOT_ASKED',
    "propertyCity" TEXT,
    "propertyCityState" TEXT NOT NULL DEFAULT 'NOT_ASKED',
    "propertyState" TEXT,
    "propertyPostalCode" TEXT,
    "propertyPostalCodeState" TEXT NOT NULL DEFAULT 'NOT_ASKED',
    "texasCounty" TEXT,
    "texasCountyState" TEXT NOT NULL DEFAULT 'NOT_ASKED',
    "dwellingUse" TEXT,
    "dwellingUseState" TEXT NOT NULL DEFAULT 'NOT_ASKED',
    "dwellingUseUnknown" BOOLEAN NOT NULL DEFAULT false,
    "yearBuilt" INTEGER,
    "yearBuiltState" TEXT NOT NULL DEFAULT 'NOT_ASKED',
    "yearBuiltUnknown" BOOLEAN NOT NULL DEFAULT false,
    "squareFeet" INTEGER,
    "squareFeetState" TEXT NOT NULL DEFAULT 'NOT_ASKED',
    "squareFeetUnknown" BOOLEAN NOT NULL DEFAULT false,
    "roofYear" INTEGER,
    "roofYearState" TEXT NOT NULL DEFAULT 'NOT_ASKED',
    "roofYearUnknown" BOOLEAN NOT NULL DEFAULT false,
    "currentlyInsured" BOOLEAN,
    "currentlyInsuredState" TEXT NOT NULL DEFAULT 'NOT_ASKED',
    "currentlyInsuredUnknown" BOOLEAN NOT NULL DEFAULT false,
    "currentCarrier" TEXT,
    "currentCarrierState" TEXT NOT NULL DEFAULT 'NOT_ASKED',
    "currentCarrierUnknown" BOOLEAN NOT NULL DEFAULT false,
    "ownership" TEXT,
    "ownershipState" TEXT NOT NULL DEFAULT 'NOT_ASKED',
    "constructionType" TEXT,
    "constructionTypeState" TEXT NOT NULL DEFAULT 'NOT_ASKED',
    "desiredEffectiveDate" DATETIME,
    "desiredEffectiveState" TEXT NOT NULL DEFAULT 'NOT_ASKED',
    "coverageNotes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "HomeIntake_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_HomeIntake" ("completionState", "coverageNotes", "createdAt", "currentCarrier", "currentCarrierState", "currentCarrierUnknown", "currentlyInsured", "currentlyInsuredState", "currentlyInsuredUnknown", "dwellingUse", "dwellingUseState", "dwellingUseUnknown", "id", "leadId", "propertyAddressLine1", "propertyAddressState", "propertyCity", "propertyCityState", "propertyPostalCode", "propertyPostalCodeState", "propertyState", "roofYear", "roofYearState", "roofYearUnknown", "squareFeet", "squareFeetState", "squareFeetUnknown", "texasCounty", "texasCountyState", "updatedAt", "yearBuilt", "yearBuiltState", "yearBuiltUnknown") SELECT "completionState", "coverageNotes", "createdAt", "currentCarrier", "currentCarrierState", "currentCarrierUnknown", "currentlyInsured", "currentlyInsuredState", "currentlyInsuredUnknown", "dwellingUse", "dwellingUseState", "dwellingUseUnknown", "id", "leadId", "propertyAddressLine1", "propertyAddressState", "propertyCity", "propertyCityState", "propertyPostalCode", "propertyPostalCodeState", "propertyState", "roofYear", "roofYearState", "roofYearUnknown", "squareFeet", "squareFeetState", "squareFeetUnknown", "texasCounty", "texasCountyState", "updatedAt", "yearBuilt", "yearBuiltState", "yearBuiltUnknown" FROM "HomeIntake";
DROP TABLE "HomeIntake";
ALTER TABLE "new_HomeIntake" RENAME TO "HomeIntake";
CREATE UNIQUE INDEX "HomeIntake_leadId_key" ON "HomeIntake"("leadId");
CREATE TABLE "new_Lead" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "assignedToId" TEXT,
    "externalCrmId" TEXT,
    "explicitProductType" TEXT NOT NULL DEFAULT 'UNKNOWN',
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "source" TEXT,
    "texasCounty" TEXT,
    "notes" TEXT,
    "lastContactedAt" DATETIME,
    "nextCallbackAt" DATETIME,
    "quoteReadyAt" DATETIME,
    "archivedAt" DATETIME,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Lead_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Lead_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Lead" ("agencyId", "archivedAt", "assignedToId", "createdAt", "externalCrmId", "firstName", "id", "lastContactedAt", "lastName", "nextCallbackAt", "notes", "quoteReadyAt", "source", "status", "texasCounty", "updatedAt", "version") SELECT "agencyId", "archivedAt", "assignedToId", "createdAt", "externalCrmId", "firstName", "id", "lastContactedAt", "lastName", "nextCallbackAt", "notes", "quoteReadyAt", "source", "status", "texasCounty", "updatedAt", "version" FROM "Lead";
DROP TABLE "Lead";
ALTER TABLE "new_Lead" RENAME TO "Lead";
CREATE INDEX "Lead_agencyId_status_idx" ON "Lead"("agencyId", "status");
CREATE INDEX "Lead_agencyId_archivedAt_idx" ON "Lead"("agencyId", "archivedAt");
CREATE INDEX "Lead_agencyId_nextCallbackAt_idx" ON "Lead"("agencyId", "nextCallbackAt");
CREATE INDEX "Lead_assignedToId_idx" ON "Lead"("assignedToId");
CREATE INDEX "Lead_createdAt_idx" ON "Lead"("createdAt");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE UNIQUE INDEX "AgencyZoomLeadProfile_leadId_key" ON "AgencyZoomLeadProfile"("leadId");

-- CreateIndex
CREATE INDEX "AgencyZoomLeadProfile_agencyZoomLeadId_idx" ON "AgencyZoomLeadProfile"("agencyZoomLeadId");

-- CreateIndex
CREATE INDEX "AgencyZoomLeadProfile_lastSynchronizedAt_idx" ON "AgencyZoomLeadProfile"("lastSynchronizedAt");

-- CreateIndex
CREATE INDEX "PromptAsset_agencyId_status_category_idx" ON "PromptAsset"("agencyId", "status", "category");

-- CreateIndex
CREATE UNIQUE INDEX "PromptAsset_agencyId_stableKey_version_key" ON "PromptAsset"("agencyId", "stableKey", "version");

-- CreateIndex
CREATE INDEX "DecisionPlan_agencyId_generatedAt_idx" ON "DecisionPlan"("agencyId", "generatedAt");

-- CreateIndex
CREATE INDEX "DecisionPlan_leadId_generatedAt_idx" ON "DecisionPlan"("leadId", "generatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "DecisionPlan_leadId_planVersion_key" ON "DecisionPlan"("leadId", "planVersion");

-- CreateIndex
CREATE INDEX "PlannedAgencyZoomCommand_decisionPlanId_lifecycleState_idx" ON "PlannedAgencyZoomCommand"("decisionPlanId", "lifecycleState");

-- CreateIndex
CREATE UNIQUE INDEX "PlannedAgencyZoomCommand_decisionPlanId_commandType_idempotencyBasis_key" ON "PlannedAgencyZoomCommand"("decisionPlanId", "commandType", "idempotencyBasis");
