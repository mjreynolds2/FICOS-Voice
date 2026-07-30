import {
  ActorType,
  AuditEventType,
  ContactMethod,
  IntakeCompletionState,
  LeadStatus,
  Prisma,
  type PrismaClient,
  TaskStatus,
  TaskType,
  TimelineEventType,
} from "@/generated/prisma/client";
import {
  AuthorizationError,
  ConflictError,
  DuplicateLeadError,
  NotFoundError,
} from "@/lib/commands/errors";
import {
  assignLeadSchema,
  changeLeadStatusSchema,
  createLeadSchema,
  leadReferenceSchema,
  recordConsentSchema,
  scheduleCallbackSchema,
  updateAutoIntakeSchema,
  updateHomeIntakeSchema,
  updateLeadSchema,
  upsertContactSchema,
  upsertDriverSchema,
  upsertVehicleSchema,
  type AssignLeadInput,
  type ChangeLeadStatusInput,
  type CreateLeadInput,
  type RecordConsentInput,
  type ScheduleCallbackInput,
  type UpdateAutoIntakeInput,
  type UpdateHomeIntakeInput,
  type UpdateLeadInput,
  type UpsertContactInput,
  type UpsertDriverInput,
  type UpsertVehicleInput,
} from "@/lib/commands/schemas";
import { createCorrelationIds } from "@/lib/observability/correlation";
import { sanitizeBusinessAuditMetadata } from "@/lib/privacy/persistence-sanitizer";

export type CommandContext = {
  agencyId: string;
  userId: string;
  requestId?: string;
  conversationId?: string;
  traceId?: string;
};

type Transaction = Prisma.TransactionClient;

type BusinessEvent = {
  auditType: AuditEventType;
  timelineType: TimelineEventType;
  entityType: string;
  entityId: string;
  summary: string;
  metadata?: unknown;
};

function json(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

export function normalizeContactValue(
  method: ContactMethod,
  value: string,
): string {
  return method === ContactMethod.EMAIL
    ? value.trim().toLowerCase()
    : value.replace(/\D/g, "");
}

async function assertMembership(
  tx: Transaction,
  context: CommandContext,
): Promise<void> {
  const membership = await tx.agencyMembership.findUnique({
    where: {
      userId_agencyId: {
        userId: context.userId,
        agencyId: context.agencyId,
      },
    },
    select: { id: true },
  });

  if (!membership) {
    throw new AuthorizationError();
  }
}

async function requireLead(
  tx: Transaction,
  context: CommandContext,
  leadId: string,
) {
  const lead = await tx.lead.findFirst({
    where: { id: leadId, agencyId: context.agencyId },
  });

  if (!lead) {
    throw new NotFoundError("Lead not found for this agency.");
  }

  return lead;
}

async function recordBusinessEvent(
  tx: Transaction,
  context: CommandContext,
  leadId: string,
  event: BusinessEvent,
): Promise<void> {
  const occurredAt = new Date();
  const metadata =
    event.metadata === undefined
      ? undefined
      : json(sanitizeBusinessAuditMetadata(event.metadata));
  const correlation = createCorrelationIds(context);

  await Promise.all([
    tx.auditEvent.create({
      data: {
        agencyId: context.agencyId,
        leadId,
        actorUserId: context.userId,
        actorType: ActorType.HUMAN,
        eventType: event.auditType,
        entityType: event.entityType,
        entityId: event.entityId,
        summary: event.summary,
        ...correlation,
        metadata,
        occurredAt,
      },
    }),
    tx.timelineEvent.create({
      data: {
        agencyId: context.agencyId,
        leadId,
        actorUserId: context.userId,
        actorType: ActorType.HUMAN,
        eventType: event.timelineType,
        summary: event.summary,
        metadata,
        occurredAt,
      },
    }),
  ]);
}

async function withAuthorization<T>(
  db: PrismaClient,
  context: CommandContext,
  operation: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return db.$transaction(async (tx) => {
    await assertMembership(tx, context);
    return operation(tx);
  });
}

export async function createLead(
  db: PrismaClient,
  context: CommandContext,
  rawInput: CreateLeadInput,
) {
  const input = createLeadSchema.parse(rawInput);

  return withAuthorization(db, context, async (tx) => {
    if (input.assignedToId) {
      await requireAgencyMember(tx, context.agencyId, input.assignedToId);
    }

    const normalizedContacts = [
      input.phone
        ? {
            method: ContactMethod.PHONE,
            value: input.phone,
            normalized: normalizeContactValue(ContactMethod.PHONE, input.phone),
          }
        : null,
      input.email
        ? {
            method: ContactMethod.EMAIL,
            value: input.email,
            normalized: normalizeContactValue(ContactMethod.EMAIL, input.email),
          }
        : null,
    ].filter((contact) => contact !== null);

    const duplicate = await tx.lead.findFirst({
      where: {
        agencyId: context.agencyId,
        archivedAt: null,
        OR: [
          {
            firstName: input.firstName,
            lastName: input.lastName,
          },
          ...normalizedContacts.map((contact) => ({
            contacts: {
              some: {
                method: contact.method,
                normalizedValue: contact.normalized,
              },
            },
          })),
        ],
      },
      select: { id: true },
    });

    if (duplicate) {
      throw new DuplicateLeadError(duplicate.id);
    }

    const lead = await tx.lead.create({
      data: {
        agencyId: context.agencyId,
        assignedToId: input.assignedToId,
        explicitProductType: input.explicitProductType,
        firstName: input.firstName,
        lastName: input.lastName,
        status: LeadStatus.NEW,
        source: input.source,
        texasCounty: input.texasCounty,
        notes: input.notes,
        contacts: {
          create: normalizedContacts.map((contact, index) => ({
            method: contact.method,
            value: contact.value,
            normalizedValue: contact.normalized,
            label:
              contact.method === ContactMethod.PHONE ? "Mobile" : "Personal",
            isPrimary: index === 0,
          })),
        },
      },
    });

    await recordBusinessEvent(tx, context, lead.id, {
      auditType: AuditEventType.CREATED,
      timelineType: TimelineEventType.LEAD_CREATED,
      entityType: "Lead",
      entityId: lead.id,
      summary: "Lead profile created.",
      metadata: {
        after: {
          status: lead.status,
          assignedToId: lead.assignedToId,
          source: lead.source,
          texasCounty: lead.texasCounty,
          explicitProductType: lead.explicitProductType,
        },
      },
    });

    return lead;
  });
}

export async function updateLead(
  db: PrismaClient,
  context: CommandContext,
  rawInput: UpdateLeadInput,
) {
  const input = updateLeadSchema.parse(rawInput);

  return withAuthorization(db, context, async (tx) => {
    const before = await requireLead(tx, context, input.leadId);

    if (before.version !== input.expectedVersion) {
      throw new ConflictError();
    }

    const result = await tx.lead.updateMany({
      where: {
        id: input.leadId,
        agencyId: context.agencyId,
        version: input.expectedVersion,
      },
      data: {
        firstName: input.firstName,
        lastName: input.lastName,
        source: input.source ?? null,
        texasCounty: input.texasCounty ?? null,
        notes: input.notes ?? null,
        explicitProductType:
          input.explicitProductType ?? before.explicitProductType,
        version: { increment: 1 },
      },
    });

    if (result.count !== 1) {
      throw new ConflictError();
    }

    const after = await requireLead(tx, context, input.leadId);
    await recordBusinessEvent(tx, context, input.leadId, {
      auditType: AuditEventType.UPDATED,
      timelineType: TimelineEventType.LEAD_UPDATED,
      entityType: "Lead",
      entityId: input.leadId,
      summary: "Lead profile updated.",
      metadata: {
        before: {
          firstName: before.firstName,
          lastName: before.lastName,
          source: before.source,
          texasCounty: before.texasCounty,
          explicitProductType: before.explicitProductType,
          notes: before.notes,
          version: before.version,
        },
        after: {
          firstName: after.firstName,
          lastName: after.lastName,
          source: after.source,
          texasCounty: after.texasCounty,
          explicitProductType: after.explicitProductType,
          notes: after.notes,
          version: after.version,
        },
      },
    });

    return after;
  });
}

export async function archiveLead(
  db: PrismaClient,
  context: CommandContext,
  rawInput: { leadId: string },
) {
  const input = leadReferenceSchema.parse(rawInput);

  return withAuthorization(db, context, async (tx) => {
    const before = await requireLead(tx, context, input.leadId);
    if (before.archivedAt) {
      return before;
    }

    const lead = await tx.lead.update({
      where: { id: input.leadId },
      data: { archivedAt: new Date(), version: { increment: 1 } },
    });

    await tx.task.updateMany({
      where: {
        leadId: lead.id,
        agencyId: context.agencyId,
        status: TaskStatus.OPEN,
      },
      data: { status: TaskStatus.CANCELED },
    });
    await recordBusinessEvent(tx, context, lead.id, {
      auditType: AuditEventType.LEAD_ARCHIVED,
      timelineType: TimelineEventType.LEAD_ARCHIVED,
      entityType: "Lead",
      entityId: lead.id,
      summary: "Lead archived.",
      metadata: {
        before: { archivedAt: null },
        after: { archivedAt: lead.archivedAt },
      },
    });
    return lead;
  });
}

export async function restoreLead(
  db: PrismaClient,
  context: CommandContext,
  rawInput: { leadId: string },
) {
  const input = leadReferenceSchema.parse(rawInput);

  return withAuthorization(db, context, async (tx) => {
    const before = await requireLead(tx, context, input.leadId);
    if (!before.archivedAt) {
      return before;
    }

    const lead = await tx.lead.update({
      where: { id: input.leadId },
      data: { archivedAt: null, version: { increment: 1 } },
    });
    await recordBusinessEvent(tx, context, lead.id, {
      auditType: AuditEventType.LEAD_RESTORED,
      timelineType: TimelineEventType.LEAD_RESTORED,
      entityType: "Lead",
      entityId: lead.id,
      summary: "Lead restored.",
      metadata: {
        before: { archivedAt: before.archivedAt },
        after: { archivedAt: null },
      },
    });
    return lead;
  });
}

async function requireAgencyMember(
  tx: Transaction,
  agencyId: string,
  userId: string,
) {
  const membership = await tx.agencyMembership.findUnique({
    where: { userId_agencyId: { userId, agencyId } },
    include: { user: true },
  });
  if (!membership) {
    throw new AuthorizationError(
      "The assignee is not a member of this agency.",
    );
  }
  return membership;
}

export async function assignLead(
  db: PrismaClient,
  context: CommandContext,
  rawInput: AssignLeadInput,
) {
  const input = assignLeadSchema.parse(rawInput);

  return withAuthorization(db, context, async (tx) => {
    const before = await requireLead(tx, context, input.leadId);
    const membership = input.assignedToId
      ? await requireAgencyMember(tx, context.agencyId, input.assignedToId)
      : null;
    const lead = await tx.lead.update({
      where: { id: input.leadId },
      data: { assignedToId: input.assignedToId, version: { increment: 1 } },
    });
    await recordBusinessEvent(tx, context, lead.id, {
      auditType: AuditEventType.ASSIGNED,
      timelineType: TimelineEventType.ASSIGNMENT_CHANGED,
      entityType: "Lead",
      entityId: lead.id,
      summary: membership
        ? `Lead assigned to ${membership.user.name}.`
        : "Lead assignment cleared.",
      metadata: {
        before: { assignedToId: before.assignedToId },
        after: { assignedToId: lead.assignedToId },
      },
    });
    return lead;
  });
}

export async function changeLeadStatus(
  db: PrismaClient,
  context: CommandContext,
  rawInput: ChangeLeadStatusInput,
) {
  const input = changeLeadStatusSchema.parse(rawInput);

  return withAuthorization(db, context, async (tx) => {
    const before = await requireLead(tx, context, input.leadId);
    const lead = await tx.lead.update({
      where: { id: input.leadId },
      data: {
        status: input.status,
        quoteReadyAt:
          input.status === LeadStatus.QUOTE_READY
            ? (before.quoteReadyAt ?? new Date())
            : before.quoteReadyAt,
        version: { increment: 1 },
      },
    });
    await recordBusinessEvent(tx, context, lead.id, {
      auditType: AuditEventType.STATUS_CHANGED,
      timelineType: TimelineEventType.STATUS_CHANGED,
      entityType: "Lead",
      entityId: lead.id,
      summary: `Lead status changed from ${before.status} to ${lead.status}.`,
      metadata: {
        before: { status: before.status },
        after: { status: lead.status },
      },
    });
    return lead;
  });
}

export async function recordConsent(
  db: PrismaClient,
  context: CommandContext,
  rawInput: RecordConsentInput,
) {
  const input = recordConsentSchema.parse(rawInput);

  return withAuthorization(db, context, async (tx) => {
    const lead = await requireLead(tx, context, input.leadId);
    if (input.contactId) {
      const contact = await tx.leadContact.findFirst({
        where: { id: input.contactId, leadId: lead.id },
      });
      if (!contact) {
        throw new NotFoundError("Contact not found for this lead.");
      }
    }

    const consent = await tx.consentRecord.create({
      data: {
        agencyId: context.agencyId,
        leadId: lead.id,
        contactId: input.contactId,
        method: input.method,
        status: input.status,
        actorType: ActorType.HUMAN,
        source: input.source,
        notes: input.notes,
        capturedAt: new Date(),
        createdByUserId: context.userId,
      },
    });
    await tx.lead.update({
      where: { id: lead.id },
      data: { version: { increment: 1 } },
    });

    const revoked = input.status === "REVOKED";
    await recordBusinessEvent(tx, context, lead.id, {
      auditType: revoked
        ? AuditEventType.CONSENT_REVOKED
        : AuditEventType.CONSENT_RECORDED,
      timelineType: revoked
        ? TimelineEventType.CONSENT_REVOKED
        : TimelineEventType.CONSENT_RECORDED,
      entityType: "ConsentRecord",
      entityId: consent.id,
      summary: `${input.method} consent recorded as ${input.status}.`,
      metadata: {
        after: {
          status: consent.status,
          method: consent.method,
          source: consent.source,
          contactId: consent.contactId,
        },
      },
    });
    return consent;
  });
}

export async function upsertContact(
  db: PrismaClient,
  context: CommandContext,
  rawInput: UpsertContactInput,
) {
  const input = upsertContactSchema.parse(rawInput);

  return withAuthorization(db, context, async (tx) => {
    const lead = await requireLead(tx, context, input.leadId);
    const normalizedValue = normalizeContactValue(input.method, input.value);
    const duplicate = await tx.leadContact.findFirst({
      where: {
        id: input.contactId ? { not: input.contactId } : undefined,
        method: input.method,
        normalizedValue,
        lead: {
          agencyId: context.agencyId,
          archivedAt: null,
          id: { not: lead.id },
        },
      },
      select: { leadId: true },
    });
    if (duplicate) {
      throw new DuplicateLeadError(duplicate.leadId);
    }

    if (input.isPrimary) {
      await tx.leadContact.updateMany({
        where: { leadId: lead.id, method: input.method },
        data: { isPrimary: false },
      });
    }

    const before = input.contactId
      ? await tx.leadContact.findFirst({
          where: { id: input.contactId, leadId: lead.id },
        })
      : null;
    if (input.contactId && !before) {
      throw new NotFoundError("Contact not found for this lead.");
    }

    const contact = input.contactId
      ? await tx.leadContact.update({
          where: { id: input.contactId },
          data: {
            method: input.method,
            value: input.value,
            normalizedValue,
            label: input.label,
            isPrimary: input.isPrimary,
          },
        })
      : await tx.leadContact.create({
          data: {
            leadId: lead.id,
            method: input.method,
            value: input.value,
            normalizedValue,
            label: input.label,
            isPrimary: input.isPrimary,
          },
        });
    await tx.lead.update({
      where: { id: lead.id },
      data: { version: { increment: 1 } },
    });

    await recordBusinessEvent(tx, context, lead.id, {
      auditType: AuditEventType.CONTACT_UPDATED,
      timelineType: before
        ? TimelineEventType.CONTACT_UPDATED
        : TimelineEventType.CONTACT_ADDED,
      entityType: "LeadContact",
      entityId: contact.id,
      summary: `${input.method} contact ${before ? "updated" : "added"}.`,
      metadata: {
        before,
        after: {
          method: contact.method,
          value: contact.value,
          label: contact.label,
          isPrimary: contact.isPrimary,
        },
      },
    });
    return contact;
  });
}

export async function upsertDriver(
  db: PrismaClient,
  context: CommandContext,
  rawInput: UpsertDriverInput,
) {
  const input = upsertDriverSchema.parse(rawInput);

  return withAuthorization(db, context, async (tx) => {
    const lead = await requireLead(tx, context, input.leadId);
    const autoIntake = await tx.autoIntake.upsert({
      where: { leadId: lead.id },
      create: {
        leadId: lead.id,
        completionState: IntakeCompletionState.PARTIAL,
      },
      update: { completionState: IntakeCompletionState.PARTIAL },
    });
    const before = input.driverId
      ? await tx.driver.findFirst({
          where: { id: input.driverId, autoIntakeId: autoIntake.id },
        })
      : null;
    if (input.driverId && !before) {
      throw new NotFoundError("Driver not found for this lead.");
    }

    const data = {
      firstName: input.firstName,
      lastName: input.lastName,
      dateOfBirth:
        input.dateOfBirthState === "KNOWN" && input.dateOfBirth
          ? new Date(`${input.dateOfBirth}T00:00:00.000Z`)
          : null,
      dateOfBirthState: input.dateOfBirthState,
      licenseState: input.licenseStateState === "KNOWN" ? "TX" : null,
      licenseStateState: input.licenseStateState,
      licenseNumber:
        input.licenseNumberState === "KNOWN" ? input.licenseNumber : null,
      licenseNumberState: input.licenseNumberState,
      isPrimary: input.isPrimary,
    };
    const driver = input.driverId
      ? await tx.driver.update({ where: { id: input.driverId }, data })
      : await tx.driver.create({
          data: { autoIntakeId: autoIntake.id, ...data },
        });
    await tx.lead.update({
      where: { id: lead.id },
      data: { version: { increment: 1 } },
    });
    await recordBusinessEvent(tx, context, lead.id, {
      auditType: before
        ? AuditEventType.DRIVER_UPDATED
        : AuditEventType.DRIVER_ADDED,
      timelineType: before
        ? TimelineEventType.DRIVER_UPDATED
        : TimelineEventType.DRIVER_ADDED,
      entityType: "Driver",
      entityId: driver.id,
      summary: `Driver record ${before ? "updated" : "added"}.`,
      metadata: { before, after: driver },
    });
    return driver;
  });
}

export async function upsertVehicle(
  db: PrismaClient,
  context: CommandContext,
  rawInput: UpsertVehicleInput,
) {
  const input = upsertVehicleSchema.parse(rawInput);

  return withAuthorization(db, context, async (tx) => {
    const lead = await requireLead(tx, context, input.leadId);
    const autoIntake = await tx.autoIntake.upsert({
      where: { leadId: lead.id },
      create: {
        leadId: lead.id,
        completionState: IntakeCompletionState.PARTIAL,
      },
      update: { completionState: IntakeCompletionState.PARTIAL },
    });
    const before = input.vehicleId
      ? await tx.vehicle.findFirst({
          where: { id: input.vehicleId, autoIntakeId: autoIntake.id },
        })
      : null;
    if (input.vehicleId && !before) {
      throw new NotFoundError("Vehicle not found for this lead.");
    }

    const data = {
      year: input.yearState === "KNOWN" ? input.year : null,
      yearState: input.yearState,
      make: input.makeState === "KNOWN" ? input.make : null,
      makeState: input.makeState,
      model: input.modelState === "KNOWN" ? input.model : null,
      modelState: input.modelState,
      vin: input.vinState === "KNOWN" ? input.vin : null,
      vinState: input.vinState,
      ownership: input.ownership,
      primaryUse: input.primaryUse,
      annualMileage: input.annualMileage,
    };
    const vehicle = input.vehicleId
      ? await tx.vehicle.update({ where: { id: input.vehicleId }, data })
      : await tx.vehicle.create({
          data: { autoIntakeId: autoIntake.id, ...data },
        });
    await tx.lead.update({
      where: { id: lead.id },
      data: { version: { increment: 1 } },
    });
    await recordBusinessEvent(tx, context, lead.id, {
      auditType: before
        ? AuditEventType.VEHICLE_UPDATED
        : AuditEventType.VEHICLE_ADDED,
      timelineType: before
        ? TimelineEventType.VEHICLE_UPDATED
        : TimelineEventType.VEHICLE_ADDED,
      entityType: "Vehicle",
      entityId: vehicle.id,
      summary: `Vehicle ${before ? "updated" : "added"}: ${vehicle.year ?? "year unknown"} ${vehicle.make ?? ""} ${vehicle.model ?? ""}.`,
      metadata: { before, after: vehicle },
    });
    return vehicle;
  });
}

export async function updateAutoIntake(
  db: PrismaClient,
  context: CommandContext,
  rawInput: UpdateAutoIntakeInput,
) {
  const input = updateAutoIntakeSchema.parse(rawInput);

  return withAuthorization(db, context, async (tx) => {
    const lead = await requireLead(tx, context, input.leadId);
    const before = await tx.autoIntake.findUnique({
      where: { leadId: lead.id },
    });
    const value = <T>(state: string, knownValue: T | undefined): T | null =>
      state === "KNOWN" ? (knownValue ?? null) : null;
    const dateValue = (state: string, knownValue?: string) =>
      state === "KNOWN" && knownValue
        ? new Date(`${knownValue}T00:00:00.000Z`)
        : null;
    const data = {
      completionState: IntakeCompletionState.PARTIAL,
      currentlyInsured: value(
        input.currentlyInsuredState,
        input.currentlyInsured,
      ),
      currentlyInsuredState: input.currentlyInsuredState,
      currentCarrier: value(input.currentCarrierState, input.currentCarrier),
      currentCarrierState: input.currentCarrierState,
      policyExpirationDate: dateValue(
        input.policyExpirationState,
        input.policyExpirationDate,
      ),
      policyExpirationState: input.policyExpirationState,
      desiredEffectiveDate: dateValue(
        input.desiredEffectiveState,
        input.desiredEffectiveDate,
      ),
      desiredEffectiveState: input.desiredEffectiveState,
      garagingAddressLine1: value(
        input.garagingAddressState,
        input.garagingAddressLine1,
      ),
      garagingAddressState: input.garagingAddressState,
      garagingCity: value(input.garagingCityState, input.garagingCity),
      garagingCityState: input.garagingCityState,
      garagingPostalCode: value(
        input.garagingPostalCodeState,
        input.garagingPostalCode,
      ),
      garagingPostalCodeState: input.garagingPostalCodeState,
      coverageNotes: input.coverageNotes,
    };
    const auto = await tx.autoIntake.upsert({
      where: { leadId: lead.id },
      create: { leadId: lead.id, ...data },
      update: data,
    });
    await tx.lead.update({
      where: { id: lead.id },
      data: { version: { increment: 1 } },
    });
    await recordBusinessEvent(tx, context, lead.id, {
      auditType: AuditEventType.INTAKE_UPDATED,
      timelineType: TimelineEventType.AUTO_INTAKE_UPDATED,
      entityType: "AutoIntake",
      entityId: auto.id,
      summary: "Texas auto intake updated.",
      metadata: { before, after: auto },
    });
    return auto;
  });
}

export async function updateHomeIntake(
  db: PrismaClient,
  context: CommandContext,
  rawInput: UpdateHomeIntakeInput,
) {
  const input = updateHomeIntakeSchema.parse(rawInput);

  return withAuthorization(db, context, async (tx) => {
    const lead = await requireLead(tx, context, input.leadId);
    const before = await tx.homeIntake.findUnique({
      where: { leadId: lead.id },
    });
    const value = <T>(state: string, knownValue: T | undefined): T | null =>
      state === "KNOWN" ? (knownValue ?? null) : null;

    const home = await tx.homeIntake.upsert({
      where: { leadId: lead.id },
      create: {
        leadId: lead.id,
        completionState: IntakeCompletionState.PARTIAL,
        propertyAddressLine1: value(
          input.propertyAddressState,
          input.propertyAddressLine1,
        ),
        propertyAddressState: input.propertyAddressState,
        propertyCity: value(input.propertyCityState, input.propertyCity),
        propertyCityState: input.propertyCityState,
        propertyState: "TX",
        propertyPostalCode: value(
          input.propertyPostalCodeState,
          input.propertyPostalCode,
        ),
        propertyPostalCodeState: input.propertyPostalCodeState,
        texasCounty: value(input.texasCountyState, input.texasCounty),
        texasCountyState: input.texasCountyState,
        dwellingUse: value(input.dwellingUseState, input.dwellingUse),
        dwellingUseState: input.dwellingUseState,
        ownership: value(input.ownershipState, input.ownership),
        ownershipState: input.ownershipState,
        constructionType: value(
          input.constructionTypeState,
          input.constructionType,
        ),
        constructionTypeState: input.constructionTypeState,
        yearBuilt: value(input.yearBuiltState, input.yearBuilt),
        yearBuiltState: input.yearBuiltState,
        squareFeet: value(input.squareFeetState, input.squareFeet),
        squareFeetState: input.squareFeetState,
        roofYear: value(input.roofYearState, input.roofYear),
        roofYearState: input.roofYearState,
        currentlyInsured: value(
          input.currentlyInsuredState,
          input.currentlyInsured,
        ),
        currentlyInsuredState: input.currentlyInsuredState,
        currentCarrier: value(input.currentCarrierState, input.currentCarrier),
        currentCarrierState: input.currentCarrierState,
        desiredEffectiveDate:
          input.desiredEffectiveState === "KNOWN" && input.desiredEffectiveDate
            ? new Date(`${input.desiredEffectiveDate}T00:00:00.000Z`)
            : null,
        desiredEffectiveState: input.desiredEffectiveState,
        coverageNotes: input.coverageNotes,
      },
      update: {
        completionState: IntakeCompletionState.PARTIAL,
        propertyAddressLine1: value(
          input.propertyAddressState,
          input.propertyAddressLine1,
        ),
        propertyAddressState: input.propertyAddressState,
        propertyCity: value(input.propertyCityState, input.propertyCity),
        propertyCityState: input.propertyCityState,
        propertyState: "TX",
        propertyPostalCode: value(
          input.propertyPostalCodeState,
          input.propertyPostalCode,
        ),
        propertyPostalCodeState: input.propertyPostalCodeState,
        texasCounty: value(input.texasCountyState, input.texasCounty),
        texasCountyState: input.texasCountyState,
        dwellingUse: value(input.dwellingUseState, input.dwellingUse),
        dwellingUseState: input.dwellingUseState,
        ownership: value(input.ownershipState, input.ownership),
        ownershipState: input.ownershipState,
        constructionType: value(
          input.constructionTypeState,
          input.constructionType,
        ),
        constructionTypeState: input.constructionTypeState,
        yearBuilt: value(input.yearBuiltState, input.yearBuilt),
        yearBuiltState: input.yearBuiltState,
        squareFeet: value(input.squareFeetState, input.squareFeet),
        squareFeetState: input.squareFeetState,
        roofYear: value(input.roofYearState, input.roofYear),
        roofYearState: input.roofYearState,
        currentlyInsured: value(
          input.currentlyInsuredState,
          input.currentlyInsured,
        ),
        currentlyInsuredState: input.currentlyInsuredState,
        currentCarrier: value(input.currentCarrierState, input.currentCarrier),
        currentCarrierState: input.currentCarrierState,
        desiredEffectiveDate:
          input.desiredEffectiveState === "KNOWN" && input.desiredEffectiveDate
            ? new Date(`${input.desiredEffectiveDate}T00:00:00.000Z`)
            : null,
        desiredEffectiveState: input.desiredEffectiveState,
        coverageNotes: input.coverageNotes,
      },
    });
    await tx.lead.update({
      where: { id: lead.id },
      data: {
        texasCounty: home.texasCounty,
        version: { increment: 1 },
      },
    });
    await recordBusinessEvent(tx, context, lead.id, {
      auditType: AuditEventType.HOME_INTAKE_UPDATED,
      timelineType: TimelineEventType.HOME_INTAKE_UPDATED,
      entityType: "HomeIntake",
      entityId: home.id,
      summary: "Texas home intake updated.",
      metadata: { before, after: home },
    });
    return home;
  });
}

export async function scheduleCallback(
  db: PrismaClient,
  context: CommandContext,
  rawInput: ScheduleCallbackInput,
) {
  const input = scheduleCallbackSchema.parse(rawInput);

  return withAuthorization(db, context, async (tx) => {
    const lead = await requireLead(tx, context, input.leadId);
    const task = await tx.task.create({
      data: {
        agencyId: context.agencyId,
        leadId: lead.id,
        assigneeId: lead.assignedToId ?? context.userId,
        type: TaskType.CALLBACK,
        status: TaskStatus.OPEN,
        title: input.title,
        dueAt: input.dueAt,
      },
    });
    await tx.lead.update({
      where: { id: lead.id },
      data: { nextCallbackAt: input.dueAt, version: { increment: 1 } },
    });
    await recordBusinessEvent(tx, context, lead.id, {
      auditType: AuditEventType.CALLBACK_SCHEDULED,
      timelineType: TimelineEventType.CALLBACK_SCHEDULED,
      entityType: "Task",
      entityId: task.id,
      summary: `Callback scheduled for ${input.dueAt.toLocaleString("en-US", {
        timeZone: "America/Chicago",
      })}.`,
      metadata: {
        after: {
          dueAt: task.dueAt,
          title: task.title,
          assigneeId: task.assigneeId,
        },
      },
    });
    return task;
  });
}
