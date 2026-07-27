import "dotenv/config";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import {
  ActorType,
  ApprovalRequestStatus,
  ApprovalRequestType,
  AvaPolicyCategory,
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
  PlannedCommandLifecycle,
  PromptAssetCategory,
  PromptAssetStatus,
  PrismaClient,
  SyncStatus,
  TaskStatus,
  TaskType,
  TimelineEventType,
  TranscriptSpeaker,
} from "../src/generated/prisma/client";
import { generateAndSaveDecisionPlan } from "../src/lib/commands/decision-plan-service";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required to seed the database.");
}

const prisma = new PrismaClient({
  adapter: new PrismaBetterSqlite3({ url: databaseUrl }),
});

const at = (value: string) => new Date(value);

async function dropImmutableTriggers() {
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
}

async function clearDatabase() {
  await dropImmutableTriggers();
  await prisma.$transaction([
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
    prisma.agencyMembership.deleteMany(),
    prisma.agency.deleteMany(),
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
  await clearDatabase();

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
  const otherAgencyOwner = await prisma.user.create({
    data: {
      email: "taylor.owner@ficos.example",
      name: "Taylor Brooks",
    },
  });

  const agency = await prisma.agency.create({
    data: {
      name: "Lone Star Shield Insurance",
      slug: "summit-shield",
      phone: "(214) 555-0142",
      timezone: "America/Chicago",
      memberships: {
        create: [
          { userId: owner.id, role: AgencyRole.OWNER },
          { userId: producer.id, role: AgencyRole.MEMBER },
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

  await prisma.avaPolicy.create({
    data: {
      agencyId: agency.id,
      stableKey: "ava.identity.core",
      version: 1,
      category: AvaPolicyCategory.IDENTITY,
      enabled: true,
      effectiveDate: at("2026-07-26T18:00:00.000Z"),
      description:
        "Established Ava identity constraints from the FICOS product requirements.",
      configuration: {
        assistantName: "Ava by FICOS",
        isArtificialIntelligence: true,
        mayClaimHuman: false,
        agencyRelationshipDisclosureRequired: true,
      },
      status: OperatingPolicyStatus.ACTIVE,
    },
  });

  const unconfiguredPolicyCategories = [
    AvaPolicyCategory.GREETING_STRATEGY,
    AvaPolicyCategory.CONVERSATION_POLICY,
    AvaPolicyCategory.ESCALATION_POLICY,
    AvaPolicyCategory.TRANSFER_POLICY,
    AvaPolicyCategory.CALLBACK_POLICY,
    AvaPolicyCategory.OBJECTION_POLICY,
    AvaPolicyCategory.COMPLIANCE_POLICY,
    AvaPolicyCategory.CONVERSATION_GOAL,
    AvaPolicyCategory.SUCCESS_METRIC,
  ];
  await prisma.avaPolicy.createMany({
    data: unconfiguredPolicyCategories.map((category) => ({
      agencyId: agency.id,
      stableKey: `ava.${category.toLowerCase()}.unconfigured`,
      version: 1,
      category,
      enabled: false,
      description:
        "Intentionally unconfigured Milestone 4 placeholder. No behavior rule is defined.",
      configuration: {
        configured: false,
        placeholderOnly: true,
      },
      status: OperatingPolicyStatus.DRAFT,
    })),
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
  await prisma.agencyZoomExecutionQueueItem.create({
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

  await prisma.licensedAgentHandoff.create({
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
      status: HandoffStatus.WAITING,
      assignedToUserId: producer.id,
      createdByUserId: owner.id,
      createdAt: at("2026-07-26T19:12:00.000Z"),
    },
  });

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
    "Seeded 3 users, 2 isolated Texas agencies, 12 leads, 4 deterministic plans, 10 prompt assets, 10 Ava policy records (only identity active), technical transition rules, a local workflow, append-only memory, 2 pending approvals, a local-only AgencyZoom queue item, a structured handoff, and immutable audit/timeline history.",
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
