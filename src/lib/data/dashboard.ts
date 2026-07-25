import "server-only";
import { prisma } from "@/lib/prisma";

export const DEFAULT_AGENCY_SLUG = "summit-shield";

export async function getDashboardData() {
  const agency = await prisma.agency.findUniqueOrThrow({
    where: { slug: DEFAULT_AGENCY_SLUG },
  });

  const [
    agencies,
    leads,
    statusCounts,
    recentActivity,
    affirmativeConsentLeads,
  ] = await Promise.all([
    prisma.agency.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true, slug: true },
    }),
    prisma.lead.findMany({
      where: { agencyId: agency.id },
      orderBy: { createdAt: "desc" },
      include: {
        contacts: {
          orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
        },
        consentRecords: {
          orderBy: { capturedAt: "desc" },
        },
        autoIntake: {
          select: { completionState: true },
        },
        homeIntake: {
          select: { completionState: true },
        },
        calls: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { outcome: true, createdAt: true },
        },
      },
    }),
    prisma.lead.groupBy({
      by: ["status"],
      where: { agencyId: agency.id },
      _count: { _all: true },
    }),
    prisma.auditEvent.findMany({
      where: { agencyId: agency.id },
      orderBy: { occurredAt: "desc" },
      take: 6,
      include: {
        lead: {
          select: { id: true, firstName: true, lastName: true },
        },
      },
    }),
    prisma.consentRecord.findMany({
      where: {
        agencyId: agency.id,
        status: "AFFIRMED",
      },
      distinct: ["leadId"],
      select: { leadId: true },
    }),
  ]);

  return {
    agency,
    agencies,
    leads,
    statusCounts,
    recentActivity,
    affirmativeConsentCount: affirmativeConsentLeads.length,
  };
}

export async function getLeadDetail(leadId: string) {
  return prisma.lead.findFirst({
    where: {
      id: leadId,
      agency: { slug: DEFAULT_AGENCY_SLUG },
    },
    include: {
      agency: true,
      assignedTo: true,
      contacts: {
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
      },
      consentRecords: {
        orderBy: { capturedAt: "desc" },
        include: { contact: true },
      },
      autoIntake: {
        include: {
          drivers: { orderBy: { isPrimary: "desc" } },
          vehicles: { orderBy: { createdAt: "asc" } },
        },
      },
      homeIntake: true,
      calls: {
        orderBy: { createdAt: "desc" },
        include: {
          events: { orderBy: { occurredAt: "asc" } },
          transcriptEntries: { orderBy: { sequence: "asc" } },
        },
      },
      auditEvents: {
        orderBy: { occurredAt: "desc" },
        include: { actorUser: true },
      },
    },
  });
}
