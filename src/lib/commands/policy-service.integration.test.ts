import { randomUUID } from "node:crypto";
import { unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AgencyPermission,
  AgencyRole,
  AvaPolicyCategory,
  OperatingPolicyStatus,
  PrismaClient,
} from "@/generated/prisma/client";
import {
  activatePolicy,
  createPolicyRollbackVersion,
  createPolicyVersion,
  generatePolicyImpactPreview,
  reviewPolicy,
  schedulePolicyActivation,
  submitPolicyForReview,
  updatePolicyDraft,
} from "@/lib/commands/policy-service";
import {
  AuthorizationError,
  InvalidTransitionError,
  NotFoundError,
} from "@/lib/commands/errors";
import type { CommandContext } from "@/lib/commands/lead-service";
import { applyTestMigrations } from "@/lib/test/database";

let databasePath: string;
let prisma: PrismaClient;
let authorContext: CommandContext;
let reviewerContext: CommandContext;
let administratorContext: CommandContext;
let outsiderContext: CommandContext;

beforeEach(async () => {
  databasePath = path.join(tmpdir(), `ficos-policy-${randomUUID()}.db`);
  await applyTestMigrations(databasePath);
  prisma = new PrismaClient({
    adapter: new PrismaBetterSqlite3({ url: `file:${databasePath}` }),
  });
  const [author, reviewer, administrator, outsider] = await Promise.all([
    prisma.user.create({
      data: { name: "Policy Author", email: `${randomUUID()}@example.test` },
    }),
    prisma.user.create({
      data: { name: "Policy Reviewer", email: `${randomUUID()}@example.test` },
    }),
    prisma.user.create({
      data: {
        name: "Policy Administrator",
        email: `${randomUUID()}@example.test`,
      },
    }),
    prisma.user.create({
      data: { name: "Outside User", email: `${randomUUID()}@example.test` },
    }),
  ]);
  const agency = await prisma.agency.create({
    data: {
      name: "Policy Test Agency",
      slug: `policy-${randomUUID()}`,
      memberships: {
        create: [
          { userId: author.id, role: AgencyRole.MEMBER },
          { userId: reviewer.id, role: AgencyRole.MEMBER },
          { userId: administrator.id, role: AgencyRole.ADMIN },
        ],
      },
    },
    include: { memberships: true },
  });
  const otherAgency = await prisma.agency.create({
    data: {
      name: "Other Policy Agency",
      slug: `other-policy-${randomUUID()}`,
      memberships: {
        create: { userId: outsider.id, role: AgencyRole.OWNER },
      },
    },
  });
  const member = (userId: string) =>
    agency.memberships.find((membership) => membership.userId === userId)!;
  await prisma.agencyPermissionGrant.createMany({
    data: [
      {
        agencyId: agency.id,
        membershipId: member(author.id).id,
        permission: AgencyPermission.POLICY_AUTHOR,
        grantedByUserId: administrator.id,
        reason: "Test author.",
      },
      {
        agencyId: agency.id,
        membershipId: member(reviewer.id).id,
        permission: AgencyPermission.POLICY_REVIEWER,
        grantedByUserId: administrator.id,
        reason: "Test reviewer.",
      },
      {
        agencyId: agency.id,
        membershipId: member(administrator.id).id,
        permission: AgencyPermission.POLICY_ADMINISTRATOR,
        grantedByUserId: administrator.id,
        reason: "Test administrator.",
      },
    ],
  });
  authorContext = { agencyId: agency.id, userId: author.id };
  reviewerContext = { agencyId: agency.id, userId: reviewer.id };
  administratorContext = { agencyId: agency.id, userId: administrator.id };
  outsiderContext = { agencyId: otherAgency.id, userId: outsider.id };
});

afterEach(async () => {
  await prisma.$disconnect();
  await unlink(databasePath).catch(() => undefined);
});

async function createApprovedIdentity() {
  const draft = await createPolicyVersion(prisma, authorContext, {
    stableKey: "ava.identity.test",
    category: AvaPolicyCategory.IDENTITY,
    title: "Identity test policy",
    description: "Approved test policy.",
    configuration: {
      introduction: "Ava with Farmers Insurance",
      mayClaimHuman: false,
      directAiQuestion: {
        configuredResponse: false,
        truthfulResponseRequired: true,
      },
    },
    enabled: true,
  });
  await submitPolicyForReview(prisma, authorContext, {
    policyId: draft.id,
    reason: "Ready for independent review.",
  });
  const approved = await reviewPolicy(prisma, reviewerContext, {
    policyId: draft.id,
    decision: "APPROVE",
    reason: "Configuration matches supplied test requirements.",
  });
  await generatePolicyImpactPreview(prisma, reviewerContext, {
    policyId: draft.id,
    reason: "Validate deterministic behavior before activation.",
  });
  return approved;
}

describe("policy authoring and lifecycle integration", () => {
  it("separates author, reviewer, and administrator duties", async () => {
    const draft = await createPolicyVersion(prisma, authorContext, {
      stableKey: "ava.identity.separation",
      category: AvaPolicyCategory.IDENTITY,
      title: "Separation policy",
      description: "Tests independent review.",
      configuration: {
        introduction: "Ava with Farmers Insurance",
        mayClaimHuman: false,
        directAiQuestion: { truthfulResponseRequired: true },
      },
      enabled: true,
    });
    await submitPolicyForReview(prisma, authorContext, {
      policyId: draft.id,
      reason: "Submit to a separate reviewer.",
    });

    await expect(
      reviewPolicy(prisma, authorContext, {
        policyId: draft.id,
        decision: "APPROVE",
        reason: "Self approval attempt.",
      }),
    ).rejects.toBeInstanceOf(AuthorizationError);
    await expect(
      activatePolicy(prisma, administratorContext, {
        policyId: draft.id,
        reason: "Unapproved activation attempt.",
        emergencyOverride: false,
      }),
    ).rejects.toBeInstanceOf(InvalidTransitionError);
  });

  it("activates only an approved policy with a current impact preview", async () => {
    const approved = await createApprovedIdentity();
    const active = await activatePolicy(prisma, administratorContext, {
      policyId: approved.id,
      reason: "Activate after approval and deterministic preview.",
      emergencyOverride: false,
    });

    expect(active.status).toBe(OperatingPolicyStatus.ACTIVE);
    await expect(
      prisma.avaPolicy.update({
        where: { id: active.id },
        data: { title: "Attempted in-place edit" },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.policyLifecycleEvent.count({
        where: { policyId: active.id },
      }),
    ).resolves.toBeGreaterThanOrEqual(4);
  });

  it("schedules an approved policy without treating it as active", async () => {
    const approved = await createApprovedIdentity();
    const activationAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const scheduled = await schedulePolicyActivation(
      prisma,
      administratorContext,
      {
        policyId: approved.id,
        activationAt,
        reason: "Schedule after independent review and impact preview.",
      },
    );

    expect(scheduled.status).toBe(OperatingPolicyStatus.SCHEDULED);
    expect(scheduled.activatedAt).toBeNull();
    await expect(
      activatePolicy(prisma, administratorContext, {
        policyId: scheduled.id,
        reason: "Attempt activation before the effective date.",
        emergencyOverride: false,
      }),
    ).rejects.toBeInstanceOf(InvalidTransitionError);
  });

  it("creates a new editable version and preserves rollback history", async () => {
    const approved = await createApprovedIdentity();
    const active = await activatePolicy(prisma, administratorContext, {
      policyId: approved.id,
      reason: "Activate version one.",
      emergencyOverride: false,
    });
    const versionTwo = await createPolicyVersion(prisma, authorContext, {
      stableKey: active.stableKey,
      category: active.category,
      title: "Identity test policy revision",
      description: "A separately versioned revision.",
      configuration: {
        introduction: "Ava with Farmers Insurance",
        mayClaimHuman: false,
        directAiQuestion: {
          configuredResponse: false,
          truthfulResponseRequired: true,
        },
      },
      enabled: true,
      basedOnPolicyId: active.id,
    });
    const edited = await updatePolicyDraft(prisma, authorContext, {
      policyId: versionTwo.id,
      title: "Identity test policy revision",
      description: "Updated draft content before review.",
      configuration: {
        introduction: "Ava with Farmers Insurance",
        mayClaimHuman: false,
        directAiQuestion: {
          configuredResponse: false,
          truthfulResponseRequired: true,
        },
      },
      enabled: true,
    });
    const rollback = await createPolicyRollbackVersion(
      prisma,
      administratorContext,
      {
        policyId: active.id,
        reason: "Prepare a versioned rollback candidate.",
      },
    );

    expect(edited.version).toBe(2);
    expect(rollback.version).toBe(3);
    expect(rollback.rollbackOfId).toBe(active.id);
    expect(active.status).toBe(OperatingPolicyStatus.ACTIVE);
  });

  it("denies cross-agency policy access", async () => {
    const approved = await createApprovedIdentity();

    await expect(
      generatePolicyImpactPreview(prisma, outsiderContext, {
        policyId: approved.id,
        reason: "Cross-agency preview attempt.",
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});
