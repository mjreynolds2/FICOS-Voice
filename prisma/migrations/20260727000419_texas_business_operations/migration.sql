-- Preserve Milestone 1 consent history while adopting Milestone 2 terminology.
UPDATE "ConsentRecord" SET "status" = 'GRANTED' WHERE "status" = 'AFFIRMED';
UPDATE "ConsentRecord" SET "status" = 'REVOKED' WHERE "status" = 'WITHDRAWN';

-- CreateTable
CREATE TABLE "TimelineEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "actorUserId" TEXT,
    "actorType" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "metadata" JSONB,
    "occurredAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TimelineEvent_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "TimelineEvent_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "TimelineEvent_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Task" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "assigneeId" TEXT,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "title" TEXT NOT NULL,
    "dueAt" DATETIME NOT NULL,
    "completedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Task_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Task_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Task_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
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
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_Agency" ("createdAt", "id", "name", "phone", "slug", "timezone", "updatedAt") SELECT "createdAt", "id", "name", "phone", "slug", "timezone", "updatedAt" FROM "Agency";
DROP TABLE "Agency";
ALTER TABLE "new_Agency" RENAME TO "Agency";
CREATE UNIQUE INDEX "Agency_slug_key" ON "Agency"("slug");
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
    "coverageNotes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "AutoIntake_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_AutoIntake" ("completionState", "coverageNotes", "createdAt", "currentCarrier", "currentCarrierUnknown", "currentlyInsured", "currentlyInsuredUnknown", "desiredEffectiveDate", "desiredEffectiveUnknown", "id", "leadId", "policyExpirationDate", "policyExpirationUnknown", "updatedAt") SELECT "completionState", "coverageNotes", "createdAt", "currentCarrier", "currentCarrierUnknown", "currentlyInsured", "currentlyInsuredUnknown", "desiredEffectiveDate", "desiredEffectiveUnknown", "id", "leadId", "policyExpirationDate", "policyExpirationUnknown", "updatedAt" FROM "AutoIntake";
DROP TABLE "AutoIntake";
ALTER TABLE "new_AutoIntake" RENAME TO "AutoIntake";
CREATE UNIQUE INDEX "AutoIntake_leadId_key" ON "AutoIntake"("leadId");
CREATE TABLE "new_Driver" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "autoIntakeId" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "dateOfBirth" DATETIME,
    "dateOfBirthState" TEXT NOT NULL DEFAULT 'NOT_ASKED',
    "dateOfBirthUnknown" BOOLEAN NOT NULL DEFAULT false,
    "licenseState" TEXT,
    "licenseStateState" TEXT NOT NULL DEFAULT 'NOT_ASKED',
    "licenseStateUnknown" BOOLEAN NOT NULL DEFAULT false,
    "licenseNumber" TEXT,
    "licenseNumberState" TEXT NOT NULL DEFAULT 'NOT_ASKED',
    "licenseNumberUnknown" BOOLEAN NOT NULL DEFAULT false,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Driver_autoIntakeId_fkey" FOREIGN KEY ("autoIntakeId") REFERENCES "AutoIntake" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Driver" ("autoIntakeId", "createdAt", "dateOfBirth", "dateOfBirthUnknown", "firstName", "id", "isPrimary", "lastName", "licenseNumber", "licenseNumberUnknown", "licenseState", "licenseStateUnknown", "updatedAt") SELECT "autoIntakeId", "createdAt", "dateOfBirth", "dateOfBirthUnknown", "firstName", "id", "isPrimary", "lastName", "licenseNumber", "licenseNumberUnknown", "licenseState", "licenseStateUnknown", "updatedAt" FROM "Driver";
DROP TABLE "Driver";
ALTER TABLE "new_Driver" RENAME TO "Driver";
CREATE INDEX "Driver_autoIntakeId_idx" ON "Driver"("autoIntakeId");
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
    "coverageNotes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "HomeIntake_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_HomeIntake" ("completionState", "coverageNotes", "createdAt", "currentCarrier", "currentCarrierUnknown", "currentlyInsured", "currentlyInsuredUnknown", "dwellingUse", "dwellingUseUnknown", "id", "leadId", "propertyAddressLine1", "propertyCity", "propertyPostalCode", "propertyState", "roofYear", "roofYearUnknown", "squareFeet", "squareFeetUnknown", "updatedAt", "yearBuilt", "yearBuiltUnknown") SELECT "completionState", "coverageNotes", "createdAt", "currentCarrier", "currentCarrierUnknown", "currentlyInsured", "currentlyInsuredUnknown", "dwellingUse", "dwellingUseUnknown", "id", "leadId", "propertyAddressLine1", "propertyCity", "propertyPostalCode", "propertyState", "roofYear", "roofYearUnknown", "squareFeet", "squareFeetUnknown", "updatedAt", "yearBuilt", "yearBuiltUnknown" FROM "HomeIntake";
DROP TABLE "HomeIntake";
ALTER TABLE "new_HomeIntake" RENAME TO "HomeIntake";
CREATE UNIQUE INDEX "HomeIntake_leadId_key" ON "HomeIntake"("leadId");
CREATE TABLE "new_Lead" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "assignedToId" TEXT,
    "externalCrmId" TEXT,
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
INSERT INTO "new_Lead" ("agencyId", "assignedToId", "createdAt", "externalCrmId", "firstName", "id", "lastContactedAt", "lastName", "notes", "source", "status", "updatedAt") SELECT "agencyId", "assignedToId", "createdAt", "externalCrmId", "firstName", "id", "lastContactedAt", "lastName", "notes", "source", "status", "updatedAt" FROM "Lead";
DROP TABLE "Lead";
ALTER TABLE "new_Lead" RENAME TO "Lead";
CREATE INDEX "Lead_agencyId_status_idx" ON "Lead"("agencyId", "status");
CREATE INDEX "Lead_agencyId_archivedAt_idx" ON "Lead"("agencyId", "archivedAt");
CREATE INDEX "Lead_agencyId_nextCallbackAt_idx" ON "Lead"("agencyId", "nextCallbackAt");
CREATE INDEX "Lead_assignedToId_idx" ON "Lead"("assignedToId");
CREATE INDEX "Lead_createdAt_idx" ON "Lead"("createdAt");
CREATE TABLE "new_LeadContact" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "leadId" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "normalizedValue" TEXT NOT NULL DEFAULT '',
    "label" TEXT,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "verifiedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "LeadContact_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_LeadContact" ("createdAt", "id", "isPrimary", "label", "leadId", "method", "updatedAt", "value", "verifiedAt") SELECT "createdAt", "id", "isPrimary", "label", "leadId", "method", "updatedAt", "value", "verifiedAt" FROM "LeadContact";
DROP TABLE "LeadContact";
ALTER TABLE "new_LeadContact" RENAME TO "LeadContact";
CREATE INDEX "LeadContact_leadId_method_normalizedValue_idx" ON "LeadContact"("leadId", "method", "normalizedValue");
CREATE INDEX "LeadContact_method_normalizedValue_idx" ON "LeadContact"("method", "normalizedValue");
CREATE INDEX "LeadContact_leadId_isPrimary_idx" ON "LeadContact"("leadId", "isPrimary");
CREATE UNIQUE INDEX "LeadContact_leadId_method_value_key" ON "LeadContact"("leadId", "method", "value");
CREATE TABLE "new_Vehicle" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "autoIntakeId" TEXT NOT NULL,
    "year" INTEGER,
    "yearState" TEXT NOT NULL DEFAULT 'NOT_ASKED',
    "yearUnknown" BOOLEAN NOT NULL DEFAULT false,
    "make" TEXT,
    "makeState" TEXT NOT NULL DEFAULT 'NOT_ASKED',
    "makeUnknown" BOOLEAN NOT NULL DEFAULT false,
    "model" TEXT,
    "modelState" TEXT NOT NULL DEFAULT 'NOT_ASKED',
    "modelUnknown" BOOLEAN NOT NULL DEFAULT false,
    "vin" TEXT,
    "vinState" TEXT NOT NULL DEFAULT 'NOT_ASKED',
    "vinUnknown" BOOLEAN NOT NULL DEFAULT false,
    "ownership" TEXT,
    "primaryUse" TEXT,
    "annualMileage" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Vehicle_autoIntakeId_fkey" FOREIGN KEY ("autoIntakeId") REFERENCES "AutoIntake" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Vehicle" ("annualMileage", "autoIntakeId", "createdAt", "id", "make", "makeUnknown", "model", "modelUnknown", "ownership", "primaryUse", "updatedAt", "vin", "vinUnknown", "year", "yearUnknown") SELECT "annualMileage", "autoIntakeId", "createdAt", "id", "make", "makeUnknown", "model", "modelUnknown", "ownership", "primaryUse", "updatedAt", "vin", "vinUnknown", "year", "yearUnknown" FROM "Vehicle";
DROP TABLE "Vehicle";
ALTER TABLE "new_Vehicle" RENAME TO "Vehicle";
CREATE INDEX "Vehicle_autoIntakeId_idx" ON "Vehicle"("autoIntakeId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "TimelineEvent_agencyId_occurredAt_idx" ON "TimelineEvent"("agencyId", "occurredAt");

-- CreateIndex
CREATE INDEX "TimelineEvent_leadId_occurredAt_idx" ON "TimelineEvent"("leadId", "occurredAt");

-- CreateIndex
CREATE INDEX "Task_agencyId_status_dueAt_idx" ON "Task"("agencyId", "status", "dueAt");

-- CreateIndex
CREATE INDEX "Task_leadId_status_idx" ON "Task"("leadId", "status");

-- CreateIndex
CREATE INDEX "Task_assigneeId_status_dueAt_idx" ON "Task"("assigneeId", "status", "dueAt");

-- Convert Milestone 1 unknown flags and collected values into explicit answer states.
UPDATE "AutoIntake" SET
  "currentlyInsuredState" = CASE WHEN "currentlyInsured" IS NOT NULL THEN 'KNOWN' WHEN "currentlyInsuredUnknown" = 1 THEN 'UNKNOWN' ELSE 'NOT_ASKED' END,
  "currentCarrierState" = CASE WHEN "currentCarrier" IS NOT NULL THEN 'KNOWN' WHEN "currentCarrierUnknown" = 1 THEN 'UNKNOWN' ELSE 'NOT_ASKED' END,
  "policyExpirationState" = CASE WHEN "policyExpirationDate" IS NOT NULL THEN 'KNOWN' WHEN "policyExpirationUnknown" = 1 THEN 'UNKNOWN' ELSE 'NOT_ASKED' END,
  "desiredEffectiveState" = CASE WHEN "desiredEffectiveDate" IS NOT NULL THEN 'KNOWN' WHEN "desiredEffectiveUnknown" = 1 THEN 'UNKNOWN' ELSE 'NOT_ASKED' END;

UPDATE "Driver" SET
  "dateOfBirthState" = CASE WHEN "dateOfBirth" IS NOT NULL THEN 'KNOWN' WHEN "dateOfBirthUnknown" = 1 THEN 'UNKNOWN' ELSE 'NOT_ASKED' END,
  "licenseStateState" = CASE WHEN "licenseState" IS NOT NULL THEN 'KNOWN' WHEN "licenseStateUnknown" = 1 THEN 'UNKNOWN' ELSE 'NOT_ASKED' END,
  "licenseNumberState" = CASE WHEN "licenseNumber" IS NOT NULL THEN 'KNOWN' WHEN "licenseNumberUnknown" = 1 THEN 'UNKNOWN' ELSE 'NOT_ASKED' END;

UPDATE "Vehicle" SET
  "yearState" = CASE WHEN "year" IS NOT NULL THEN 'KNOWN' WHEN "yearUnknown" = 1 THEN 'UNKNOWN' ELSE 'NOT_ASKED' END,
  "makeState" = CASE WHEN "make" IS NOT NULL THEN 'KNOWN' WHEN "makeUnknown" = 1 THEN 'UNKNOWN' ELSE 'NOT_ASKED' END,
  "modelState" = CASE WHEN "model" IS NOT NULL THEN 'KNOWN' WHEN "modelUnknown" = 1 THEN 'UNKNOWN' ELSE 'NOT_ASKED' END,
  "vinState" = CASE WHEN "vin" IS NOT NULL THEN 'KNOWN' WHEN "vinUnknown" = 1 THEN 'UNKNOWN' ELSE 'NOT_ASKED' END;

UPDATE "HomeIntake" SET
  "propertyAddressState" = CASE WHEN "propertyAddressLine1" IS NOT NULL THEN 'KNOWN' ELSE 'NOT_ASKED' END,
  "propertyCityState" = CASE WHEN "propertyCity" IS NOT NULL THEN 'KNOWN' ELSE 'NOT_ASKED' END,
  "propertyPostalCodeState" = CASE WHEN "propertyPostalCode" IS NOT NULL THEN 'KNOWN' ELSE 'NOT_ASKED' END,
  "dwellingUseState" = CASE WHEN "dwellingUse" IS NOT NULL THEN 'KNOWN' WHEN "dwellingUseUnknown" = 1 THEN 'UNKNOWN' ELSE 'NOT_ASKED' END,
  "yearBuiltState" = CASE WHEN "yearBuilt" IS NOT NULL THEN 'KNOWN' WHEN "yearBuiltUnknown" = 1 THEN 'UNKNOWN' ELSE 'NOT_ASKED' END,
  "squareFeetState" = CASE WHEN "squareFeet" IS NOT NULL THEN 'KNOWN' WHEN "squareFeetUnknown" = 1 THEN 'UNKNOWN' ELSE 'NOT_ASKED' END,
  "roofYearState" = CASE WHEN "roofYear" IS NOT NULL THEN 'KNOWN' WHEN "roofYearUnknown" = 1 THEN 'UNKNOWN' ELSE 'NOT_ASKED' END,
  "currentlyInsuredState" = CASE WHEN "currentlyInsured" IS NOT NULL THEN 'KNOWN' WHEN "currentlyInsuredUnknown" = 1 THEN 'UNKNOWN' ELSE 'NOT_ASKED' END,
  "currentCarrierState" = CASE WHEN "currentCarrier" IS NOT NULL THEN 'KNOWN' WHEN "currentCarrierUnknown" = 1 THEN 'UNKNOWN' ELSE 'NOT_ASKED' END;

-- Backfill contact normalization for duplicate detection.
UPDATE "LeadContact"
SET "normalizedValue" = CASE
  WHEN "method" = 'EMAIL' THEN LOWER(TRIM("value"))
  ELSE REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE("value", '(', ''), ')', ''), '-', ''), ' ', ''), '.', ''), '+', '')
END;

-- Timeline and audit records are immutable at the database boundary.
CREATE TRIGGER "TimelineEvent_prevent_update"
BEFORE UPDATE ON "TimelineEvent"
BEGIN
  SELECT RAISE(ABORT, 'Timeline events are immutable');
END;

CREATE TRIGGER "TimelineEvent_prevent_delete"
BEFORE DELETE ON "TimelineEvent"
BEGIN
  SELECT RAISE(ABORT, 'Timeline events are immutable');
END;

CREATE TRIGGER "AuditEvent_prevent_update"
BEFORE UPDATE ON "AuditEvent"
BEGIN
  SELECT RAISE(ABORT, 'Audit events are immutable');
END;

CREATE TRIGGER "AuditEvent_prevent_delete"
BEFORE DELETE ON "AuditEvent"
BEGIN
  SELECT RAISE(ABORT, 'Audit events are immutable');
END;
