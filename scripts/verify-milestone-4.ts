import "dotenv/config";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import {
  ApprovalRequestStatus,
  ExecutionQueueStatus,
  OperatingPolicyStatus,
  PrismaClient,
} from "../src/generated/prisma/client";
import { createConversationWorkflow } from "../src/lib/commands/ava-operating-service";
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
    draftPolicies,
    transitionRules,
    transitions,
    memory,
    pendingApprovals,
    queueItems,
    handoffs,
  ] = await Promise.all([
    prisma.avaPolicy.findMany({
      where: {
        agencyId: context.agencyId,
        status: OperatingPolicyStatus.ACTIVE,
        enabled: true,
      },
    }),
    prisma.avaPolicy.count({
      where: {
        agencyId: context.agencyId,
        status: OperatingPolicyStatus.DRAFT,
        enabled: false,
      },
    }),
    prisma.conversationTransitionRule.count({
      where: {
        agencyId: context.agencyId,
        status: OperatingPolicyStatus.ACTIVE,
        enabled: true,
      },
    }),
    prisma.conversationStateTransition.count({
      where: { agencyId: context.agencyId },
    }),
    prisma.conversationMemoryEntry.count({
      where: { agencyId: context.agencyId },
    }),
    prisma.approvalRequest.count({
      where: {
        agencyId: context.agencyId,
        status: ApprovalRequestStatus.PENDING,
      },
    }),
    prisma.agencyZoomExecutionQueueItem.findMany({
      where: { agencyId: context.agencyId },
    }),
    prisma.licensedAgentHandoff.count({
      where: { agencyId: context.agencyId },
    }),
  ]);

  if (
    !activePolicies.some((policy) => policy.stableKey === "ava.identity.core")
  ) {
    throw new Error("The established Ava identity policy must remain active.");
  }
  if (draftPolicies < 1) {
    throw new Error("Expected at least one disabled policy draft.");
  }
  if (
    transitionRules < 1 ||
    transitions < 1 ||
    memory < 1 ||
    pendingApprovals < 2 ||
    handoffs < 1
  ) {
    throw new Error("Milestone 4 operational seed records are incomplete.");
  }
  if (
    queueItems.length < 1 ||
    queueItems.some(
      (item) =>
        !(
          [
            ExecutionQueueStatus.REVIEW_REQUIRED,
            ExecutionQueueStatus.QUEUED,
            ExecutionQueueStatus.APPROVED,
            ExecutionQueueStatus.FAILED,
            ExecutionQueueStatus.RETRY_PENDING,
            ExecutionQueueStatus.ON_HOLD,
          ] as ExecutionQueueStatus[]
        ).includes(item.status) ||
        item.attemptCount !== 0 ||
        item.executionStartedAt ||
        item.completedAt,
    )
  ) {
    throw new Error(
      "Seeded AgencyZoom queue must remain local and unexecuted.",
    );
  }

  const otherLead = await prisma.lead.findFirstOrThrow({
    where: { agencyId: { not: context.agencyId } },
  });
  try {
    await createConversationWorkflow(prisma, context, {
      leadId: otherLead.id,
    });
    throw new Error("Cross-agency workflow creation was not denied.");
  } catch (error) {
    if (!(error instanceof NotFoundError)) throw error;
  }

  console.log(
    `Verified Ava framework regression: active identity policy preserved within ${activePolicies.length} approved active policies, ${draftPolicies} disabled draft, ${transitionRules} technical paths, ${transitions} immutable transitions, ${memory} memory records, ${pendingApprovals} pending approvals, ${queueItems.length} unexecuted local queue item, ${handoffs} handoffs, and cross-agency denial.`,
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
