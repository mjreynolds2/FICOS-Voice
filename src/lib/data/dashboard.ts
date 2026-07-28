import "server-only";
import {
  ApprovalRequestStatus,
  ExecutionQueueStatus,
  HandoffStatus,
  LeadStatus,
  Prisma,
  ReadinessStatus,
  TaskStatus,
} from "@/generated/prisma/client";
import type { AgencyContext } from "@/lib/auth/agency-context";
import { prisma } from "@/lib/prisma";

const PAGE_SIZE = 8;

export type LeadListQuery = {
  archive?: string;
  assignee?: string;
  page?: string;
  q?: string;
  sort?: string;
  status?: string;
};

function parsePage(value?: string): number {
  const page = Number.parseInt(value ?? "1", 10);
  return Number.isFinite(page) && page > 0 ? page : 1;
}

function parseStatus(value?: string): LeadStatus | undefined {
  return value && Object.values(LeadStatus).includes(value as LeadStatus)
    ? (value as LeadStatus)
    : undefined;
}

function archiveWhere(value?: string): Prisma.LeadWhereInput {
  if (value === "archived") {
    return { archivedAt: { not: null } };
  }
  if (value === "all") {
    return {};
  }
  return { archivedAt: null };
}

function sortOrder(value?: string): Prisma.LeadOrderByWithRelationInput[] {
  switch (value) {
    case "created_asc":
      return [{ createdAt: "asc" }];
    case "name_asc":
      return [{ lastName: "asc" }, { firstName: "asc" }];
    case "callback_asc":
      return [{ nextCallbackAt: { sort: "asc", nulls: "last" } }];
    case "updated_desc":
      return [{ updatedAt: "desc" }];
    default:
      return [{ createdAt: "desc" }];
  }
}

export async function getDashboardData(
  context: AgencyContext,
  query: LeadListQuery = {},
) {
  const page = parsePage(query.page);
  const status = parseStatus(query.status);
  const search = query.q?.trim();
  const where: Prisma.LeadWhereInput = {
    agencyId: context.agencyId,
    ...archiveWhere(query.archive),
    ...(status ? { status } : {}),
    ...(query.assignee
      ? query.assignee === "unassigned"
        ? { assignedToId: null }
        : { assignedToId: query.assignee }
      : {}),
    ...(search
      ? {
          OR: [
            { firstName: { contains: search } },
            { lastName: { contains: search } },
            { contacts: { some: { value: { contains: search } } } },
          ],
        }
      : {}),
  };

  const activeWhere = {
    agencyId: context.agencyId,
    archivedAt: null,
  } satisfies Prisma.LeadWhereInput;

  const [
    agency,
    members,
    leads,
    filteredCount,
    totalLeads,
    newLeads,
    quoteReady,
    intakeStates,
    callbackCount,
    statusCounts,
    recentActivity,
    upcomingTasks,
    pendingApprovals,
    waitingHandoffs,
    commandQueue,
  ] = await Promise.all([
    prisma.agency.findUniqueOrThrow({
      where: { id: context.agencyId },
    }),
    prisma.agencyMembership.findMany({
      where: { agencyId: context.agencyId },
      orderBy: { user: { name: "asc" } },
      include: { user: true },
    }),
    prisma.lead.findMany({
      where,
      orderBy: sortOrder(query.sort),
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        assignedTo: true,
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
        tasks: {
          where: { status: TaskStatus.OPEN },
          orderBy: { dueAt: "asc" },
          take: 1,
        },
      },
    }),
    prisma.lead.count({ where }),
    prisma.lead.count({ where: activeWhere }),
    prisma.lead.count({
      where: { ...activeWhere, status: LeadStatus.NEW },
    }),
    prisma.lead.count({
      where: { ...activeWhere, status: LeadStatus.QUOTE_READY },
    }),
    prisma.lead.findMany({
      where: activeWhere,
      select: {
        version: true,
        autoIntake: { select: { completionState: true } },
        homeIntake: { select: { completionState: true } },
        decisionPlans: {
          orderBy: { planVersion: "desc" },
          take: 1,
          select: {
            id: true,
            leadVersion: true,
            readinessStatus: true,
            readinessScore: true,
          },
        },
      },
    }),
    prisma.task.count({
      where: {
        agencyId: context.agencyId,
        status: TaskStatus.OPEN,
        type: "CALLBACK",
      },
    }),
    prisma.lead.groupBy({
      by: ["status"],
      where: activeWhere,
      _count: { _all: true },
    }),
    prisma.timelineEvent.findMany({
      where: { agencyId: context.agencyId },
      orderBy: { occurredAt: "desc" },
      take: 8,
      include: {
        lead: {
          select: { id: true, firstName: true, lastName: true },
        },
        actorUser: { select: { name: true } },
      },
    }),
    prisma.task.findMany({
      where: {
        agencyId: context.agencyId,
        status: TaskStatus.OPEN,
      },
      orderBy: { dueAt: "asc" },
      take: 6,
      include: {
        lead: {
          select: { id: true, firstName: true, lastName: true },
        },
        assignee: { select: { name: true } },
      },
    }),
    prisma.approvalRequest.findMany({
      where: {
        agencyId: context.agencyId,
        status: ApprovalRequestStatus.PENDING,
      },
      orderBy: { createdAt: "asc" },
      take: 6,
      include: {
        lead: {
          select: { id: true, firstName: true, lastName: true },
        },
      },
    }),
    prisma.licensedAgentHandoff.findMany({
      where: {
        agencyId: context.agencyId,
        status: {
          in: [
            HandoffStatus.PREPARED,
            HandoffStatus.DIALING_AGENCY,
            HandoffStatus.AGENCY_ANSWERED,
            HandoffStatus.INTRODUCED,
            HandoffStatus.ACCEPTED,
            HandoffStatus.CUSTOMER_CONNECTED,
          ],
        },
      },
      orderBy: [{ urgency: "desc" }, { createdAt: "asc" }],
      take: 6,
      include: {
        lead: {
          select: { id: true, firstName: true, lastName: true },
        },
        assignedToUser: { select: { name: true } },
      },
    }),
    prisma.agencyZoomExecutionQueueItem.findMany({
      where: {
        agencyId: context.agencyId,
        status: {
          in: [
            ExecutionQueueStatus.QUEUED,
            ExecutionQueueStatus.APPROVED,
            ExecutionQueueStatus.RETRY_PENDING,
            ExecutionQueueStatus.FAILED,
          ],
        },
      },
      orderBy: { createdAt: "asc" },
      take: 6,
      include: {
        lead: {
          select: { id: true, firstName: true, lastName: true },
        },
        plannedCommand: { select: { commandType: true } },
      },
    }),
  ]);

  const incompleteIntake = intakeStates.filter(
    (lead) =>
      !lead.autoIntake ||
      lead.autoIntake.completionState !== "COMPLETE" ||
      !lead.homeIntake ||
      lead.homeIntake.completionState !== "COMPLETE",
  ).length;
  const stalePlans = intakeStates.filter((lead) => {
    const latest = lead.decisionPlans[0];
    return latest && latest.leadVersion !== lead.version;
  }).length;
  const readyToCall = intakeStates.filter((lead) => {
    const latest = lead.decisionPlans[0];
    return (
      latest &&
      latest.leadVersion === lead.version &&
      latest.readinessStatus === ReadinessStatus.READY
    );
  }).length;

  return {
    agency,
    members,
    leads,
    statusCounts,
    recentActivity,
    upcomingTasks,
    pendingApprovals,
    waitingHandoffs,
    commandQueue,
    metrics: {
      totalLeads,
      newLeads,
      callbackCount,
      incompleteIntake,
      quoteReady,
      approvalsWaiting: pendingApprovals.length,
      transferQueue: waitingHandoffs.length,
      commandQueue: commandQueue.length,
      stalePlans,
      readyToCall,
    },
    pagination: {
      page,
      pageCount: Math.max(1, Math.ceil(filteredCount / PAGE_SIZE)),
      filteredCount,
      pageSize: PAGE_SIZE,
    },
  };
}

export async function getLeadDetail(context: AgencyContext, leadId: string) {
  return prisma.lead.findFirst({
    where: {
      id: leadId,
      agencyId: context.agencyId,
    },
    include: {
      agency: true,
      assignedTo: true,
      contacts: {
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
      },
      consentRecords: {
        orderBy: { capturedAt: "desc" },
        include: { contact: true, createdByUser: true },
      },
      autoIntake: {
        include: {
          drivers: { orderBy: { isPrimary: "desc" } },
          vehicles: { orderBy: { createdAt: "asc" } },
        },
      },
      homeIntake: true,
      agencyZoomProfile: true,
      decisionPlans: {
        orderBy: { planVersion: "desc" },
        include: {
          generatedByUser: true,
          plannedAgencyZoomCommands: {
            orderBy: { createdAt: "asc" },
          },
        },
      },
      conversationWorkflows: {
        orderBy: { createdAt: "desc" },
        include: {
          transitions: { orderBy: { occurredAt: "asc" } },
        },
      },
      approvalRequests: {
        orderBy: { createdAt: "desc" },
        include: {
          decisions: {
            orderBy: { createdAt: "asc" },
            include: { decidedByUser: true },
          },
          executionQueueItem: {
            include: { plannedCommand: true },
          },
          plannedAgencyZoomCommand: true,
          requestedByUser: true,
        },
      },
      handoffs: {
        orderBy: { createdAt: "desc" },
        include: {
          assignedToUser: true,
          createdByUser: true,
          decisionPlan: {
            select: { id: true, planVersion: true },
          },
        },
      },
      conversationMemory: {
        orderBy: { occurredAt: "desc" },
        include: { capturedByUser: true },
      },
      calls: {
        orderBy: { createdAt: "desc" },
        include: {
          events: { orderBy: { occurredAt: "asc" } },
          transcriptEntries: { orderBy: { sequence: "asc" } },
        },
      },
      timelineEvents: {
        orderBy: { occurredAt: "desc" },
        include: { actorUser: true },
      },
      auditEvents: {
        orderBy: { occurredAt: "desc" },
        include: { actorUser: true },
      },
      tasks: {
        orderBy: { dueAt: "asc" },
        include: { assignee: true },
      },
    },
  });
}

export async function getAgencyMembers(context: AgencyContext) {
  return prisma.agencyMembership.findMany({
    where: { agencyId: context.agencyId },
    orderBy: { user: { name: "asc" } },
    include: { user: true },
  });
}

export async function getAvaOperatingConfiguration(context: AgencyContext) {
  const [policies, transitionRules] = await Promise.all([
    prisma.avaPolicy.findMany({
      where: { agencyId: context.agencyId },
      orderBy: [{ category: "asc" }, { stableKey: "asc" }, { version: "desc" }],
    }),
    prisma.conversationTransitionRule.findMany({
      where: { agencyId: context.agencyId },
      orderBy: [{ fromState: "asc" }, { toState: "asc" }],
    }),
  ]);
  return { policies, transitionRules };
}
