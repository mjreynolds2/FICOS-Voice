import "dotenv/config";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import {
  ActorType,
  AgencyRole,
  AnswerState,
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
  TaskStatus,
  TaskType,
  TimelineEventType,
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

async function dropImmutableTriggers() {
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
}

async function restoreImmutableTriggers() {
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
}

async function clearDatabase() {
  await dropImmutableTriggers();
  await prisma.$transaction([
    prisma.transcriptEntry.deleteMany(),
    prisma.callEvent.deleteMany(),
    prisma.call.deleteMany(),
    prisma.task.deleteMany(),
    prisma.timelineEvent.deleteMany(),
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

  const jennifer = await prisma.lead.create({
    data: {
      agencyId: agency.id,
      assignedToId: producer.id,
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
      consent: ConsentStatus.UNKNOWN,
      assignedToId: owner.id,
      createdAt: "2026-07-25T15:45:00.000Z",
    },
    {
      firstName: "Priya",
      lastName: "Nair",
      status: LeadStatus.APPOINTMENT_SET,
      city: "Austin",
      county: "Travis",
      areaCode: "512",
      source: "Community event",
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
        homeIntake: {
          create: {
            completionState:
              data.status === LeadStatus.QUOTE_READY
                ? IntakeCompletionState.COMPLETE
                : IntakeCompletionState.PARTIAL,
            propertyCity: data.city,
            propertyCityState: AnswerState.KNOWN,
            propertyState: "TX",
            texasCounty: data.county,
            texasCountyState: AnswerState.KNOWN,
            propertyAddressState: AnswerState.SKIPPED,
            propertyPostalCodeState: AnswerState.NOT_ASKED,
            dwellingUse: "Primary residence",
            dwellingUseState: AnswerState.KNOWN,
            yearBuiltState: AnswerState.UNKNOWN,
            squareFeetState: AnswerState.NOT_ASKED,
            roofYearState: AnswerState.NOT_ASKED,
            currentlyInsuredState: AnswerState.UNKNOWN,
            currentCarrierState: AnswerState.NOT_ASKED,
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

  console.log(
    "Seeded 3 users, 2 isolated Texas agencies, 12 leads, explicit consent history, intake answer states, tasks, immutable timeline events, and audit history.",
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
