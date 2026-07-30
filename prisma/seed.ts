import "dotenv/config";
import { createHash } from "node:crypto";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import {
  ActorType,
  AgencyPermission,
  ApprovalRequestStatus,
  ApprovalRequestType,
  AvaPolicyCategory,
  CallbackStatus,
  DataClassification,
  AgencyRole,
  AgencyZoomCommandType,
  AnswerState,
  AuditEventType,
  CallDirection,
  CallEventType,
  CallOutcome,
  CallStatus,
  ConsentStatus,
  ConversationMemoryCategory,
  ConversationState,
  ConversationWorkflowStatus,
  ContactMethod,
  ExecutionQueueStatus,
  HandoffStatus,
  HandoffUrgency,
  IntakeCompletionState,
  LeadStatus,
  LeadProductType,
  OperatingPolicyStatus,
  PolicyApprovalStatus,
  PolicyLifecycleAction,
  NoteConfidence,
  ObjectionIntentClassification,
  ObjectionTerminalCondition,
  PlannedCommandLifecycle,
  PromptAssetCategory,
  PromptAssetStatus,
  ProviderEventStatus,
  ProviderKind,
  ProviderRetryClassification,
  Prisma,
  PrismaClient,
  RetentionDeletionStatus,
  RetentionRedactionStatus,
  SimulationRunStatus,
  SimulationScenarioStatus,
  StructuredNoteCategory,
  SyncStatus,
  TaskStatus,
  TaskType,
  TimelineEventType,
  TranscriptSpeaker,
} from "../src/generated/prisma/client";
import { generateAndSaveDecisionPlan } from "../src/lib/commands/decision-plan-service";
import { runDeterministicSimulations } from "../src/lib/simulations";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required to seed the database.");
}

const prisma = new PrismaClient({
  adapter: new PrismaBetterSqlite3({ url: databaseUrl }),
});

const at = (value: string) => new Date(value);
const json = (value: unknown) =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;

async function dropImmutableTriggers() {
  const milestoneFiveTriggers = [
    "AvaPolicy_prevent_active_content_update",
    "ObjectionPolicyRule_prevent_active_update",
    "ObjectionPolicyRule_prevent_active_delete",
    "PolicyLifecycleEvent_prevent_update",
    "PolicyLifecycleEvent_prevent_delete",
    "PolicyImpactPreview_prevent_update",
    "PolicyImpactPreview_prevent_delete",
    "QueueOperatorEvent_prevent_update",
    "QueueOperatorEvent_prevent_delete",
    "HandoffDispositionEvent_prevent_update",
    "HandoffDispositionEvent_prevent_delete",
    "CallbackStatusEvent_prevent_update",
    "CallbackStatusEvent_prevent_delete",
    "CallbackAttempt_prevent_update",
    "CallbackAttempt_prevent_delete",
    "StructuredCrmNote_prevent_update",
    "StructuredCrmNote_prevent_delete",
    "ProviderEvent_prevent_update",
    "ProviderEvent_prevent_delete",
    "SimulatedProviderSession_prevent_update",
    "SimulatedProviderSession_prevent_delete",
    "RetentionEligibilityPreview_prevent_update",
    "RetentionEligibilityPreview_prevent_delete",
    "DurableJobAttempt_prevent_update",
    "DurableJobAttempt_prevent_delete",
    "DeadLetterJob_prevent_update",
    "DeadLetterJob_prevent_delete",
    "TraceEvent_prevent_update",
    "TraceEvent_prevent_delete",
    "MetricEvent_prevent_update",
    "MetricEvent_prevent_delete",
    "SystemAuditEvent_prevent_update",
    "SystemAuditEvent_prevent_delete",
    "InboxMessageAttempt_prevent_update",
    "InboxMessageAttempt_prevent_delete",
    "WebhookVerificationEvidence_prevent_update",
    "WebhookVerificationEvidence_prevent_delete",
    "WebhookIntakeReceipt_prevent_update",
    "WebhookIntakeReceipt_prevent_delete",
    "WebhookReplayRecord_bound_prevent_update",
    "WebhookReplayRecord_bound_prevent_delete",
    "InboxMessage_bound_record_prevent_delete",
    "TrustedWebhookVerifierRegistration_prevent_update",
    "TrustedWebhookVerifierRegistration_prevent_delete",
  ];
  for (const trigger of milestoneFiveTriggers) {
    await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${trigger}"`);
  }
  await prisma.$executeRawUnsafe(
    'DROP TRIGGER IF EXISTS "DecisionPlan_prevent_update"',
  );
  await prisma.$executeRawUnsafe(
    'DROP TRIGGER IF EXISTS "DecisionPlan_prevent_delete"',
  );
  await prisma.$executeRawUnsafe(
    'DROP TRIGGER IF EXISTS "TimelineEvent_prevent_update"',
  );
  await prisma.$executeRawUnsafe(
    'DROP TRIGGER IF EXISTS "TimelineEvent_prevent_delete"',
  );
  await prisma.$executeRawUnsafe(
    'DROP TRIGGER IF EXISTS "AuditEvent_prevent_update"',
  );
  await prisma.$executeRawUnsafe(
    'DROP TRIGGER IF EXISTS "AuditEvent_prevent_delete"',
  );
  await prisma.$executeRawUnsafe(
    'DROP TRIGGER IF EXISTS "ConversationStateTransition_prevent_update"',
  );
  await prisma.$executeRawUnsafe(
    'DROP TRIGGER IF EXISTS "ConversationStateTransition_prevent_delete"',
  );
  await prisma.$executeRawUnsafe(
    'DROP TRIGGER IF EXISTS "ApprovalDecision_prevent_update"',
  );
  await prisma.$executeRawUnsafe(
    'DROP TRIGGER IF EXISTS "ApprovalDecision_prevent_delete"',
  );
  await prisma.$executeRawUnsafe(
    'DROP TRIGGER IF EXISTS "ConversationMemoryEntry_prevent_update"',
  );
  await prisma.$executeRawUnsafe(
    'DROP TRIGGER IF EXISTS "ConversationMemoryEntry_prevent_delete"',
  );
}

async function restoreImmutableTriggers() {
  await prisma.$executeRawUnsafe(`
    CREATE TRIGGER IF NOT EXISTS "TrustedWebhookVerifierRegistration_prevent_update"
    BEFORE UPDATE ON "TrustedWebhookVerifierRegistration"
    WHEN NOT (
      OLD."configurationFingerprint" IS NULL
      AND NEW."configurationFingerprint" IS NOT NULL
      AND length(NEW."configurationFingerprint") = 64
      AND NEW."configurationFingerprint" NOT GLOB '*[^0-9a-f]*'
      AND NEW."id" IS OLD."id"
      AND NEW."verifierId" IS OLD."verifierId"
      AND NEW."configVersion" IS OLD."configVersion"
      AND NEW."providerKind" IS OLD."providerKind"
      AND NEW."enabled" IS OLD."enabled"
      AND NEW."productionApproved" IS OLD."productionApproved"
      AND NEW."registeredAt" IS OLD."registeredAt"
    )
    BEGIN
      SELECT RAISE(ABORT, 'Trusted verifier registrations are migration-controlled');
    END
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TRIGGER IF NOT EXISTS "TrustedWebhookVerifierRegistration_prevent_delete"
    BEFORE DELETE ON "TrustedWebhookVerifierRegistration"
    BEGIN
      SELECT RAISE(ABORT, 'Trusted verifier registrations are migration-controlled');
    END
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TRIGGER IF NOT EXISTS "DecisionPlan_prevent_update"
    BEFORE UPDATE ON "DecisionPlan"
    BEGIN
      SELECT RAISE(ABORT, 'Decision plans are immutable');
    END
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TRIGGER IF NOT EXISTS "DecisionPlan_prevent_delete"
    BEFORE DELETE ON "DecisionPlan"
    BEGIN
      SELECT RAISE(ABORT, 'Decision plans are immutable');
    END
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TRIGGER IF NOT EXISTS "TimelineEvent_prevent_update"
    BEFORE UPDATE ON "TimelineEvent"
    BEGIN
      SELECT RAISE(ABORT, 'Timeline events are immutable');
    END
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TRIGGER IF NOT EXISTS "TimelineEvent_prevent_delete"
    BEFORE DELETE ON "TimelineEvent"
    BEGIN
      SELECT RAISE(ABORT, 'Timeline events are immutable');
    END
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TRIGGER IF NOT EXISTS "AuditEvent_prevent_update"
    BEFORE UPDATE ON "AuditEvent"
    BEGIN
      SELECT RAISE(ABORT, 'Audit events are immutable');
    END
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TRIGGER IF NOT EXISTS "AuditEvent_prevent_delete"
    BEFORE DELETE ON "AuditEvent"
    BEGIN
      SELECT RAISE(ABORT, 'Audit events are immutable');
    END
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TRIGGER IF NOT EXISTS "ConversationStateTransition_prevent_update"
    BEFORE UPDATE ON "ConversationStateTransition"
    BEGIN
      SELECT RAISE(ABORT, 'Conversation state transitions are immutable');
    END
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TRIGGER IF NOT EXISTS "ConversationStateTransition_prevent_delete"
    BEFORE DELETE ON "ConversationStateTransition"
    BEGIN
      SELECT RAISE(ABORT, 'Conversation state transitions are immutable');
    END
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TRIGGER IF NOT EXISTS "ApprovalDecision_prevent_update"
    BEFORE UPDATE ON "ApprovalDecision"
    BEGIN
      SELECT RAISE(ABORT, 'Approval decisions are immutable');
    END
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TRIGGER IF NOT EXISTS "ApprovalDecision_prevent_delete"
    BEFORE DELETE ON "ApprovalDecision"
    BEGIN
      SELECT RAISE(ABORT, 'Approval decisions are immutable');
    END
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TRIGGER IF NOT EXISTS "ConversationMemoryEntry_prevent_update"
    BEFORE UPDATE ON "ConversationMemoryEntry"
    BEGIN
      SELECT RAISE(ABORT, 'Conversation memory entries are immutable');
    END
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TRIGGER IF NOT EXISTS "ConversationMemoryEntry_prevent_delete"
    BEFORE DELETE ON "ConversationMemoryEntry"
    BEGIN
      SELECT RAISE(ABORT, 'Conversation memory entries are immutable');
    END
  `);
  const immutableTables = [
    "PolicyLifecycleEvent",
    "PolicyImpactPreview",
    "QueueOperatorEvent",
    "HandoffDispositionEvent",
    "CallbackStatusEvent",
    "CallbackAttempt",
    "StructuredCrmNote",
    "ProviderEvent",
    "SimulatedProviderSession",
    "RetentionEligibilityPreview",
    "DurableJobAttempt",
    "DeadLetterJob",
    "TraceEvent",
    "MetricEvent",
    "SystemAuditEvent",
    "InboxMessageAttempt",
    "WebhookVerificationEvidence",
    "WebhookIntakeReceipt",
  ];
  for (const table of immutableTables) {
    await prisma.$executeRawUnsafe(`
      CREATE TRIGGER IF NOT EXISTS "${table}_prevent_update"
      BEFORE UPDATE ON "${table}"
      BEGIN
        SELECT RAISE(ABORT, '${table} records are immutable');
      END
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TRIGGER IF NOT EXISTS "${table}_prevent_delete"
      BEFORE DELETE ON "${table}"
      BEGIN
        SELECT RAISE(ABORT, '${table} records are immutable');
      END
    `);
  }
  await prisma.$executeRawUnsafe(`
    CREATE TRIGGER IF NOT EXISTS "InboxMessage_bound_record_prevent_delete"
    BEFORE DELETE ON "InboxMessage"
    WHEN OLD."intakeReceiptId" IS NOT NULL
    BEGIN
      SELECT RAISE(ABORT, 'Receipt-bound inbox records cannot be deleted');
    END
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TRIGGER IF NOT EXISTS "WebhookReplayRecord_bound_prevent_update"
    BEFORE UPDATE ON "WebhookReplayRecord"
    WHEN EXISTS (
      SELECT 1 FROM "WebhookIntakeReceipt"
      WHERE "replayRecordId" = OLD."id"
    )
    BEGIN
      SELECT RAISE(ABORT, 'Accepted webhook replay reservations are immutable');
    END
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TRIGGER IF NOT EXISTS "WebhookReplayRecord_bound_prevent_delete"
    BEFORE DELETE ON "WebhookReplayRecord"
    WHEN EXISTS (
      SELECT 1 FROM "WebhookIntakeReceipt"
      WHERE "replayRecordId" = OLD."id"
    )
    BEGIN
      SELECT RAISE(ABORT, 'Accepted webhook replay reservations are permanent');
    END
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TRIGGER IF NOT EXISTS "AvaPolicy_prevent_active_content_update"
    BEFORE UPDATE ON "AvaPolicy"
    WHEN OLD."status" = 'ACTIVE' AND (
      NEW."stableKey" IS NOT OLD."stableKey" OR
      NEW."version" IS NOT OLD."version" OR
      NEW."category" IS NOT OLD."category" OR
      NEW."title" IS NOT OLD."title" OR
      NEW."description" IS NOT OLD."description" OR
      NEW."configuration" IS NOT OLD."configuration" OR
      NEW."effectiveDate" IS NOT OLD."effectiveDate" OR
      NEW."expirationDate" IS NOT OLD."expirationDate"
    )
    BEGIN
      SELECT RAISE(ABORT, 'Active policy content is immutable; create a new version');
    END
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TRIGGER IF NOT EXISTS "ObjectionPolicyRule_prevent_active_update"
    BEFORE UPDATE ON "ObjectionPolicyRule"
    WHEN EXISTS (
      SELECT 1 FROM "AvaPolicy"
      WHERE "AvaPolicy"."id" = OLD."policyId"
        AND "AvaPolicy"."status" = 'ACTIVE'
    )
    BEGIN
      SELECT RAISE(ABORT, 'Active objection policy rules are immutable');
    END
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TRIGGER IF NOT EXISTS "ObjectionPolicyRule_prevent_active_delete"
    BEFORE DELETE ON "ObjectionPolicyRule"
    WHEN EXISTS (
      SELECT 1 FROM "AvaPolicy"
      WHERE "AvaPolicy"."id" = OLD."policyId"
        AND "AvaPolicy"."status" = 'ACTIVE'
    )
    BEGIN
      SELECT RAISE(ABORT, 'Active objection policy rules are immutable');
    END
  `);
}

async function clearDatabase() {
  await dropImmutableTriggers();
  await prisma.$transaction([
    prisma.systemAuditEvent.deleteMany(),
    prisma.metricEvent.deleteMany(),
    prisma.traceEvent.deleteMany(),
    prisma.inboxMessageAttempt.deleteMany(),
    prisma.inboxMessage.deleteMany(),
    prisma.webhookIntakeReceipt.deleteMany(),
    prisma.webhookVerificationEvidence.deleteMany(),
    prisma.webhookReplayRecord.deleteMany(),
    prisma.outboxMessage.deleteMany(),
    prisma.deadLetterJob.deleteMany(),
    prisma.durableJobAttempt.deleteMany(),
    prisma.durableJob.deleteMany(),
    prisma.retentionEligibilityPreview.deleteMany(),
    prisma.retentionMetadata.deleteMany(),
    prisma.retentionPolicy.deleteMany(),
    prisma.providerEvent.deleteMany(),
    prisma.callbackAttempt.deleteMany(),
    prisma.callbackStatusEvent.deleteMany(),
    prisma.handoffDispositionEvent.deleteMany(),
    prisma.queueOperatorEvent.deleteMany(),
    prisma.structuredCrmNote.deleteMany(),
    prisma.callbackRecord.deleteMany(),
    prisma.simulatedProviderSession.deleteMany(),
    prisma.simulationRun.deleteMany(),
    prisma.policyImpactPreview.deleteMany(),
    prisma.policyLifecycleEvent.deleteMany(),
    prisma.objectionPolicyRule.deleteMany(),
    prisma.conversationMemoryEntry.deleteMany(),
    prisma.approvalDecision.deleteMany(),
    prisma.agencyZoomExecutionQueueItem.deleteMany(),
    prisma.licensedAgentHandoff.deleteMany(),
    prisma.approvalRequest.deleteMany(),
    prisma.conversationStateTransition.deleteMany(),
    prisma.conversationWorkflow.deleteMany(),
    prisma.transcriptEntry.deleteMany(),
    prisma.callEvent.deleteMany(),
    prisma.call.deleteMany(),
    prisma.task.deleteMany(),
    prisma.plannedAgencyZoomCommand.deleteMany(),
    prisma.decisionPlan.updateMany({ data: { previousPlanId: null } }),
    prisma.decisionPlan.deleteMany(),
    prisma.timelineEvent.deleteMany(),
    prisma.consentRecord.deleteMany(),
    prisma.driver.deleteMany(),
    prisma.vehicle.deleteMany(),
    prisma.autoIntake.deleteMany(),
    prisma.homeIntake.deleteMany(),
    prisma.auditEvent.deleteMany(),
    prisma.idempotencyRecord.deleteMany(),
    prisma.agencyZoomLeadProfile.deleteMany(),
    prisma.leadContact.deleteMany(),
    prisma.lead.deleteMany(),
    prisma.conversationTransitionRule.deleteMany(),
    prisma.avaPolicy.deleteMany(),
    prisma.promptAsset.deleteMany(),
    prisma.transferTimeoutConfiguration.deleteMany(),
    prisma.agencyPermissionGrant.deleteMany(),
    prisma.agencyMembership.deleteMany(),
    prisma.agency.deleteMany(),
    prisma.district.deleteMany(),
    prisma.user.deleteMany(),
  ]);
}

function normalize(method: ContactMethod, value: string) {
  return method === ContactMethod.EMAIL
    ? value.toLowerCase()
    : value.replace(/\D/g, "");
}

async function createHistory(
  agencyId: string,
  leadId: string,
  actorUserId: string,
  summary: string,
  occurredAt: Date,
) {
  await prisma.$transaction([
    prisma.timelineEvent.create({
      data: {
        agencyId,
        leadId,
        actorUserId,
        actorType: ActorType.HUMAN,
        eventType: TimelineEventType.LEAD_CREATED,
        summary,
        occurredAt,
      },
    }),
    prisma.auditEvent.create({
      data: {
        agencyId,
        leadId,
        actorUserId,
        actorType: ActorType.HUMAN,
        eventType: AuditEventType.CREATED,
        entityType: "Lead",
        entityId: leadId,
        summary,
        occurredAt,
      },
    }),
  ]);
}

async function main() {
  if (process.env.APP_ENV === "production") {
    throw new Error("Development seed is forbidden in production.");
  }
  await clearDatabase();
  const developmentFingerprint = createHash("sha256")
    .update(
      [
        "development-simulation",
        process.env.WEBHOOK_VERIFIER_ID ?? "ficos.crm.hmac-sha256",
        process.env.WEBHOOK_VERIFIER_CONFIG_VERSION ?? "1",
        process.env.DEV_SESSION_SECRET ?? "missing-development-secret",
      ].join(":"),
    )
    .digest("hex");
  await prisma.trustedWebhookVerifierRegistration.updateMany({
    where: {
      verifierId: process.env.WEBHOOK_VERIFIER_ID ?? "ficos.crm.hmac-sha256",
      configVersion: process.env.WEBHOOK_VERIFIER_CONFIG_VERSION ?? "1",
    },
    data: { configurationFingerprint: developmentFingerprint },
  });

  const owner = await prisma.user.create({
    data: {
      email: "dev.owner@ficos.example",
      name: "Morgan Lee",
    },
  });
  const producer = await prisma.user.create({
    data: {
      email: "casey.producer@ficos.example",
      name: "Casey Nguyen",
    },
  });
  const policyAuthor = await prisma.user.create({
    data: {
      email: "avery.author@ficos.example",
      name: "Avery Collins",
    },
  });
  const policyReviewer = await prisma.user.create({
    data: {
      email: "riley.reviewer@ficos.example",
      name: "Riley Shah",
    },
  });
  const queueOperator = await prisma.user.create({
    data: {
      email: "jordan.queue@ficos.example",
      name: "Jordan Flores",
    },
  });
  const readOnlyUser = await prisma.user.create({
    data: {
      email: "robin.readonly@ficos.example",
      name: "Robin Ellis",
    },
  });
  const otherAgencyOwner = await prisma.user.create({
    data: {
      email: "taylor.owner@ficos.example",
      name: "Taylor Brooks",
    },
  });

  const district = await prisma.district.create({
    data: {
      key: "north-texas-development",
      name: "North Texas Development District",
    },
  });

  const agency = await prisma.agency.create({
    data: {
      name: "Lone Star Shield Insurance",
      slug: "summit-shield",
      phone: "(214) 555-0142",
      timezone: "America/Chicago",
      districtId: district.id,
      memberships: {
        create: [
          { userId: owner.id, role: AgencyRole.OWNER },
          { userId: producer.id, role: AgencyRole.ADMIN },
          { userId: policyAuthor.id, role: AgencyRole.MEMBER },
          { userId: policyReviewer.id, role: AgencyRole.MEMBER },
          { userId: queueOperator.id, role: AgencyRole.MEMBER },
          { userId: readOnlyUser.id, role: AgencyRole.MEMBER },
        ],
      },
    },
  });

  const otherAgency = await prisma.agency.create({
    data: {
      name: "Hill Country Risk Partners",
      slug: "red-pine-risk",
      phone: "(512) 555-0178",
      timezone: "America/Chicago",
      memberships: {
        create: {
          userId: otherAgencyOwner.id,
          role: AgencyRole.OWNER,
        },
      },
    },
  });

  const memberships = await prisma.agencyMembership.findMany({
    where: { agencyId: agency.id },
  });
  const membershipFor = (userId: string) =>
    memberships.find((membership) => membership.userId === userId)!;
  const permissionAssignments = [
    [policyAuthor.id, AgencyPermission.POLICY_AUTHOR],
    [policyReviewer.id, AgencyPermission.POLICY_REVIEWER],
    [producer.id, AgencyPermission.POLICY_ADMINISTRATOR],
    [producer.id, AgencyPermission.POLICY_EMERGENCY_OVERRIDE],
    [producer.id, AgencyPermission.HANDOFF_OPERATOR],
    [producer.id, AgencyPermission.CALLBACK_OPERATOR],
    [queueOperator.id, AgencyPermission.QUEUE_OPERATOR],
    [queueOperator.id, AgencyPermission.SIMULATION_OPERATOR],
    [producer.id, AgencyPermission.RETENTION_REVIEWER],
  ] as const;
  await prisma.agencyPermissionGrant.createMany({
    data: permissionAssignments.map(([userId, permission]) => ({
      agencyId: agency.id,
      membershipId: membershipFor(userId).id,
      permission,
      grantedByUserId: owner.id,
      reason: `Development demonstration grant for ${permission}.`,
      grantedAt: at("2026-07-27T15:00:00.000Z"),
    })),
  });

  await prisma.transferTimeoutConfiguration.createMany({
    data: [
      {
        scope: "SYSTEM",
        version: 1,
        timeoutSeconds: 15,
        description: "Default system-level agency answer timeout.",
      },
      {
        scope: "DISTRICT",
        districtId: district.id,
        version: 1,
        timeoutSeconds: 15,
        description: "North Texas development district answer timeout.",
      },
      {
        scope: "AGENCY",
        agencyId: agency.id,
        version: 1,
        timeoutSeconds: 15,
        description: "Lone Star Shield agency answer timeout override.",
      },
    ],
  });

  const activePolicyData = [
    {
      stableKey: "ava.identity.core",
      category: AvaPolicyCategory.IDENTITY,
      title: "Ava identity and disclosure",
      description: "Approved identity and tone rules supplied for Milestone 5.",
      configuration: {
        introduction: "Ava with Farmers Insurance",
        proactivelyDiscloseAi: false,
        mayClaimHuman: false,
        directAiQuestion: {
          configuredResponse: false,
          truthfulResponseRequired: true,
        },
        tone: [
          "conversational",
          "warm",
          "confident",
          "natural",
          "helpful",
          "not scripted",
          "knowledgeable customer advocate",
        ],
      },
    },
    {
      stableKey: "ava.greeting.core",
      category: AvaPolicyCategory.GREETING,
      title: "Opening intent",
      description: "Approved opening concept stored as configuration.",
      configuration: {
        openingIntent:
          "Calling about the insurance quote the customer requested and verifying information so the agency can prepare the best available quote.",
      },
    },
    {
      stableKey: "ava.conversation.core",
      category: AvaPolicyCategory.CONVERSATION,
      title: "Conversation boundaries",
      description:
        "Approved call duration, interruption, sentiment, and apology rules.",
      configuration: {
        targetMaximumCallMinutes: 5,
        endEarlyWhenObjectiveAchieved: true,
        quoteCommitmentEndsDiscoveryEarly: true,
        successfulTransferEndsDiscoveryEarly: true,
        intentionalInterruptionAllowed: false,
        negativeSentimentStops: ["threatening", "abusive", "clearly hostile"],
        apologyFor: [
          "bad time",
          "misunderstanding",
          "repeat request",
          "connection or transfer delay",
        ],
        noApologyFor: [
          "offering requested quote",
          "required verification",
          "bundle discussion",
          "relevant insurance recommendation",
        ],
      },
    },
    {
      stableKey: "ava.verification.core",
      category: AvaPolicyCategory.VERIFICATION,
      title: "Verification and discovery principle",
      description: "Approved questioning principle and examples.",
      configuration: {
        principle:
          "Verify with concise yes/no questions. Discover with open-ended questions.",
        verificationExamples: [
          "Is your home still located at the address we have?",
          "Are you still driving the vehicle listed?",
          "Is this still the best phone number to reach you?",
        ],
        discoveryTopics: [
          "occupation",
          "household drivers",
          "vehicle types",
          "property circumstances",
          "business ownership",
          "coverage needs",
          "bundling opportunities",
        ],
      },
    },
    {
      stableKey: "ava.objection.core",
      category: AvaPolicyCategory.OBJECTION_HANDLING,
      title: "Objection handling limits",
      description:
        "Approved objection intents and attempt limits; final language remains configurable.",
      configuration: {
        maximumRecoveryAttempts: 3,
      },
    },
    {
      stableKey: "ava.cross-sell.core",
      category: AvaPolicyCategory.CROSS_SELL,
      title: "Cross-sell discovery",
      description:
        "Approved bundle, life, business, and rental-property discovery concepts.",
      configuration: {
        maximumBundleDeclines: 2,
        bundle: {
          introduceDuringDiscovery: true,
          additionalDiscountsMayBeAvailable: true,
          guaranteeSavings: false,
        },
        lifeDiscovery: {
          askAboutSupplementalIncomeReplacementProtection: true,
          finalLanguageApproved: false,
        },
        businessOwnership: {
          briefDescriptionOnly: true,
          deferCommercialUnderwriting: true,
        },
        rentalProperties: {
          recordCountAndVolunteeredStructure: true,
          deferProductStructure: true,
        },
      },
    },
    {
      stableKey: "ava.callback.core",
      category: AvaPolicyCategory.CALLBACK,
      title: "Callback recovery",
      description:
        "Approved callback attempt and failed-transfer recovery rules.",
      configuration: {
        maximumSpecificTimeAttempts: 3,
        createAfterFailedTransfer: true,
        automaticCustomerContact: false,
      },
    },
    {
      stableKey: "ava.transfer.core",
      category: AvaPolicyCategory.TRANSFER,
      title: "Licensed-agent transfer",
      description:
        "Approved transfer conditions, timeout, warm introduction, and recovery rules.",
      configuration: {
        defaultAnswerTimeoutSeconds: 15,
        immediateTransferConditions: [
          "quote ready",
          "agrees to licensed producer",
          "asks for licensed agent",
          "detailed coverage question",
          "policy interpretation",
          "coverage recommendation",
          "binding question",
          "underwriting question",
          "licensed pricing question",
        ],
        missingIntakeBlocksTransfer: false,
        suspectedFraudOrFakeBlocksTransfer: true,
        warmIntroduction:
          "Hi Sarah, it’s Ava. I have John Smith on the line ready for an auto and home quote.",
        repeatExternalIntroductionInternally: false,
        waitForAgentAcknowledgment: true,
      },
    },
    {
      stableKey: "ava.compliance.core",
      category: AvaPolicyCategory.COMPLIANCE,
      title: "Prohibited language and licensed boundaries",
      description:
        "Approved prohibited language and licensed-advice constraints.",
      configuration: {
        prohibitedLanguage: [
          "guarantee savings",
          "guarantee eligibility",
          "guarantee coverage",
          "hate speech",
          "claim to be licensed",
          "licensed coverage advice",
          "pretend uncertainty is certainty",
        ],
      },
    },
  ];

  const activePolicies = [];
  for (const policyData of activePolicyData) {
    const policy = await prisma.avaPolicy.create({
      data: {
        agencyId: agency.id,
        ...policyData,
        version: 1,
        enabled: true,
        effectiveDate: at("2026-07-27T16:00:00.000Z"),
        status: OperatingPolicyStatus.ACTIVE,
        approvalStatus: PolicyApprovalStatus.APPROVED,
        authorId: policyAuthor.id,
        reviewerId: policyReviewer.id,
        submittedAt: at("2026-07-27T15:15:00.000Z"),
        reviewedAt: at("2026-07-27T15:30:00.000Z"),
        activatedAt: at("2026-07-27T16:00:00.000Z"),
      },
    });
    activePolicies.push(policy);
    await prisma.policyLifecycleEvent.create({
      data: {
        agencyId: agency.id,
        policyId: policy.id,
        action: PolicyLifecycleAction.ACTIVATED,
        fromStatus: OperatingPolicyStatus.APPROVED,
        toStatus: OperatingPolicyStatus.ACTIVE,
        actorUserId: producer.id,
        reason: "Seeded approved business-owner rule for development.",
        occurredAt: at("2026-07-27T16:00:00.000Z"),
      },
    });
  }

  const objectionPolicy = activePolicies.find(
    (policy) => policy.stableKey === "ava.objection.core",
  )!;
  const objectionRules = [
    [
      "too-expensive",
      "Too expensive",
      ObjectionIntentClassification.PRICE_CONCERN,
    ],
    [
      "happy-current-company",
      "Happy with current company",
      ObjectionIntentClassification.INCUMBENT_LOYALTY,
    ],
    [
      "call-next-month",
      "Call me next month",
      ObjectionIntentClassification.FUTURE_CALLBACK,
    ],
    [
      "spouse-handles",
      "My spouse handles insurance",
      ObjectionIntentClassification.HOUSEHOLD_DECISION_MAKER,
    ],
    ["email-me", "Email me", ObjectionIntentClassification.EMAIL_PREFERENCE],
    ["driving", "I am driving", ObjectionIntentClassification.UNSAFE_TO_TALK],
    [
      "phone-distrust",
      "I do not trust phone calls",
      ObjectionIntentClassification.TRUST_CONCERN,
    ],
    [
      "already-quoted",
      "I already received a quote",
      ObjectionIntentClassification.EXISTING_QUOTE,
    ],
    [
      "never-requested",
      "I never requested a quote",
      ObjectionIntentClassification.REQUEST_DISPUTE,
    ],
    ["remove-me", "Remove me", ObjectionIntentClassification.DO_NOT_CONTACT],
    ["busy", "I am busy", ObjectionIntentClassification.TIME_CONSTRAINT],
    [
      "already-insured",
      "I already have insurance",
      ObjectionIntentClassification.CURRENTLY_INSURED,
    ],
  ] as const;
  await prisma.objectionPolicyRule.createMany({
    data: objectionRules.map(([key, label, intent]) => {
      const approvedIntent =
        key === "busy"
          ? "Acknowledge the customer is busy, explain verification should only take a few minutes, and offer a later callback if now remains inconvenient."
          : key === "call-next-month"
            ? "Attempt up to three times to obtain a specific callback day and time."
            : key === "already-insured"
              ? "Ask when the current policy renews, offer a comparison, and do not immediately end the call."
              : key === "remove-me"
                ? "Stop objection handling, mark do-not-contact, prevent automated outreach, create a local CRM command plan, and audit."
                : null;
      return {
        policyId: objectionPolicy.id,
        objectionKey: key,
        label,
        intentClassification: intent,
        approvedResponseVariants: approvedIntent
          ? [{ type: "APPROVED_INTENT", content: approvedIntent }]
          : [],
        maximumAttempts:
          key === "remove-me" ? 0 : key === "call-next-month" ? 3 : 3,
        followUpAction:
          key === "remove-me"
            ? "MARK_DO_NOT_CONTACT"
            : key === "call-next-month" || key === "busy"
              ? "OFFER_CALLBACK"
              : key === "already-insured"
                ? "CONTINUE_DISCOVERY"
                : "UNCONFIGURED",
        transferEligible: key !== "remove-me",
        callbackEligible:
          key === "call-next-month" || key === "busy" || key === "driving",
        terminalCondition:
          key === "remove-me"
            ? ObjectionTerminalCondition.DO_NOT_CONTACT
            : key === "call-next-month" || key === "busy"
              ? ObjectionTerminalCondition.OFFER_CALLBACK
              : ObjectionTerminalCondition.CONTINUE_DISCOVERY,
        complianceFlags: key === "remove-me" ? ["STOP_OUTREACH"] : [],
        crmDisposition:
          key === "remove-me"
            ? "DO_NOT_CONTACT"
            : approvedIntent
              ? "CONFIGURED_INTENT"
              : "PENDING_BUSINESS_OWNER_REVIEW",
      };
    }),
  });

  const reviewPolicy = await prisma.avaPolicy.create({
    data: {
      agencyId: agency.id,
      stableKey: "ava.greeting.core",
      version: 2,
      category: AvaPolicyCategory.GREETING,
      title: "Opening intent refinement",
      description: "Development draft awaiting separate review.",
      configuration: {
        openingIntent:
          "Calling about the insurance quote the customer requested and verifying information so the agency can prepare the best available quote.",
      },
      enabled: true,
      status: OperatingPolicyStatus.SUBMITTED_FOR_REVIEW,
      approvalStatus: PolicyApprovalStatus.PENDING,
      authorId: policyAuthor.id,
      submittedAt: at("2026-07-27T17:00:00.000Z"),
    },
  });
  await prisma.policyLifecycleEvent.create({
    data: {
      agencyId: agency.id,
      policyId: reviewPolicy.id,
      action: PolicyLifecycleAction.SUBMITTED,
      fromStatus: OperatingPolicyStatus.DRAFT,
      toStatus: OperatingPolicyStatus.SUBMITTED_FOR_REVIEW,
      actorUserId: policyAuthor.id,
      reason: "Development policy submitted for independent review.",
      occurredAt: at("2026-07-27T17:00:00.000Z"),
    },
  });

  await prisma.avaPolicy.create({
    data: {
      agencyId: agency.id,
      stableKey: "ava.crm-notes.development",
      version: 1,
      category: AvaPolicyCategory.CRM_NOTES,
      title: "Structured CRM note mapping draft",
      description:
        "Draft mapping policy; final AgencyZoom field mappings remain unapproved.",
      configuration: {
        externalExecution: false,
        finalMappingsApproved: false,
      },
      enabled: false,
      status: OperatingPolicyStatus.DRAFT,
      approvalStatus: PolicyApprovalStatus.NOT_SUBMITTED,
      authorId: policyAuthor.id,
    },
  });

  const activeCompliance = activePolicies.find(
    (policy) => policy.stableKey === "ava.compliance.core",
  )!;
  const scheduledCompliance = await prisma.avaPolicy.create({
    data: {
      agencyId: agency.id,
      stableKey: "ava.compliance.core",
      version: 2,
      category: AvaPolicyCategory.COMPLIANCE,
      title: "Prohibited language review copy",
      description:
        "Approved, scheduled development copy of the supplied prohibited-language policy.",
      configuration: json(activeCompliance.configuration),
      enabled: true,
      effectiveDate: at("2026-08-15T14:00:00.000Z"),
      status: OperatingPolicyStatus.SCHEDULED,
      approvalStatus: PolicyApprovalStatus.APPROVED,
      authorId: policyAuthor.id,
      reviewerId: policyReviewer.id,
      submittedAt: at("2026-07-27T17:10:00.000Z"),
      reviewedAt: at("2026-07-27T17:20:00.000Z"),
      scheduledAt: at("2026-07-27T17:30:00.000Z"),
    },
  });
  await prisma.policyImpactPreview.create({
    data: {
      agencyId: agency.id,
      policyId: scheduledCompliance.id,
      generatedByUserId: policyReviewer.id,
      policyContentRevision: scheduledCompliance.contentRevision,
      activePolicyId: activeCompliance.id,
      effectiveDate: scheduledCompliance.effectiveDate,
      affectedAgencies: [agency.id],
      affectedConversationStates: ["CONSENT_REVIEW", "DO_NOT_CONTACT"],
      affectedObjections: ["remove-me"],
      affectedTransferRules: [],
      affectedCallbackRules: [],
      affectedSimulations: ["remove-me", "hostile-customer"],
      conflicts: [],
      missingRequiredConfig: [],
      rollbackTargetId: activeCompliance.id,
      validationWarnings: [],
      currentSimulationResults: [],
      proposedSimulationResults: [],
      behavioralDifferences: [],
      validForActivation: true,
      generatedAt: at("2026-07-27T17:25:00.000Z"),
    },
  });

  const technicalTransitions: Array<
    readonly [ConversationState, ConversationState]
  > = [
    [ConversationState.NEW, ConversationState.AWAITING_CONTACT],
    [ConversationState.NEW, ConversationState.CLOSED],
    [ConversationState.NEW, ConversationState.DO_NOT_CONTACT],
    [ConversationState.AWAITING_CONTACT, ConversationState.GREETING],
    [ConversationState.AWAITING_CONTACT, ConversationState.CALLBACK_SCHEDULED],
    [ConversationState.AWAITING_CONTACT, ConversationState.CLOSED],
    [ConversationState.AWAITING_CONTACT, ConversationState.DO_NOT_CONTACT],
    [ConversationState.GREETING, ConversationState.PRODUCT_CONFIRMATION],
    [ConversationState.GREETING, ConversationState.CONSENT_REVIEW],
    [ConversationState.GREETING, ConversationState.HUMAN_TRANSFER],
    [ConversationState.GREETING, ConversationState.CALLBACK_SCHEDULED],
    [ConversationState.GREETING, ConversationState.CLOSED],
    [ConversationState.GREETING, ConversationState.DO_NOT_CONTACT],
    [ConversationState.PRODUCT_CONFIRMATION, ConversationState.CONSENT_REVIEW],
    [ConversationState.PRODUCT_CONFIRMATION, ConversationState.AUTO_INTAKE],
    [ConversationState.PRODUCT_CONFIRMATION, ConversationState.HOME_INTAKE],
    [
      ConversationState.PRODUCT_CONFIRMATION,
      ConversationState.BUNDLE_DISCUSSION,
    ],
    [ConversationState.PRODUCT_CONFIRMATION, ConversationState.HUMAN_TRANSFER],
    [ConversationState.PRODUCT_CONFIRMATION, ConversationState.CLOSED],
    [ConversationState.PRODUCT_CONFIRMATION, ConversationState.DO_NOT_CONTACT],
    [ConversationState.CONSENT_REVIEW, ConversationState.AUTO_INTAKE],
    [ConversationState.CONSENT_REVIEW, ConversationState.HOME_INTAKE],
    [ConversationState.CONSENT_REVIEW, ConversationState.BUNDLE_DISCUSSION],
    [ConversationState.CONSENT_REVIEW, ConversationState.HUMAN_TRANSFER],
    [ConversationState.CONSENT_REVIEW, ConversationState.CALLBACK_SCHEDULED],
    [ConversationState.CONSENT_REVIEW, ConversationState.CLOSED],
    [ConversationState.CONSENT_REVIEW, ConversationState.DO_NOT_CONTACT],
    [ConversationState.AUTO_INTAKE, ConversationState.HOME_INTAKE],
    [ConversationState.AUTO_INTAKE, ConversationState.BUNDLE_DISCUSSION],
    [ConversationState.AUTO_INTAKE, ConversationState.QUOTE_PREPARATION],
    [ConversationState.AUTO_INTAKE, ConversationState.HUMAN_TRANSFER],
    [ConversationState.AUTO_INTAKE, ConversationState.CALLBACK_SCHEDULED],
    [ConversationState.AUTO_INTAKE, ConversationState.COMPLETED],
    [ConversationState.AUTO_INTAKE, ConversationState.CLOSED],
    [ConversationState.AUTO_INTAKE, ConversationState.DO_NOT_CONTACT],
    [ConversationState.HOME_INTAKE, ConversationState.AUTO_INTAKE],
    [ConversationState.HOME_INTAKE, ConversationState.BUNDLE_DISCUSSION],
    [ConversationState.HOME_INTAKE, ConversationState.QUOTE_PREPARATION],
    [ConversationState.HOME_INTAKE, ConversationState.HUMAN_TRANSFER],
    [ConversationState.HOME_INTAKE, ConversationState.CALLBACK_SCHEDULED],
    [ConversationState.HOME_INTAKE, ConversationState.COMPLETED],
    [ConversationState.HOME_INTAKE, ConversationState.CLOSED],
    [ConversationState.HOME_INTAKE, ConversationState.DO_NOT_CONTACT],
    [ConversationState.BUNDLE_DISCUSSION, ConversationState.AUTO_INTAKE],
    [ConversationState.BUNDLE_DISCUSSION, ConversationState.HOME_INTAKE],
    [ConversationState.BUNDLE_DISCUSSION, ConversationState.QUOTE_PREPARATION],
    [ConversationState.BUNDLE_DISCUSSION, ConversationState.HUMAN_TRANSFER],
    [ConversationState.BUNDLE_DISCUSSION, ConversationState.CALLBACK_SCHEDULED],
    [ConversationState.BUNDLE_DISCUSSION, ConversationState.COMPLETED],
    [ConversationState.BUNDLE_DISCUSSION, ConversationState.CLOSED],
    [ConversationState.BUNDLE_DISCUSSION, ConversationState.DO_NOT_CONTACT],
    [ConversationState.QUOTE_PREPARATION, ConversationState.HUMAN_TRANSFER],
    [ConversationState.QUOTE_PREPARATION, ConversationState.CALLBACK_SCHEDULED],
    [ConversationState.QUOTE_PREPARATION, ConversationState.COMPLETED],
    [ConversationState.QUOTE_PREPARATION, ConversationState.CLOSED],
    [ConversationState.HUMAN_TRANSFER, ConversationState.COMPLETED],
    [ConversationState.HUMAN_TRANSFER, ConversationState.CALLBACK_SCHEDULED],
    [ConversationState.HUMAN_TRANSFER, ConversationState.CLOSED],
    [ConversationState.CALLBACK_SCHEDULED, ConversationState.AWAITING_CONTACT],
    [ConversationState.CALLBACK_SCHEDULED, ConversationState.COMPLETED],
    [ConversationState.CALLBACK_SCHEDULED, ConversationState.CLOSED],
    [ConversationState.CALLBACK_SCHEDULED, ConversationState.DO_NOT_CONTACT],
    [ConversationState.COMPLETED, ConversationState.CLOSED],
    [ConversationState.DO_NOT_CONTACT, ConversationState.CLOSED],
  ];
  await prisma.conversationTransitionRule.createMany({
    data: technicalTransitions.map(([fromState, toState]) => ({
      agencyId: agency.id,
      stableKey: `conversation.${fromState.toLowerCase()}.${toState.toLowerCase()}`,
      version: 1,
      fromState,
      toState,
      enabled: true,
      effectiveDate: at("2026-07-26T18:00:00.000Z"),
      description:
        "Technical lifecycle path only. It does not define what Ava should say or when this transition should be selected.",
      configuration: {
        technicalLifecycleOnly: true,
        selectionCriteriaConfigured: false,
      },
      status: OperatingPolicyStatus.ACTIVE,
    })),
  });

  const promptAssets = [
    {
      stableKey: "greeting.tx.dev",
      name: "Texas development greeting",
      category: PromptAssetCategory.GREETING,
      productType: null,
      content:
        "Internal development content: identify Ava by FICOS as an AI assistant acting on behalf of the named Texas agency.",
    },
    {
      stableKey: "product-identification.tx.dev",
      name: "Product identification",
      category: PromptAssetCategory.PRODUCT_IDENTIFICATION,
      productType: null,
      content:
        "Internal development content: ask whether the request is for auto, home, or both without guessing.",
    },
    {
      stableKey: "consent-confirmation.tx.dev",
      name: "Consent confirmation",
      category: PromptAssetCategory.CONSENT_CONFIRMATION,
      productType: null,
      content:
        "Internal development content: request explicit method-specific contact permission and record the answer append-only.",
    },
    {
      stableKey: "auto-intake.tx.dev",
      name: "Texas auto intake",
      category: PromptAssetCategory.AUTO_INTAKE,
      productType: LeadProductType.AUTO,
      content:
        "Internal development content: collect only unresolved Texas auto intake questions in decision-plan order.",
    },
    {
      stableKey: "home-intake.tx.dev",
      name: "Texas home intake",
      category: PromptAssetCategory.HOME_INTAKE,
      productType: LeadProductType.HOME,
      content:
        "Internal development content: collect only unresolved Texas property intake questions in decision-plan order.",
    },
    {
      stableKey: "bundle-discussion.tx.dev",
      name: "Bundle discussion",
      category: PromptAssetCategory.BUNDLE_DISCUSSION,
      productType: LeadProductType.AUTO_HOME,
      content:
        "Internal development content: offer licensed-agency review of auto and home together without pricing or eligibility promises.",
    },
    {
      stableKey: "objection-handling.tx.dev",
      name: "Objection handling",
      category: PromptAssetCategory.OBJECTION_HANDLING,
      productType: null,
      content:
        "Internal development content: acknowledge the concern and offer a callback or licensed-staff review; do not pressure the lead.",
    },
    {
      stableKey: "callback.tx.dev",
      name: "Callback planning",
      category: PromptAssetCategory.CALLBACK,
      productType: null,
      content:
        "Internal development content: confirm the requested Texas local callback time and assigned agency follow-up.",
    },
    {
      stableKey: "transfer-summary.tx.dev",
      name: "Transfer summary",
      category: PromptAssetCategory.TRANSFER_SUMMARY,
      productType: null,
      content:
        "Internal development content: summarize known facts, unresolved answers, consent, and recommended next action for licensed staff.",
    },
    {
      stableKey: "call-closing.tx.dev",
      name: "Call closing",
      category: PromptAssetCategory.CALL_CLOSING,
      productType: null,
      content:
        "Internal development content: restate the next step without claiming that a quote, transfer, or CRM update occurred.",
    },
  ];
  await prisma.promptAsset.createMany({
    data: promptAssets.map((asset) => ({
      agencyId: agency.id,
      stableKey: asset.stableKey,
      name: asset.name,
      version: 1,
      status: PromptAssetStatus.ACTIVE,
      category: asset.category,
      content: asset.content,
      productType: asset.productType,
      texasOnly: true,
      activatedAt: at("2026-07-26T18:00:00.000Z"),
    })),
  });

  const jennifer = await prisma.lead.create({
    data: {
      agencyId: agency.id,
      assignedToId: producer.id,
      explicitProductType: LeadProductType.AUTO_HOME,
      firstName: "Jennifer",
      lastName: "Martinez",
      status: LeadStatus.QUALIFYING,
      source: "Texas website quote request",
      texasCounty: "Dallas",
      notes:
        "Interested in bundling auto and home. Prefers weekday afternoons.",
      lastContactedAt: at("2026-07-24T20:35:00.000Z"),
      nextCallbackAt: at("2026-07-28T19:30:00.000Z"),
      createdAt: at("2026-07-22T16:10:00.000Z"),
      contacts: {
        create: [
          {
            method: ContactMethod.PHONE,
            value: "(214) 555-0136",
            normalizedValue: "2145550136",
            label: "Mobile",
            isPrimary: true,
            verifiedAt: at("2026-07-22T16:15:00.000Z"),
          },
          {
            method: ContactMethod.EMAIL,
            value: "jennifer.martinez@example.test",
            normalizedValue: "jennifer.martinez@example.test",
            label: "Personal",
          },
        ],
      },
      autoIntake: {
        create: {
          completionState: IntakeCompletionState.PARTIAL,
          currentlyInsured: true,
          currentlyInsuredState: AnswerState.KNOWN,
          currentCarrier: "Texas Frontier Mutual",
          currentCarrierState: AnswerState.KNOWN,
          policyExpirationState: AnswerState.UNKNOWN,
          desiredEffectiveDate: at("2026-08-15T00:00:00.000Z"),
          desiredEffectiveState: AnswerState.KNOWN,
          garagingAddressLine1: "1842 Cedar Ridge Drive",
          garagingAddressState: AnswerState.KNOWN,
          garagingCity: "Dallas",
          garagingCityState: AnswerState.KNOWN,
          garagingPostalCode: "75201",
          garagingPostalCodeState: AnswerState.KNOWN,
          coverageNotes: "Comparable limits and roadside assistance requested.",
          drivers: {
            create: {
              firstName: "Jennifer",
              lastName: "Martinez",
              dateOfBirth: at("1988-04-12T00:00:00.000Z"),
              dateOfBirthState: AnswerState.KNOWN,
              licenseState: "TX",
              licenseStateState: AnswerState.KNOWN,
              licenseNumberState: AnswerState.UNKNOWN,
              isPrimary: true,
            },
          },
          vehicles: {
            create: {
              year: 2022,
              yearState: AnswerState.KNOWN,
              make: "Toyota",
              makeState: AnswerState.KNOWN,
              model: "Highlander",
              modelState: AnswerState.KNOWN,
              vinState: AnswerState.SKIPPED,
              ownership: "Financed",
              primaryUse: "Commute",
              annualMileage: 11500,
            },
          },
        },
      },
      homeIntake: {
        create: {
          completionState: IntakeCompletionState.PARTIAL,
          propertyAddressLine1: "1842 Cedar Ridge Drive",
          propertyAddressState: AnswerState.KNOWN,
          propertyCity: "Dallas",
          propertyCityState: AnswerState.KNOWN,
          propertyState: "TX",
          propertyPostalCode: "75201",
          propertyPostalCodeState: AnswerState.KNOWN,
          texasCounty: "Dallas",
          texasCountyState: AnswerState.KNOWN,
          dwellingUse: "Primary residence",
          dwellingUseState: AnswerState.KNOWN,
          yearBuilt: 1998,
          yearBuiltState: AnswerState.KNOWN,
          squareFeetState: AnswerState.UNKNOWN,
          roofYearState: AnswerState.NOT_ASKED,
          currentlyInsured: true,
          currentlyInsuredState: AnswerState.KNOWN,
          currentCarrier: "Texas Frontier Mutual",
          currentCarrierState: AnswerState.KNOWN,
          ownership: "Financed",
          ownershipState: AnswerState.KNOWN,
          constructionType: "Brick veneer",
          constructionTypeState: AnswerState.KNOWN,
          desiredEffectiveDate: at("2026-08-15T00:00:00.000Z"),
          desiredEffectiveState: AnswerState.KNOWN,
          coverageNotes: "Detached two-car garage; roof details still needed.",
        },
      },
      tasks: {
        create: {
          agencyId: agency.id,
          assigneeId: producer.id,
          type: TaskType.CALLBACK,
          status: TaskStatus.OPEN,
          title: "Confirm roof age and policy expiration",
          dueAt: at("2026-07-28T19:30:00.000Z"),
        },
      },
      agencyZoomProfile: {
        create: {
          agencyZoomLeadId: "AZ-TX-10001",
          source: "Texas website quote request",
          vendorName: "Fictional Lone Star Web",
          pipeline: "Personal Lines Bundle",
          stage: "Intake",
          externalStatus: "Active",
          externalAssignee: "Casey Nguyen",
          tags: ["texas", "auto", "home", "bundle"],
          customFields: {
            requestedProducts: ["Auto", "Home"],
            county: "Dallas",
          },
          importedFieldMappings: {
            product: "requestedProducts",
            county: "county",
          },
          importedFilename: "lone-star-bundle-leads-july.csv",
          importedAt: at("2026-07-22T16:09:00.000Z"),
          rawExternalProductType: "Auto and Home",
          originalImportMetadata: {
            batch: "TX-JUL-22",
            sourceSystem: "AgencyZoom export placeholder",
          },
          lastSynchronizedAt: at("2026-07-25T18:00:00.000Z"),
          externalRecordVersion: "az-v17",
        },
      },
    },
    include: { contacts: true },
  });

  await createHistory(
    agency.id,
    jennifer.id,
    owner.id,
    "Jennifer Martinez was created from a Texas website quote request.",
    at("2026-07-22T16:10:00.000Z"),
  );

  const jenniferPhone = jennifer.contacts.find(
    (contact) => contact.method === ContactMethod.PHONE,
  );
  await prisma.consentRecord.createMany({
    data: [
      {
        agencyId: agency.id,
        leadId: jennifer.id,
        contactId: jenniferPhone?.id,
        method: ContactMethod.PHONE,
        status: ConsentStatus.GRANTED,
        actorType: ActorType.HUMAN,
        source: "Website consent checkbox",
        notes: "Lead affirmatively requested a phone call about the quote.",
        capturedAt: at("2026-07-22T16:10:00.000Z"),
        createdByUserId: owner.id,
      },
      {
        agencyId: agency.id,
        leadId: jennifer.id,
        contactId: jenniferPhone?.id,
        method: ContactMethod.SMS,
        status: ConsentStatus.DENIED,
        actorType: ActorType.HUMAN,
        source: "Intake follow-up",
        notes: "Lead declined text messages.",
        capturedAt: at("2026-07-22T16:18:00.000Z"),
        createdByUserId: owner.id,
      },
    ],
  });
  await prisma.timelineEvent.create({
    data: {
      agencyId: agency.id,
      leadId: jennifer.id,
      actorUserId: owner.id,
      actorType: ActorType.HUMAN,
      eventType: TimelineEventType.CONSENT_RECORDED,
      summary: "Phone consent granted; SMS consent denied in separate records.",
      occurredAt: at("2026-07-22T16:18:00.000Z"),
    },
  });

  const leadSeeds = [
    {
      firstName: "Marcus",
      lastName: "Chen",
      status: LeadStatus.NEW,
      city: "Plano",
      county: "Collin",
      areaCode: "972",
      source: "Referral",
      productType: LeadProductType.UNKNOWN,
      consent: ConsentStatus.UNKNOWN,
      assignedToId: owner.id,
      createdAt: "2026-07-25T15:45:00.000Z",
    },
    {
      firstName: "Priya",
      lastName: "Nair",
      status: LeadStatus.QUOTE_READY,
      city: "Austin",
      county: "Travis",
      areaCode: "512",
      source: "Community event",
      productType: LeadProductType.AUTO,
      consent: ConsentStatus.GRANTED,
      assignedToId: producer.id,
      createdAt: "2026-07-23T15:30:00.000Z",
    },
    {
      firstName: "Elena",
      lastName: "Garza",
      status: LeadStatus.QUOTE_READY,
      city: "San Antonio",
      county: "Bexar",
      areaCode: "210",
      source: "Home buyer workshop",
      productType: LeadProductType.HOME,
      consent: ConsentStatus.GRANTED,
      assignedToId: producer.id,
      createdAt: "2026-07-20T18:00:00.000Z",
    },
    {
      firstName: "Noah",
      lastName: "Williams",
      status: LeadStatus.CONTACTED,
      city: "Fort Worth",
      county: "Tarrant",
      areaCode: "817",
      source: "Agent referral",
      productType: LeadProductType.HOME,
      consent: ConsentStatus.DENIED,
      assignedToId: owner.id,
      createdAt: "2026-07-19T14:20:00.000Z",
    },
    {
      firstName: "Aisha",
      lastName: "Robinson",
      status: LeadStatus.NEW,
      city: "Houston",
      county: "Harris",
      areaCode: "713",
      source: "Website",
      productType: LeadProductType.UNKNOWN,
      consent: ConsentStatus.UNKNOWN,
      assignedToId: null,
      createdAt: "2026-07-25T17:10:00.000Z",
    },
    {
      firstName: "Mateo",
      lastName: "Flores",
      status: LeadStatus.QUOTE_READY,
      city: "McAllen",
      county: "Hidalgo",
      areaCode: "956",
      source: "Mortgage partner",
      productType: LeadProductType.HOME,
      consent: ConsentStatus.GRANTED,
      assignedToId: producer.id,
      createdAt: "2026-07-18T16:05:00.000Z",
    },
    {
      firstName: "Grace",
      lastName: "Kim",
      status: LeadStatus.QUALIFYING,
      city: "Frisco",
      county: "Collin",
      areaCode: "469",
      source: "Digital campaign",
      productType: LeadProductType.AUTO,
      consent: ConsentStatus.GRANTED,
      assignedToId: owner.id,
      createdAt: "2026-07-17T21:00:00.000Z",
    },
    {
      firstName: "Daniel",
      lastName: "Reed",
      status: LeadStatus.DO_NOT_CONTACT,
      city: "Waco",
      county: "McLennan",
      areaCode: "254",
      source: "Purchased lead",
      productType: LeadProductType.AUTO,
      consent: ConsentStatus.GRANTED,
      assignedToId: null,
      createdAt: "2026-07-16T19:30:00.000Z",
    },
    {
      firstName: "Sofia",
      lastName: "Patel",
      status: LeadStatus.CONTACTED,
      city: "Sugar Land",
      county: "Fort Bend",
      areaCode: "281",
      source: "Client referral",
      productType: LeadProductType.AUTO_HOME,
      consent: ConsentStatus.GRANTED,
      assignedToId: producer.id,
      createdAt: "2026-07-15T20:15:00.000Z",
    },
    {
      firstName: "Ethan",
      lastName: "Walker",
      status: LeadStatus.NEW,
      city: "Lubbock",
      county: "Lubbock",
      areaCode: "806",
      source: "Website",
      productType: LeadProductType.UNKNOWN,
      consent: ConsentStatus.UNKNOWN,
      assignedToId: owner.id,
      createdAt: "2026-07-25T19:25:00.000Z",
    },
  ] as const;

  const createdLeads = [];
  for (const [index, data] of leadSeeds.entries()) {
    const phone = `(${data.areaCode}) 555-${String(2100 + index).padStart(4, "0")}`;
    const lead = await prisma.lead.create({
      data: {
        agencyId: agency.id,
        assignedToId: data.assignedToId,
        explicitProductType: data.productType,
        firstName: data.firstName,
        lastName: data.lastName,
        status: data.status,
        source: data.source,
        texasCounty: data.county,
        quoteReadyAt:
          data.status === LeadStatus.QUOTE_READY
            ? at("2026-07-25T18:00:00.000Z")
            : null,
        createdAt: at(data.createdAt),
        contacts: {
          create: {
            method: ContactMethod.PHONE,
            value: phone,
            normalizedValue: normalize(ContactMethod.PHONE, phone),
            label: "Mobile",
            isPrimary: true,
          },
        },
        autoIntake:
          data.productType === LeadProductType.AUTO ||
          data.productType === LeadProductType.AUTO_HOME
            ? {
                create: {
                  completionState:
                    data.status === LeadStatus.QUOTE_READY
                      ? IntakeCompletionState.COMPLETE
                      : IntakeCompletionState.PARTIAL,
                  currentlyInsuredState: AnswerState.UNKNOWN,
                  currentCarrierState: AnswerState.NOT_ASKED,
                  policyExpirationState: AnswerState.NOT_ASKED,
                  desiredEffectiveState:
                    data.status === LeadStatus.QUOTE_READY
                      ? AnswerState.KNOWN
                      : AnswerState.NOT_ASKED,
                  desiredEffectiveDate:
                    data.status === LeadStatus.QUOTE_READY
                      ? at("2026-08-20T00:00:00.000Z")
                      : null,
                  garagingAddressState: AnswerState.NOT_ASKED,
                  garagingCity: data.city,
                  garagingCityState: AnswerState.KNOWN,
                  garagingPostalCodeState: AnswerState.NOT_ASKED,
                  drivers: {
                    create: {
                      firstName: data.firstName,
                      lastName: data.lastName,
                      dateOfBirthState: AnswerState.NOT_ASKED,
                      licenseState: "TX",
                      licenseStateState: AnswerState.KNOWN,
                      licenseNumberState: AnswerState.NOT_ASKED,
                      isPrimary: true,
                    },
                  },
                  vehicles: {
                    create: {
                      year:
                        data.status === LeadStatus.QUOTE_READY ? 2024 : null,
                      yearState:
                        data.status === LeadStatus.QUOTE_READY
                          ? AnswerState.KNOWN
                          : AnswerState.NOT_ASKED,
                      make:
                        data.status === LeadStatus.QUOTE_READY ? "Ford" : null,
                      makeState:
                        data.status === LeadStatus.QUOTE_READY
                          ? AnswerState.KNOWN
                          : AnswerState.NOT_ASKED,
                      model:
                        data.status === LeadStatus.QUOTE_READY
                          ? "Explorer"
                          : null,
                      modelState:
                        data.status === LeadStatus.QUOTE_READY
                          ? AnswerState.KNOWN
                          : AnswerState.NOT_ASKED,
                      vinState: AnswerState.NOT_ASKED,
                      ownership:
                        data.status === LeadStatus.QUOTE_READY
                          ? "Financed"
                          : null,
                    },
                  },
                },
              }
            : undefined,
        homeIntake:
          data.productType === LeadProductType.HOME ||
          data.productType === LeadProductType.AUTO_HOME
            ? {
                create: {
                  completionState:
                    data.status === LeadStatus.QUOTE_READY
                      ? IntakeCompletionState.COMPLETE
                      : IntakeCompletionState.PARTIAL,
                  propertyAddressLine1:
                    data.status === LeadStatus.QUOTE_READY
                      ? `${310 + index} Bluebonnet Lane`
                      : null,
                  propertyAddressState:
                    data.status === LeadStatus.QUOTE_READY
                      ? AnswerState.KNOWN
                      : AnswerState.SKIPPED,
                  propertyCity: data.city,
                  propertyCityState: AnswerState.KNOWN,
                  propertyState: "TX",
                  propertyPostalCode:
                    data.status === LeadStatus.QUOTE_READY ? "78205" : null,
                  propertyPostalCodeState:
                    data.status === LeadStatus.QUOTE_READY
                      ? AnswerState.KNOWN
                      : AnswerState.NOT_ASKED,
                  texasCounty: data.county,
                  texasCountyState: AnswerState.KNOWN,
                  dwellingUse: "Primary residence",
                  dwellingUseState: AnswerState.KNOWN,
                  ownership:
                    data.status === LeadStatus.QUOTE_READY ? "Owned" : null,
                  ownershipState:
                    data.status === LeadStatus.QUOTE_READY
                      ? AnswerState.KNOWN
                      : AnswerState.NOT_ASKED,
                  constructionType:
                    data.status === LeadStatus.QUOTE_READY
                      ? "Brick veneer"
                      : null,
                  constructionTypeState:
                    data.status === LeadStatus.QUOTE_READY
                      ? AnswerState.KNOWN
                      : AnswerState.NOT_ASKED,
                  yearBuilt:
                    data.status === LeadStatus.QUOTE_READY ? 2008 : null,
                  yearBuiltState:
                    data.status === LeadStatus.QUOTE_READY
                      ? AnswerState.KNOWN
                      : AnswerState.UNKNOWN,
                  squareFeet:
                    data.status === LeadStatus.QUOTE_READY ? 2100 : null,
                  squareFeetState:
                    data.status === LeadStatus.QUOTE_READY
                      ? AnswerState.KNOWN
                      : AnswerState.NOT_ASKED,
                  roofYear:
                    data.status === LeadStatus.QUOTE_READY ? 2021 : null,
                  roofYearState:
                    data.status === LeadStatus.QUOTE_READY
                      ? AnswerState.KNOWN
                      : AnswerState.NOT_ASKED,
                  currentlyInsured:
                    data.status === LeadStatus.QUOTE_READY ? true : null,
                  currentlyInsuredState:
                    data.status === LeadStatus.QUOTE_READY
                      ? AnswerState.KNOWN
                      : AnswerState.UNKNOWN,
                  currentCarrier:
                    data.status === LeadStatus.QUOTE_READY
                      ? "Fictional Texas Mutual"
                      : null,
                  currentCarrierState:
                    data.status === LeadStatus.QUOTE_READY
                      ? AnswerState.KNOWN
                      : AnswerState.NOT_ASKED,
                  desiredEffectiveDate:
                    data.status === LeadStatus.QUOTE_READY
                      ? at("2026-08-20T00:00:00.000Z")
                      : null,
                  desiredEffectiveState:
                    data.status === LeadStatus.QUOTE_READY
                      ? AnswerState.KNOWN
                      : AnswerState.NOT_ASKED,
                },
              }
            : undefined,
        agencyZoomProfile:
          index === 0
            ? undefined
            : {
                create: {
                  agencyZoomLeadId: `AZ-TX-${11000 + index}`,
                  source: data.source,
                  vendorName: `Fictional ${data.source} source`,
                  pipeline:
                    data.productType === LeadProductType.AUTO
                      ? "Texas Auto"
                      : data.productType === LeadProductType.HOME
                        ? "Texas Home"
                        : data.productType === LeadProductType.AUTO_HOME
                          ? "Personal Lines Bundle"
                          : "Unclassified",
                  stage:
                    data.status === LeadStatus.QUOTE_READY
                      ? "Quote Ready"
                      : "New Intake",
                  externalStatus: data.status,
                  tags:
                    index === 9
                      ? ["new-import"]
                      : [
                          data.productType.toLowerCase().replace("_", "-"),
                          "texas",
                        ],
                  importedFilename:
                    index === 9
                      ? "auto-leads-july.csv"
                      : `texas-leads-${index + 1}.csv`,
                  importedAt: at(data.createdAt),
                  rawExternalProductType:
                    index === 6
                      ? "Home"
                      : data.productType === LeadProductType.UNKNOWN
                        ? null
                        : data.productType.replace("_", " and "),
                  originalImportMetadata: {
                    batch: `TX-SEED-${index + 1}`,
                    fictional: true,
                  },
                  lastSynchronizedAt: at("2026-07-25T18:00:00.000Z"),
                  externalRecordVersion: `seed-v${index + 1}`,
                },
              },
      },
      include: { contacts: true },
    });
    createdLeads.push(lead);
    await prisma.consentRecord.create({
      data: {
        agencyId: agency.id,
        leadId: lead.id,
        contactId: lead.contacts[0]?.id,
        method: ContactMethod.PHONE,
        status: data.consent,
        actorType: ActorType.HUMAN,
        source: data.source,
        notes:
          data.consent === ConsentStatus.UNKNOWN
            ? "Consent was not supplied; do not infer it from the phone number."
            : `Phone consent recorded as ${data.consent.toLowerCase()}.`,
        capturedAt: at(data.createdAt),
        createdByUserId: owner.id,
      },
    });
    await createHistory(
      agency.id,
      lead.id,
      owner.id,
      `${data.firstName} ${data.lastName} was created from ${data.source}.`,
      at(data.createdAt),
    );
  }

  const priya = createdLeads[1];
  const daniel = createdLeads[7];
  if (priya) {
    await prisma.task.create({
      data: {
        agencyId: agency.id,
        leadId: priya.id,
        assigneeId: producer.id,
        type: TaskType.FOLLOW_UP,
        title: "Prepare appointment notes",
        dueAt: at("2026-07-27T15:00:00.000Z"),
      },
    });
  }
  if (daniel) {
    await prisma.consentRecord.create({
      data: {
        agencyId: agency.id,
        leadId: daniel.id,
        method: ContactMethod.PHONE,
        status: ConsentStatus.REVOKED,
        actorType: ActorType.HUMAN,
        source: "Original web form",
        capturedAt: at("2026-07-17T14:00:00.000Z"),
        createdByUserId: owner.id,
      },
    });
    await prisma.timelineEvent.create({
      data: {
        agencyId: agency.id,
        leadId: daniel.id,
        actorUserId: owner.id,
        actorType: ActorType.HUMAN,
        eventType: TimelineEventType.CONSENT_REVOKED,
        summary: "Phone consent revoked; earlier grant remains in history.",
        occurredAt: at("2026-07-17T14:00:00.000Z"),
      },
    });
  }

  const sampleCall = await prisma.call.create({
    data: {
      agencyId: agency.id,
      leadId: jennifer.id,
      initiatedByUserId: owner.id,
      externalCallId: "fictional-texas-call-jm-001",
      direction: CallDirection.OUTBOUND,
      status: CallStatus.COMPLETED,
      outcome: CallOutcome.QUALIFIED,
      actorType: ActorType.AI,
      startedAt: at("2026-07-24T20:28:00.000Z"),
      answeredAt: at("2026-07-24T20:28:14.000Z"),
      endedAt: at("2026-07-24T20:35:00.000Z"),
      durationSeconds: 406,
      crmSyncStatus: SyncStatus.NOT_REQUESTED,
      summary: "Fictional history only. No external call was placed.",
      events: {
        create: [
          {
            type: CallEventType.CREATED,
            actorType: ActorType.SYSTEM,
            occurredAt: at("2026-07-24T20:28:00.000Z"),
          },
          {
            type: CallEventType.AI_JOINED,
            actorType: ActorType.AI,
            occurredAt: at("2026-07-24T20:28:15.000Z"),
            metadata: {
              assistantIdentity: "Ava by FICOS",
              disclosure:
                "AI assistant calling on behalf of Lone Star Shield Insurance",
            },
          },
          {
            type: CallEventType.COMPLETED,
            actorType: ActorType.SYSTEM,
            occurredAt: at("2026-07-24T20:35:00.000Z"),
          },
        ],
      },
      transcriptEntries: {
        create: [
          {
            speaker: TranscriptSpeaker.ASSISTANT,
            sequence: 1,
            content:
              "Hello, this is Ava by FICOS, an AI assistant calling on behalf of Lone Star Shield Insurance.",
          },
          {
            speaker: TranscriptSpeaker.LEAD,
            sequence: 2,
            content: "Hi, yes, I submitted the quote request.",
          },
        ],
      },
    },
  });

  await prisma.auditEvent.create({
    data: {
      agencyId: agency.id,
      leadId: jennifer.id,
      actorType: ActorType.AI,
      eventType: AuditEventType.CALL_RECORDED,
      entityType: "Call",
      entityId: sampleCall.id,
      summary: "Fictional demonstration call history recorded.",
      metadata: { externalCallPlaced: false },
      occurredAt: at("2026-07-24T20:35:00.000Z"),
    },
  });

  const otherLead = await prisma.lead.create({
    data: {
      agencyId: otherAgency.id,
      assignedToId: otherAgencyOwner.id,
      firstName: "Owen",
      lastName: "Brooks",
      status: LeadStatus.CONTACTED,
      source: "Hill Country landing page",
      texasCounty: "Hays",
      contacts: {
        create: {
          method: ContactMethod.PHONE,
          value: "(512) 555-0159",
          normalizedValue: "5125550159",
          isPrimary: true,
        },
      },
    },
  });
  await createHistory(
    otherAgency.id,
    otherLead.id,
    otherAgencyOwner.id,
    "Owen Brooks was created for Hill Country Risk Partners.",
    at("2026-07-24T16:05:00.000Z"),
  );

  await restoreImmutableTriggers();

  const context = { userId: owner.id, agencyId: agency.id };
  const [jenniferPlan, , , elenaPlan] = await Promise.all([
    generateAndSaveDecisionPlan(prisma, context, jennifer.id),
    generateAndSaveDecisionPlan(prisma, context, createdLeads[0]!.id),
    generateAndSaveDecisionPlan(prisma, context, createdLeads[1]!.id),
    generateAndSaveDecisionPlan(prisma, context, createdLeads[2]!.id),
  ]);

  const workflow = await prisma.conversationWorkflow.create({
    data: {
      agencyId: agency.id,
      leadId: jennifer.id,
      decisionPlanId: jenniferPlan.plan.id,
      currentState: ConversationState.CONSENT_REVIEW,
      status: ConversationWorkflowStatus.OPEN,
      version: 5,
      createdByUserId: owner.id,
      startedAt: at("2026-07-26T19:00:00.000Z"),
    },
  });
  const workflowTransitions = [
    [
      ConversationState.NEW,
      ConversationState.AWAITING_CONTACT,
      "Conversation preparation was recorded.",
      "2026-07-26T19:01:00.000Z",
    ],
    [
      ConversationState.AWAITING_CONTACT,
      ConversationState.GREETING,
      "Greeting stage was recorded for the local development workflow.",
      "2026-07-26T19:02:00.000Z",
    ],
    [
      ConversationState.GREETING,
      ConversationState.PRODUCT_CONFIRMATION,
      "The requested products were ready for confirmation.",
      "2026-07-26T19:03:00.000Z",
    ],
    [
      ConversationState.PRODUCT_CONFIRMATION,
      ConversationState.CONSENT_REVIEW,
      "Method-specific consent review was required.",
      "2026-07-26T19:04:00.000Z",
    ],
  ] as const;
  await prisma.conversationStateTransition.createMany({
    data: workflowTransitions.map(
      ([fromState, toState, reason, occurredAt]) => ({
        agencyId: agency.id,
        leadId: jennifer.id,
        workflowId: workflow.id,
        fromState,
        toState,
        ruleKey: `conversation.${fromState.toLowerCase()}.${toState.toLowerCase()}`,
        ruleVersion: 1,
        reason,
        actorUserId: owner.id,
        metadata: {
          seededDevelopmentRecord: true,
          liveConversationOccurred: false,
        },
        occurredAt: at(occurredAt),
      }),
    ),
  });

  await prisma.conversationMemoryEntry.createMany({
    data: [
      {
        agencyId: agency.id,
        leadId: jennifer.id,
        workflowId: workflow.id,
        category: ConversationMemoryCategory.CUSTOMER_PREFERENCE,
        summary: "Weekday afternoon follow-up preferred.",
        details: {
          preference: "weekday afternoons",
          confirmedDuringLiveConversation: false,
        },
        source: "Existing lead notes",
        capturedByUserId: owner.id,
        occurredAt: at("2026-07-26T19:05:00.000Z"),
      },
      {
        agencyId: agency.id,
        leadId: jennifer.id,
        workflowId: workflow.id,
        category: ConversationMemoryCategory.CALLBACK_REQUEST,
        summary: "Development callback is scheduled for July 28.",
        details: {
          requestedAt: "2026-07-28T19:30:00.000Z",
          externalCallScheduled: false,
        },
        source: "Lead callback field",
        capturedByUserId: owner.id,
        occurredAt: at("2026-07-26T19:06:00.000Z"),
      },
      {
        agencyId: agency.id,
        leadId: jennifer.id,
        workflowId: workflow.id,
        category: ConversationMemoryCategory.UNRESOLVED_QUESTION,
        summary: "Roof year remains unresolved.",
        details: {
          questionKey: "home.roof_year",
          answerState: "NOT_ASKED",
        },
        source: "Latest deterministic decision plan",
        capturedByUserId: owner.id,
        occurredAt: at("2026-07-26T19:07:00.000Z"),
      },
    ],
  });

  const callPlanApproval = await prisma.approvalRequest.create({
    data: {
      agencyId: agency.id,
      leadId: elenaPlan.plan.leadId,
      decisionPlanId: elenaPlan.plan.id,
      type: ApprovalRequestType.CALL_PLAN,
      status: ApprovalRequestStatus.PENDING,
      reason: "Licensed staff review requested before any future contact.",
      requestedByUserId: owner.id,
      createdAt: at("2026-07-26T19:10:00.000Z"),
    },
  });
  const plannedCommand = jenniferPlan.plan.plannedAgencyZoomCommands.find(
    (command) =>
      command.commandType === AgencyZoomCommandType.CREATE_AGENCY_ZOOM_TASK,
  );
  if (!plannedCommand) {
    throw new Error(
      "Expected Jennifer's decision plan to include a planned AgencyZoom task.",
    );
  }
  const commandApproval = await prisma.approvalRequest.create({
    data: {
      agencyId: agency.id,
      leadId: jennifer.id,
      decisionPlanId: jenniferPlan.plan.id,
      plannedAgencyZoomCommandId: plannedCommand.id,
      workflowId: workflow.id,
      type: ApprovalRequestType.AGENCY_ZOOM_COMMAND_EXECUTION,
      status: ApprovalRequestStatus.PENDING,
      reason:
        "Human approval is required before this local command could become executable.",
      requestedByUserId: owner.id,
      createdAt: at("2026-07-26T19:11:00.000Z"),
    },
  });
  const seededQueueItem = await prisma.agencyZoomExecutionQueueItem.create({
    data: {
      agencyId: agency.id,
      leadId: jennifer.id,
      plannedCommandId: plannedCommand.id,
      approvalRequestId: commandApproval.id,
      status: ExecutionQueueStatus.QUEUED,
      payload: {
        commandType: plannedCommand.commandType,
        currentKnownValues: plannedCommand.currentKnownValues,
        requiredInputs: plannedCommand.requiredInputs,
        externalRequestSent: false,
      },
      idempotencyKey: `${plannedCommand.idempotencyBasis}:approval:${commandApproval.id}`,
    },
  });

  const seededHandoff = await prisma.licensedAgentHandoff.create({
    data: {
      agencyId: agency.id,
      leadId: jennifer.id,
      decisionPlanId: jenniferPlan.plan.id,
      workflowId: workflow.id,
      reason: "Licensed review of the bundled intake is requested.",
      urgency: HandoffUrgency.PRIORITY,
      summary:
        "Review the deterministic bundle plan, unresolved roof year, and policy expiration before follow-up.",
      completedIntake: {
        auto: "PARTIAL",
        home: "PARTIAL",
      },
      missingInformation: jenniferPlan.output.missingInformation,
      customerPreferences: {
        followUpWindow: "weekday afternoons",
      },
      plannedAgencyZoomActions: jenniferPlan.plan.plannedAgencyZoomCommands.map(
        (command) => ({
          id: command.id,
          type: command.commandType,
          lifecycleState: PlannedCommandLifecycle.RECOMMENDED,
          executed: false,
        }),
      ),
      status: HandoffStatus.PREPARED,
      assignedToUserId: producer.id,
      createdByUserId: owner.id,
      createdAt: at("2026-07-26T19:12:00.000Z"),
    },
  });

  await prisma.agencyZoomExecutionQueueItem.update({
    where: { id: seededQueueItem.id },
    data: {
      validationResult: {
        valid: true,
        missingRequiredValues: [],
        externalExecutionAvailable: false,
      },
      reviewedByUserId: queueOperator.id,
      reviewedAt: at("2026-07-27T18:05:00.000Z"),
    },
  });
  await prisma.queueOperatorEvent.create({
    data: {
      agencyId: agency.id,
      queueItemId: seededQueueItem.id,
      action: "REVIEW",
      fromStatus: ExecutionQueueStatus.QUEUED,
      toStatus: ExecutionQueueStatus.QUEUED,
      actorUserId: queueOperator.id,
      reason: "Payload and validation inspected in the local queue.",
      validation: {
        valid: true,
        externalExecutionAvailable: false,
      },
      metadata: {
        simulatedOnly: true,
        externalRequestSent: false,
      },
      occurredAt: at("2026-07-27T18:05:00.000Z"),
    },
  });

  await prisma.handoffDispositionEvent.create({
    data: {
      agencyId: agency.id,
      handoffId: seededHandoff.id,
      fromStatus: HandoffStatus.PREPARED,
      toStatus: HandoffStatus.DIALING_AGENCY,
      actorUserId: producer.id,
      reason: "Simulated disposition progression for operator review.",
      attemptedDestination: "(214) 555-0142",
      metadata: {
        simulated: true,
        liveTransferPerformed: false,
      },
      occurredAt: at("2026-07-27T18:10:00.000Z"),
    },
  });
  await prisma.licensedAgentHandoff.update({
    where: { id: seededHandoff.id },
    data: {
      status: HandoffStatus.DIALING_AGENCY,
      attemptedDestination: "(214) 555-0142",
    },
  });

  const failedTransferCallback = await prisma.callbackRecord.create({
    data: {
      agencyId: agency.id,
      leadId: elenaPlan.plan.leadId,
      workflowId: null,
      status: CallbackStatus.ASSIGNED,
      customerRequestedAt: at("2026-07-28T20:30:00.000Z"),
      timezone: "America/Chicago",
      reason: "Agency did not answer the simulated transfer within 15 seconds.",
      assignedToUserId: producer.id,
      preferredCommunicationMethod: ContactMethod.PHONE,
      notes:
        "Recoverable local simulation; no customer call or external notification occurred.",
      agencyZoomCommandReferences: [
        {
          commandType: "CREATE_AGENCY_ZOOM_TASK",
          lifecycle: "RECOMMENDED",
          executed: false,
        },
      ],
      createdByUserId: producer.id,
      statusEvents: {
        create: {
          agencyId: agency.id,
          fromStatus: CallbackStatus.REQUESTED,
          toStatus: CallbackStatus.ASSIGNED,
          actorUserId: producer.id,
          reason: "Callback assigned after simulated no-answer transfer.",
          occurredAt: at("2026-07-27T18:16:00.000Z"),
        },
      },
    },
  });
  await prisma.licensedAgentHandoff.create({
    data: {
      agencyId: agency.id,
      leadId: elenaPlan.plan.leadId,
      decisionPlanId: elenaPlan.plan.id,
      reason: "Simulated agency no-answer transfer.",
      urgency: HandoffUrgency.PRIORITY,
      summary:
        "Auto quote lead requested a licensed producer; simulated agency destination did not answer.",
      completedIntake: { auto: "PARTIAL" },
      missingInformation: elenaPlan.output.missingInformation,
      customerPreferences: { callbackConfirmed: true },
      plannedAgencyZoomActions: [
        {
          commandType: "CREATE_AGENCY_ZOOM_TASK",
          lifecycle: "RECOMMENDED",
          executed: false,
        },
      ],
      status: HandoffStatus.CALLBACK_REQUIRED,
      attemptedDestination: "(214) 555-0142",
      customerStatus: "Waiting for callback",
      failureReason: "No agency representative answered within 15 seconds.",
      retryEligible: true,
      callbackId: failedTransferCallback.id,
      assignedToUserId: producer.id,
      createdByUserId: producer.id,
      createdAt: at("2026-07-27T18:15:00.000Z"),
    },
  });

  await prisma.structuredCrmNote.createMany({
    data: [
      {
        agencyId: agency.id,
        leadId: jennifer.id,
        workflowId: workflow.id,
        category: StructuredNoteCategory.BUNDLE_OPPORTUNITY,
        structuredFields: {
          products: ["AUTO", "HOME"],
          source: "deterministic decision plan",
        },
        summary: "Auto and home bundle opportunity identified.",
        confidence: NoteConfidence.HIGH,
        customerConfirmed: false,
        agencyVisible: true,
        agencyZoomCommandMapping: {
          commandType: "ADD_AGENCY_ZOOM_NOTE",
          lifecycle: "RECOMMENDED",
          executed: false,
        },
        creatorType: ActorType.SYSTEM,
        createdAt: at("2026-07-27T18:20:00.000Z"),
      },
      {
        agencyId: agency.id,
        leadId: elenaPlan.plan.leadId,
        category: StructuredNoteCategory.CALLBACK_REQUEST,
        structuredFields: {
          requestedAt: "2026-07-28T15:30:00-05:00",
          timezone: "America/Chicago",
        },
        summary: "Callback requested after simulated transfer timeout.",
        confidence: NoteConfidence.HIGH,
        customerConfirmed: true,
        agencyVisible: true,
        agencyZoomCommandMapping: {
          commandType: "CREATE_AGENCY_ZOOM_TASK",
          lifecycle: "RECOMMENDED",
          executed: false,
        },
        creatorType: ActorType.SYSTEM,
        createdAt: at("2026-07-27T18:21:00.000Z"),
      },
    ],
  });

  const retentionPolicies = await Promise.all(
    [
      [
        "retention.calls",
        "Call",
        DataClassification.CUSTOMER_PERSONAL_INFORMATION,
        365,
      ],
      [
        "retention.transcripts",
        "TranscriptEntry",
        DataClassification.TRANSCRIPT,
        180,
      ],
      [
        "retention.memory",
        "ConversationMemoryEntry",
        DataClassification.SENSITIVE_INSURANCE_INFORMATION,
        365,
      ],
      [
        "retention.callbacks",
        "CallbackRecord",
        DataClassification.CUSTOMER_PERSONAL_INFORMATION,
        365,
      ],
      [
        "retention.handoffs",
        "LicensedAgentHandoff",
        DataClassification.SENSITIVE_INSURANCE_INFORMATION,
        365,
      ],
      ["retention.audit", "AuditEvent", DataClassification.AUDIT_RECORD, 2555],
      [
        "retention.provider-events",
        "ProviderEvent",
        DataClassification.CONFIDENTIAL,
        365,
      ],
      [
        "retention.crm-payloads",
        "AgencyZoomExecutionQueueItem",
        DataClassification.SENSITIVE_INSURANCE_INFORMATION,
        365,
      ],
    ].map(async ([stableKey, recordType, classification, retentionDays]) =>
      prisma.retentionPolicy.create({
        data: {
          agencyId: agency.id,
          stableKey: stableKey as string,
          version: 1,
          recordType: recordType as string,
          classification: classification as DataClassification,
          retentionDays: retentionDays as number,
          description:
            "Development retention metadata for eligibility preview only; automatic deletion is disabled.",
        },
      }),
    ),
  );
  const callbackRetention = retentionPolicies.find(
    (policy) => policy.stableKey === "retention.callbacks",
  )!;
  await prisma.retentionMetadata.create({
    data: {
      agencyId: agency.id,
      entityType: "CallbackRecord",
      entityId: failedTransferCallback.id,
      classification: DataClassification.CUSTOMER_PERSONAL_INFORMATION,
      retentionPolicyKey: callbackRetention.stableKey,
      retentionStartDate: at("2026-07-27T18:16:00.000Z"),
      scheduledDeletionDate: at("2027-07-27T18:16:00.000Z"),
      legalHold: false,
      deletionStatus: RetentionDeletionStatus.NOT_ELIGIBLE,
      redactionStatus: RetentionRedactionStatus.NOT_REQUIRED,
    },
  });

  const simulationPolicySet = Object.fromEntries(
    activePolicies.map((policy) => [
      policy.stableKey,
      policy.configuration as Record<string, unknown>,
    ]),
  );
  const simulationReports =
    await runDeterministicSimulations(simulationPolicySet);
  const simulationRun = await prisma.simulationRun.create({
    data: {
      agencyId: agency.id,
      status: SimulationRunStatus.COMPLETED,
      label: "Milestone 5 approved-policy regression",
      policySnapshot: json(simulationPolicySet),
      startedAt: at("2026-07-27T18:30:00.000Z"),
      completedAt: at("2026-07-27T18:31:00.000Z"),
      createdByUserId: queueOperator.id,
    },
  });
  for (const [index, report] of simulationReports.entries()) {
    const session = await prisma.simulatedProviderSession.create({
      data: {
        agencyId: agency.id,
        leadId: index < 12 ? jennifer.id : null,
        simulationRunId: simulationRun.id,
        scenarioKey: report.scenarioKey,
        scenarioName: report.scenarioName,
        status: report.passed
          ? SimulationScenarioStatus.PASSED
          : SimulationScenarioStatus.FAILED,
        report: json(report),
        artifacts: json(report.artifacts),
        externalCallsMade: false,
        externalCrmWrites: false,
        aiModelContacted: false,
        startedAt: at(
          `2026-07-27T18:30:${String(index).padStart(2, "0")}.000Z`,
        ),
        completedAt: at(
          `2026-07-27T18:30:${String(index).padStart(2, "0")}.500Z`,
        ),
      },
    });
    for (const [eventIndex, event] of report.providerEvents.entries()) {
      await prisma.providerEvent.create({
        data: {
          agencyId: agency.id,
          simulationSessionId: session.id,
          providerKind: ProviderKind[event.provider],
          externalEventId: `SIM-${index}-${eventIndex}`,
          eventType: event.eventType,
          status: event.duplicateIgnored
            ? ProviderEventStatus.DUPLICATE_IGNORED
            : ProviderEventStatus.ACCEPTED,
          retryClassification:
            ProviderRetryClassification[
              event.retryClassification as keyof typeof ProviderRetryClassification
            ] ?? ProviderRetryClassification.OPERATOR_REVIEW,
          payload: {
            simulated: true,
            externalProviderContacted: false,
          },
          idempotencyKey: `${simulationRun.id}:${event.idempotencyKey}:${eventIndex}`,
          occurredAt: at("2026-07-27T18:30:30.000Z"),
        },
      });
    }
  }

  await restoreImmutableTriggers();

  await prisma.timelineEvent.createMany({
    data: [
      {
        agencyId: agency.id,
        leadId: jennifer.id,
        actorUserId: owner.id,
        actorType: ActorType.HUMAN,
        eventType: TimelineEventType.CONVERSATION_WORKFLOW_CREATED,
        summary:
          "Local conversation workflow created; no live conversation occurred.",
        occurredAt: at("2026-07-26T19:00:00.000Z"),
      },
      {
        agencyId: agency.id,
        leadId: elenaPlan.plan.leadId,
        actorUserId: owner.id,
        actorType: ActorType.HUMAN,
        eventType: TimelineEventType.APPROVAL_REQUESTED,
        summary: "Call-plan approval requested.",
        metadata: { approvalRequestId: callPlanApproval.id },
        occurredAt: at("2026-07-26T19:10:00.000Z"),
      },
      {
        agencyId: agency.id,
        leadId: jennifer.id,
        actorUserId: owner.id,
        actorType: ActorType.HUMAN,
        eventType: TimelineEventType.HANDOFF_CREATED,
        summary:
          "Structured licensed-agent handoff created; no transfer occurred.",
        occurredAt: at("2026-07-26T19:12:00.000Z"),
      },
    ],
  });

  console.log(
    "Seeded 7 development users, 2 isolated Texas agencies, explicit permissions, approved Ava policies, 12 objection types, operational callbacks and handoffs, local queue review, 15 deterministic simulations, provider events, retention metadata, and all Milestone 1–4 foundation data. No external provider was contacted.",
  );
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error: unknown) => {
    console.error(error);
    await restoreImmutableTriggers().catch(() => undefined);
    await prisma.$disconnect();
    process.exit(1);
  });
