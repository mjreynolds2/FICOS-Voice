import "dotenv/config";
import { readFile } from "node:fs/promises";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import {
  OperatingPolicyStatus,
  PrismaClient,
} from "../src/generated/prisma/client";
import { runAndPersistSimulations } from "../src/lib/commands/simulation-service";
import { NotFoundError } from "../src/lib/commands/errors";

const databaseUrl = process.env.DATABASE_URL;
const userEmail = process.env.DEV_USER_EMAIL;
if (!databaseUrl || !userEmail) {
  throw new Error("DATABASE_URL and DEV_USER_EMAIL are required.");
}

const prisma = new PrismaClient({
  adapter: new PrismaBetterSqlite3({ url: databaseUrl }),
});

async function main() {
  const membership = await prisma.agencyMembership.findFirstOrThrow({
    where: {
      user: { email: userEmail },
      agency: { slug: "summit-shield" },
    },
  });
  const context = {
    agencyId: membership.agencyId,
    userId: membership.userId,
  };
  const [
    activePolicies,
    objectionRules,
    permissionGrants,
    callbacks,
    handoffs,
    structuredNotes,
    queueItems,
    simulationRuns,
    providerEvents,
    retentionPolicies,
    retentionMetadata,
  ] = await Promise.all([
    prisma.avaPolicy.findMany({
      where: {
        agencyId: context.agencyId,
        status: OperatingPolicyStatus.ACTIVE,
        enabled: true,
      },
    }),
    prisma.objectionPolicyRule.count({
      where: { policy: { agencyId: context.agencyId } },
    }),
    prisma.agencyPermissionGrant.count({
      where: { agencyId: context.agencyId, revokedAt: null },
    }),
    prisma.callbackRecord.count({ where: { agencyId: context.agencyId } }),
    prisma.licensedAgentHandoff.count({
      where: { agencyId: context.agencyId },
    }),
    prisma.structuredCrmNote.count({
      where: { agencyId: context.agencyId },
    }),
    prisma.agencyZoomExecutionQueueItem.findMany({
      where: { agencyId: context.agencyId },
    }),
    prisma.simulationRun.findMany({
      where: { agencyId: context.agencyId },
      orderBy: { createdAt: "desc" },
      include: { sessions: true },
    }),
    prisma.providerEvent.count({ where: { agencyId: context.agencyId } }),
    prisma.retentionPolicy.count({ where: { agencyId: context.agencyId } }),
    prisma.retentionMetadata.count({ where: { agencyId: context.agencyId } }),
  ]);

  const identity = activePolicies.find(
    (policy) => policy.stableKey === "ava.identity.core",
  );
  if (
    !identity ||
    JSON.stringify(identity.configuration).includes('"mayClaimHuman":true')
  ) {
    throw new Error("The approved truthful identity boundary is missing.");
  }
  if (
    activePolicies.length < 9 ||
    objectionRules !== 12 ||
    permissionGrants < 9
  ) {
    throw new Error("Policy or separation-of-duties seed data is incomplete.");
  }
  if (
    callbacks < 1 ||
    handoffs < 2 ||
    structuredNotes < 2 ||
    queueItems.length < 1
  ) {
    throw new Error(
      "Operational callback, handoff, note, or queue data is incomplete.",
    );
  }
  if (
    queueItems.some(
      (item) =>
        item.executionStartedAt || item.completedAt || item.attemptCount !== 0,
    )
  ) {
    throw new Error("A local AgencyZoom queue item appears executed.");
  }
  const latestRun = simulationRuns[0];
  if (
    !latestRun ||
    latestRun.sessions.length !== 15 ||
    latestRun.sessions.some(
      (session) =>
        session.status !== "PASSED" ||
        session.externalCallsMade ||
        session.externalCrmWrites ||
        session.aiModelContacted,
    )
  ) {
    throw new Error(
      "The 15 deterministic provider simulations are incomplete.",
    );
  }
  if (providerEvents < 2 || retentionPolicies < 8 || retentionMetadata < 1) {
    throw new Error("Provider event or retention foundations are incomplete.");
  }

  const otherAgencyLead = await prisma.lead.findFirstOrThrow({
    where: { agencyId: { not: context.agencyId } },
  });
  try {
    await runAndPersistSimulations(prisma, context, {
      label: "Cross-agency rejection check",
      leadId: otherAgencyLead.id,
    });
    throw new Error("Cross-agency simulation access was not denied.");
  } catch (error) {
    if (!(error instanceof NotFoundError)) throw error;
  }

  const packageJson = JSON.parse(await readFile("package.json", "utf8")) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  const installedPackages = {
    ...packageJson.dependencies,
    ...packageJson.devDependencies,
  };
  const forbiddenSdk = Object.keys(installedPackages).find((name) =>
    /(?:^|\/)(?:openai|twilio|agencyzoom)$/i.test(name),
  );
  if (forbiddenSdk) {
    throw new Error(
      `Forbidden production provider SDK installed: ${forbiddenSdk}`,
    );
  }
  const providerSources = await Promise.all([
    readFile("src/lib/providers/telephony/simulated.ts", "utf8"),
    readFile("src/lib/providers/realtime/simulated.ts", "utf8"),
    readFile("src/lib/providers/crm/simulated-agencyzoom.ts", "utf8"),
  ]);
  if (
    providerSources.some((source) =>
      /\bfetch\s*\(|axios|https?:\/\//.test(source),
    )
  ) {
    throw new Error("A simulated provider adapter contains a network client.");
  }

  console.log(
    `Verified Milestone 5: ${activePolicies.length} active approved policies, 12 objection types, ${permissionGrants} permission grants, ${callbacks} callback, ${handoffs} handoffs, ${structuredNotes} notes, ${latestRun.sessions.length} passing simulations, ${providerEvents} provider events, retention metadata, cross-agency denial, and no production provider SDK or adapter network client.`,
  );
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error: unknown) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
