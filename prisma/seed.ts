import "dotenv/config";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import {
  ActorType,
  AgencyRole,
  AuditEventType,
  CallDirection,
  CallEventType,
  CallOutcome,
  CallStatus,
  ConsentStatus,
  ContactMethod,
  IntakeCompletionState,
  LeadStatus,
  PrismaClient,
  SyncStatus,
  TranscriptSpeaker,
} from "../src/generated/prisma/client";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required to seed the database.");
}

const prisma = new PrismaClient({
  adapter: new PrismaBetterSqlite3({ url: databaseUrl }),
});

const at = (value: string) => new Date(value);

async function clearDatabase() {
  await prisma.$transaction([
    prisma.transcriptEntry.deleteMany(),
    prisma.callEvent.deleteMany(),
    prisma.call.deleteMany(),
    prisma.consentRecord.deleteMany(),
    prisma.driver.deleteMany(),
    prisma.vehicle.deleteMany(),
    prisma.autoIntake.deleteMany(),
    prisma.homeIntake.deleteMany(),
    prisma.auditEvent.deleteMany(),
    prisma.idempotencyRecord.deleteMany(),
    prisma.leadContact.deleteMany(),
    prisma.lead.deleteMany(),
    prisma.agencyMembership.deleteMany(),
    prisma.agency.deleteMany(),
    prisma.user.deleteMany(),
  ]);
}

async function main() {
  await clearDatabase();

  const user = await prisma.user.create({
    data: {
      email: "dev.owner@ficos.example",
      name: "Morgan Lee",
    },
  });

  const summit = await prisma.agency.create({
    data: {
      name: "Summit Shield Insurance",
      slug: "summit-shield",
      phone: "(303) 555-0142",
      timezone: "America/Denver",
      memberships: {
        create: {
          userId: user.id,
          role: AgencyRole.OWNER,
        },
      },
    },
  });

  const redPine = await prisma.agency.create({
    data: {
      name: "Red Pine Risk Partners",
      slug: "red-pine-risk",
      phone: "(970) 555-0178",
      timezone: "America/Denver",
      memberships: {
        create: {
          userId: user.id,
          role: AgencyRole.ADMIN,
        },
      },
    },
  });

  const jennifer = await prisma.lead.create({
    data: {
      agencyId: summit.id,
      assignedToId: user.id,
      firstName: "Jennifer",
      lastName: "Martinez",
      status: LeadStatus.QUALIFYING,
      source: "Website quote request",
      notes:
        "Interested in bundling auto and home. Prefers weekday afternoons.",
      lastContactedAt: at("2026-07-24T20:35:00.000Z"),
      createdAt: at("2026-07-22T16:10:00.000Z"),
      contacts: {
        create: [
          {
            method: ContactMethod.PHONE,
            value: "(720) 555-0136",
            label: "Mobile",
            isPrimary: true,
            verifiedAt: at("2026-07-22T16:15:00.000Z"),
          },
          {
            method: ContactMethod.EMAIL,
            value: "jennifer.martinez@example.test",
            label: "Personal",
            isPrimary: false,
          },
        ],
      },
      autoIntake: {
        create: {
          completionState: IntakeCompletionState.PARTIAL,
          currentlyInsured: true,
          currentCarrier: "Frontier Mutual",
          policyExpirationUnknown: true,
          desiredEffectiveDate: at("2026-08-15T00:00:00.000Z"),
          coverageNotes:
            "Wants comparable limits and roadside assistance pricing.",
          drivers: {
            create: [
              {
                firstName: "Jennifer",
                lastName: "Martinez",
                dateOfBirth: at("1988-04-12T00:00:00.000Z"),
                licenseState: "CO",
                licenseNumberUnknown: true,
                isPrimary: true,
              },
            ],
          },
          vehicles: {
            create: [
              {
                year: 2022,
                make: "Subaru",
                model: "Outback",
                vinUnknown: true,
                ownership: "Financed",
                primaryUse: "Commute",
                annualMileage: 10500,
              },
            ],
          },
        },
      },
      homeIntake: {
        create: {
          completionState: IntakeCompletionState.PARTIAL,
          propertyAddressLine1: "1842 Juniper Ridge Drive",
          propertyCity: "Lakewood",
          propertyState: "CO",
          propertyPostalCode: "80228",
          dwellingUse: "Primary residence",
          yearBuilt: 1998,
          squareFeetUnknown: true,
          roofYearUnknown: true,
          currentlyInsured: true,
          currentCarrier: "Frontier Mutual",
          coverageNotes:
            "Detached two-car garage; remaining property details not collected.",
        },
      },
    },
    include: {
      contacts: true,
    },
  });

  const jenniferPhone = jennifer.contacts.find(
    (contact) => contact.method === ContactMethod.PHONE,
  );

  if (!jenniferPhone) {
    throw new Error("Jennifer's seeded phone contact was not created.");
  }

  await prisma.consentRecord.createMany({
    data: [
      {
        agencyId: summit.id,
        leadId: jennifer.id,
        contactId: jenniferPhone.id,
        method: ContactMethod.PHONE,
        status: ConsentStatus.AFFIRMED,
        actorType: ActorType.HUMAN,
        source: "Website consent checkbox",
        notes: "Lead affirmatively requested a call about the submitted quote.",
        capturedAt: at("2026-07-22T16:10:00.000Z"),
        createdByUserId: user.id,
      },
      {
        agencyId: summit.id,
        leadId: jennifer.id,
        contactId: jenniferPhone.id,
        method: ContactMethod.SMS,
        status: ConsentStatus.DENIED,
        actorType: ActorType.HUMAN,
        source: "Intake follow-up",
        notes:
          "Lead declined text messages. Phone consent remains a separate record.",
        capturedAt: at("2026-07-22T16:18:00.000Z"),
        createdByUserId: user.id,
      },
    ],
  });

  const marcus = await prisma.lead.create({
    data: {
      agencyId: summit.id,
      assignedToId: user.id,
      firstName: "Marcus",
      lastName: "Chen",
      status: LeadStatus.NEW,
      source: "Referral",
      createdAt: at("2026-07-24T17:45:00.000Z"),
      contacts: {
        create: [
          {
            method: ContactMethod.PHONE,
            value: "(303) 555-0184",
            label: "Mobile",
            isPrimary: true,
          },
          {
            method: ContactMethod.EMAIL,
            value: "marcus.chen@example.test",
            isPrimary: false,
          },
        ],
      },
    },
    include: {
      contacts: true,
    },
  });

  await prisma.consentRecord.create({
    data: {
      agencyId: summit.id,
      leadId: marcus.id,
      contactId: marcus.contacts[0]?.id,
      method: ContactMethod.PHONE,
      status: ConsentStatus.UNKNOWN,
      actorType: ActorType.SYSTEM,
      source: "Referral import",
      notes:
        "Consent was not supplied by the referral source; do not infer it from contact data.",
      capturedAt: at("2026-07-24T17:45:00.000Z"),
    },
  });

  const priya = await prisma.lead.create({
    data: {
      agencyId: summit.id,
      firstName: "Priya",
      lastName: "Nair",
      status: LeadStatus.APPOINTMENT_SET,
      source: "Community event",
      lastContactedAt: at("2026-07-23T18:20:00.000Z"),
      createdAt: at("2026-07-20T15:30:00.000Z"),
      contacts: {
        create: {
          method: ContactMethod.EMAIL,
          value: "priya.nair@example.test",
          isPrimary: true,
        },
      },
      homeIntake: {
        create: {
          completionState: IntakeCompletionState.PARTIAL,
          propertyCity: "Arvada",
          propertyState: "CO",
          dwellingUse: "Primary residence",
          yearBuiltUnknown: true,
          squareFeet: 2100,
          roofYearUnknown: true,
          currentlyInsuredUnknown: true,
          currentCarrierUnknown: true,
        },
      },
    },
  });

  await prisma.consentRecord.create({
    data: {
      agencyId: summit.id,
      leadId: priya.id,
      method: ContactMethod.EMAIL,
      status: ConsentStatus.AFFIRMED,
      actorType: ActorType.HUMAN,
      source: "Event follow-up card",
      capturedAt: at("2026-07-20T15:30:00.000Z"),
      createdByUserId: user.id,
    },
  });

  const owen = await prisma.lead.create({
    data: {
      agencyId: redPine.id,
      assignedToId: user.id,
      firstName: "Owen",
      lastName: "Brooks",
      status: LeadStatus.CONTACTED,
      source: "Partner landing page",
      lastContactedAt: at("2026-07-24T16:05:00.000Z"),
      contacts: {
        create: {
          method: ContactMethod.PHONE,
          value: "(970) 555-0159",
          isPrimary: true,
        },
      },
    },
  });

  await prisma.consentRecord.create({
    data: {
      agencyId: redPine.id,
      leadId: owen.id,
      method: ContactMethod.PHONE,
      status: ConsentStatus.DENIED,
      actorType: ActorType.HUMAN,
      source: "Agent conversation",
      notes: "Lead asked not to receive calls.",
      capturedAt: at("2026-07-24T16:08:00.000Z"),
      createdByUserId: user.id,
    },
  });

  const completedCall = await prisma.call.create({
    data: {
      agencyId: summit.id,
      leadId: jennifer.id,
      initiatedByUserId: user.id,
      externalCallId: "demo-call-jm-001",
      direction: CallDirection.OUTBOUND,
      status: CallStatus.COMPLETED,
      outcome: CallOutcome.QUALIFIED,
      actorType: ActorType.AI,
      startedAt: at("2026-07-24T20:28:00.000Z"),
      answeredAt: at("2026-07-24T20:28:14.000Z"),
      endedAt: at("2026-07-24T20:35:00.000Z"),
      durationSeconds: 406,
      crmSyncStatus: SyncStatus.NOT_REQUESTED,
      summary:
        "Fictional demonstration call: auto details collected and home intake started. No external call was placed.",
      events: {
        create: [
          {
            type: CallEventType.CREATED,
            actorType: ActorType.SYSTEM,
            occurredAt: at("2026-07-24T20:28:00.000Z"),
          },
          {
            type: CallEventType.ANSWERED,
            actorType: ActorType.HUMAN,
            occurredAt: at("2026-07-24T20:28:14.000Z"),
          },
          {
            type: CallEventType.AI_JOINED,
            actorType: ActorType.AI,
            occurredAt: at("2026-07-24T20:28:15.000Z"),
            metadata: {
              assistantIdentity: "Ava by FICOS",
              disclosure:
                "AI assistant calling on behalf of Summit Shield Insurance",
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
              "Hello, this is Ava by FICOS, an AI assistant calling on behalf of Summit Shield Insurance.",
            startedAtMs: 0,
            endedAtMs: 6200,
          },
          {
            speaker: TranscriptSpeaker.LEAD,
            sequence: 2,
            content: "Hi, yes, I submitted the quote request.",
            startedAtMs: 6800,
            endedAtMs: 9800,
          },
        ],
      },
    },
  });

  await prisma.call.create({
    data: {
      agencyId: summit.id,
      leadId: priya.id,
      initiatedByUserId: user.id,
      externalCallId: "demo-call-pn-001",
      direction: CallDirection.OUTBOUND,
      status: CallStatus.COMPLETED,
      outcome: CallOutcome.APPOINTMENT_SET,
      actorType: ActorType.HUMAN,
      startedAt: at("2026-07-23T18:14:00.000Z"),
      answeredAt: at("2026-07-23T18:14:09.000Z"),
      endedAt: at("2026-07-23T18:20:00.000Z"),
      durationSeconds: 351,
      crmSyncStatus: SyncStatus.NOT_REQUESTED,
      summary:
        "Fictional imported call record. Appointment scheduled for a home coverage review.",
    },
  });

  await prisma.auditEvent.createMany({
    data: [
      {
        agencyId: summit.id,
        leadId: jennifer.id,
        actorUserId: user.id,
        actorType: ActorType.HUMAN,
        eventType: AuditEventType.CREATED,
        entityType: "Lead",
        entityId: jennifer.id,
        summary: "Jennifer Martinez was added from a website quote request.",
        occurredAt: at("2026-07-22T16:10:00.000Z"),
      },
      {
        agencyId: summit.id,
        leadId: jennifer.id,
        actorUserId: user.id,
        actorType: ActorType.HUMAN,
        eventType: AuditEventType.CONSENT_RECORDED,
        entityType: "ConsentRecord",
        entityId: jennifer.id,
        summary:
          "Phone consent affirmed; SMS consent recorded separately as denied.",
        occurredAt: at("2026-07-22T16:18:00.000Z"),
      },
      {
        agencyId: summit.id,
        leadId: jennifer.id,
        actorType: ActorType.AI,
        eventType: AuditEventType.CALL_RECORDED,
        entityType: "Call",
        entityId: completedCall.id,
        summary: "Fictional demonstration call history was recorded.",
        occurredAt: at("2026-07-24T20:35:00.000Z"),
        metadata: {
          implementationStatus: "placeholder data only",
          externalCallPlaced: false,
        },
      },
      {
        agencyId: summit.id,
        leadId: priya.id,
        actorUserId: user.id,
        actorType: ActorType.HUMAN,
        eventType: AuditEventType.STATUS_CHANGED,
        entityType: "Lead",
        entityId: priya.id,
        summary: "Lead status changed from Contacted to Appointment set.",
        occurredAt: at("2026-07-23T18:20:00.000Z"),
      },
      {
        agencyId: redPine.id,
        leadId: owen.id,
        actorUserId: user.id,
        actorType: ActorType.HUMAN,
        eventType: AuditEventType.CONSENT_RECORDED,
        entityType: "ConsentRecord",
        entityId: owen.id,
        summary: "Phone consent denied; no contact action should be inferred.",
        occurredAt: at("2026-07-24T16:08:00.000Z"),
      },
    ],
  });

  console.log(
    `Seeded 1 user, 2 agencies, 4 leads, 5 explicit consent records, 2 calls, and 5 audit events.`,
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
