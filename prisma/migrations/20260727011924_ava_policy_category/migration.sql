/*
  Warnings:

  - Added the required column `category` to the `AvaPolicy` table without a default value. This is not possible if the table is not empty.

*/
-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_AvaPolicy" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agencyId" TEXT NOT NULL,
    "stableKey" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "category" TEXT NOT NULL,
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
INSERT INTO "new_AvaPolicy" ("agencyId", "configuration", "createdAt", "description", "effectiveDate", "enabled", "id", "stableKey", "status", "supersededById", "version") SELECT "agencyId", "configuration", "createdAt", "description", "effectiveDate", "enabled", "id", "stableKey", "status", "supersededById", "version" FROM "AvaPolicy";
DROP TABLE "AvaPolicy";
ALTER TABLE "new_AvaPolicy" RENAME TO "AvaPolicy";
CREATE INDEX "AvaPolicy_agencyId_category_status_enabled_idx" ON "AvaPolicy"("agencyId", "category", "status", "enabled");
CREATE UNIQUE INDEX "AvaPolicy_agencyId_stableKey_version_key" ON "AvaPolicy"("agencyId", "stableKey", "version");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
