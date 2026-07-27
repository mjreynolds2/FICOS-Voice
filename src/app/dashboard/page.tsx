import {
  Archive,
  ArrowRight,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  CircleGauge,
  ClipboardCheck,
  DatabaseZap,
  GitBranch,
  ListFilter,
  ListRestart,
  PhoneCall,
  Plus,
  Radio,
  Search,
  ShieldCheck,
  ShieldAlert,
  Sparkles,
  UserRoundCheck,
  UsersRound,
} from "lucide-react";
import Link from "next/link";
import { LeadStatus } from "@/generated/prisma/client";
import { StatusBadge } from "@/components/status-badge";
import { requireAgencyContext } from "@/lib/auth/agency-context";
import { getDashboardData, type LeadListQuery } from "@/lib/data/dashboard";
import { formatDate, initials, titleCaseEnum } from "@/lib/presentation";

export const dynamic = "force-dynamic";

type DashboardPageProps = {
  searchParams: Promise<LeadListQuery>;
};

export default async function DashboardPage({
  searchParams,
}: DashboardPageProps) {
  const context = await requireAgencyContext();
  const query = await searchParams;
  const {
    agency,
    members,
    leads,
    statusCounts,
    recentActivity,
    upcomingTasks,
    pendingApprovals,
    waitingHandoffs,
    commandQueue,
    metrics,
    pagination,
  } = await getDashboardData(context, query);

  return (
    <main className="mx-auto w-full max-w-[96rem] px-5 py-6 sm:px-7 sm:py-8 xl:px-10">
      <div className="mb-8 flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
        <div>
          <div className="mb-2 flex items-center gap-2">
            <span className="eyebrow">Texas business operations</span>
            <span className="size-1 rounded-full bg-[var(--accent)]" />
            <span className="text-xs text-slate-500">Central Time</span>
          </div>
          <h1 className="text-[2rem] font-semibold tracking-[-0.045em] text-slate-900 sm:text-[2.35rem]">
            Lead operations
          </h1>
          <p className="mt-2 max-w-xl text-sm leading-6 text-slate-500">
            Manage Texas prospects, callbacks, consent, assignments, and intake
            progress from one agency-scoped workspace.
          </p>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="card flex min-w-64 items-center gap-3 rounded-2xl px-4 py-3">
            <span className="grid size-9 place-items-center rounded-xl bg-emerald-50 text-[var(--brand)]">
              <ShieldCheck className="size-[1.05rem]" />
            </span>
            <div className="min-w-0">
              <p className="eyebrow">Authorized agency</p>
              <p className="truncate text-sm font-semibold text-slate-800">
                {agency.name}
              </p>
              <p className="text-[0.62rem] text-slate-400">
                {context.userName} · {titleCaseEnum(context.role)}
              </p>
            </div>
          </div>
          <Link href="/dashboard/leads/new" className="button-primary">
            <Plus className="size-4" />
            Create lead
          </Link>
        </div>
      </div>

      <section
        aria-label="Texas lead metrics"
        className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5"
      >
        <MetricCard
          label="Total leads"
          value={metrics.totalLeads}
          detail="Active Texas prospects"
          icon={UsersRound}
          tone="green"
        />
        <MetricCard
          label="New leads"
          value={metrics.newLeads}
          detail="Awaiting first action"
          icon={Sparkles}
          tone="blue"
        />
        <MetricCard
          label="Callbacks"
          value={metrics.callbackCount}
          detail="Open callback tasks"
          icon={CalendarClock}
          tone="amber"
        />
        <MetricCard
          label="Incomplete intake"
          value={metrics.incompleteIntake}
          detail="More details needed"
          icon={CircleGauge}
          tone="violet"
        />
        <MetricCard
          label="Quote ready"
          value={metrics.quoteReady}
          detail="Prepared for quoting"
          icon={UserRoundCheck}
          tone="cyan"
        />
      </section>

      <section
        aria-label="Ava operating queues"
        className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5"
      >
        <MetricCard
          label="Approvals waiting"
          value={metrics.approvalsWaiting}
          detail="Human decisions required"
          icon={ClipboardCheck}
          tone="amber"
        />
        <MetricCard
          label="Transfer queue"
          value={metrics.transferQueue}
          detail="Structured licensed handoffs"
          icon={UserRoundCheck}
          tone="violet"
        />
        <MetricCard
          label="Command queue"
          value={metrics.commandQueue}
          detail="Local AgencyZoom plans only"
          icon={ListRestart}
          tone="blue"
        />
        <MetricCard
          label="Stale plans"
          value={metrics.stalePlans}
          detail="Lead data changed after plan"
          icon={ShieldAlert}
          tone="amber"
        />
        <MetricCard
          label="Ready to call"
          value={metrics.readyToCall}
          detail="Current deterministic plans"
          icon={PhoneCall}
          tone="green"
        />
      </section>

      <section
        className="card mb-4 overflow-hidden"
        aria-labelledby="ava-ops-title"
      >
        <div className="border-b border-[var(--line)] px-5 py-5 sm:px-6">
          <p className="eyebrow mb-1.5">Ava operating framework</p>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <h2
              id="ava-ops-title"
              className="text-lg font-semibold tracking-tight text-slate-900"
            >
              Human-controlled operating queues
            </h2>
            <p className="text-xs text-slate-400">
              Local records only · no calls or CRM requests executed
            </p>
          </div>
        </div>
        <div className="grid divide-y divide-slate-100 lg:grid-cols-3 lg:divide-x lg:divide-y-0">
          <OperationQueue
            title="Pending approvals"
            icon={ClipboardCheck}
            empty="No approvals are waiting."
            items={pendingApprovals.map((approval) => ({
              id: approval.id,
              leadId: approval.lead.id,
              title: titleCaseEnum(approval.type),
              detail: `${approval.lead.firstName} ${approval.lead.lastName}`,
              status: titleCaseEnum(approval.status),
            }))}
          />
          <OperationQueue
            title="Licensed handoffs"
            icon={GitBranch}
            empty="No structured handoffs are waiting."
            items={waitingHandoffs.map((handoff) => ({
              id: handoff.id,
              leadId: handoff.lead.id,
              title: handoff.reason,
              detail: `${handoff.lead.firstName} ${handoff.lead.lastName} · ${handoff.assignedToUser?.name ?? "Unassigned"}`,
              status: titleCaseEnum(handoff.urgency),
            }))}
          />
          <OperationQueue
            title="AgencyZoom queue"
            icon={ListRestart}
            empty="No local commands are queued."
            items={commandQueue.map((item) => ({
              id: item.id,
              leadId: item.lead.id,
              title: titleCaseEnum(item.plannedCommand.commandType),
              detail: `${item.lead.firstName} ${item.lead.lastName}`,
              status: titleCaseEnum(item.status),
            }))}
          />
        </div>
      </section>

      <section id="leads" className="card mb-4 scroll-mt-6 overflow-hidden">
        <div className="border-b border-[var(--line)] px-5 py-5 sm:px-6">
          <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="eyebrow mb-1.5">Pipeline</p>
              <h2 className="text-lg font-semibold tracking-tight text-slate-900">
                Lead directory
              </h2>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {statusCounts.map((item) => (
                <span
                  key={item.status}
                  className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[0.66rem] font-semibold text-slate-600"
                >
                  {titleCaseEnum(item.status)} · {item._count._all}
                </span>
              ))}
            </div>
          </div>

          <form method="get" className="grid gap-2 md:grid-cols-6">
            <label className="relative md:col-span-2">
              <span className="sr-only">Search leads</span>
              <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-slate-400" />
              <input
                name="q"
                defaultValue={query.q}
                placeholder="Search name, phone, or email"
                className="form-control pl-9"
              />
            </label>
            <FilterSelect
              name="status"
              label="All statuses"
              defaultValue={query.status}
              options={Object.values(LeadStatus).map((status) => ({
                value: status,
                label: titleCaseEnum(status),
              }))}
            />
            <FilterSelect
              name="assignee"
              label="All assignments"
              defaultValue={query.assignee}
              options={[
                { value: "unassigned", label: "Unassigned" },
                ...members.map((membership) => ({
                  value: membership.userId,
                  label: membership.user.name,
                })),
              ]}
            />
            <FilterSelect
              name="archive"
              label="Active leads"
              defaultValue={query.archive}
              options={[
                { value: "archived", label: "Archived leads" },
                { value: "all", label: "Active + archived" },
              ]}
            />
            <div className="flex gap-2">
              <FilterSelect
                name="sort"
                label="Newest first"
                defaultValue={query.sort}
                options={[
                  { value: "updated_desc", label: "Recently updated" },
                  { value: "created_asc", label: "Oldest first" },
                  { value: "name_asc", label: "Name A–Z" },
                  { value: "callback_asc", label: "Callback soonest" },
                ]}
              />
              <button
                type="submit"
                aria-label="Apply lead filters"
                className="button-secondary px-3"
              >
                <ListFilter className="size-4" />
              </button>
            </div>
          </form>
        </div>

        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Lead</th>
                <th>Status</th>
                <th>Assignment</th>
                <th>Consent</th>
                <th>Next action</th>
                <th>Updated</th>
                <th>
                  <span className="sr-only">Open</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {leads.length ? (
                leads.map((lead) => {
                  const primaryContact = lead.contacts[0];
                  const latestConsent = lead.consentRecords[0];
                  const nextTask = lead.tasks[0];
                  return (
                    <tr key={lead.id}>
                      <td>
                        <div className="flex items-center gap-3">
                          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-emerald-50 text-xs font-bold text-[var(--brand)]">
                            {initials(lead.firstName, lead.lastName)}
                          </span>
                          <div>
                            <Link
                              className="focus-ring rounded font-semibold text-slate-800 hover:text-[var(--brand)]"
                              href={`/dashboard/leads/${lead.id}`}
                            >
                              {lead.firstName} {lead.lastName}
                            </Link>
                            <p className="mt-0.5 text-xs text-slate-500">
                              {primaryContact?.value ?? "No contact details"}
                            </p>
                            {lead.archivedAt ? (
                              <span className="mt-1 inline-flex items-center gap-1 text-[0.62rem] font-semibold text-slate-400">
                                <Archive className="size-3" /> Archived
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </td>
                      <td>
                        <StatusBadge status={lead.status} />
                      </td>
                      <td>
                        <span className="text-xs text-slate-600">
                          {lead.assignedTo?.name ?? "Unassigned"}
                        </span>
                      </td>
                      <td>
                        {latestConsent ? (
                          <div>
                            <p className="text-xs font-semibold text-slate-700">
                              {titleCaseEnum(latestConsent.status)}
                            </p>
                            <p className="mt-0.5 text-[0.68rem] text-slate-400">
                              {titleCaseEnum(latestConsent.method)}
                            </p>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">
                            Unknown
                          </span>
                        )}
                      </td>
                      <td>
                        {nextTask ? (
                          <div>
                            <p className="text-xs font-medium text-slate-700">
                              {nextTask.title}
                            </p>
                            <p className="mt-0.5 text-[0.66rem] text-slate-400">
                              {formatDate(nextTask.dueAt, {
                                month: "short",
                                day: "numeric",
                                hour: "numeric",
                                minute: "2-digit",
                              })}
                            </p>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">
                            No open task
                          </span>
                        )}
                      </td>
                      <td>
                        <span className="text-xs text-slate-500">
                          {formatDate(lead.updatedAt, {
                            month: "short",
                            day: "numeric",
                          })}
                        </span>
                      </td>
                      <td>
                        <Link
                          href={`/dashboard/leads/${lead.id}`}
                          className="focus-ring grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          aria-label={`Manage ${lead.firstName} ${lead.lastName}`}
                        >
                          <ChevronRight className="size-4" />
                        </Link>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={7}>
                    <div className="py-10 text-center">
                      <p className="text-sm font-semibold text-slate-700">
                        No leads match these filters
                      </p>
                      <p className="mt-1 text-xs text-slate-400">
                        Adjust the filters or create a new Texas lead.
                      </p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-col gap-3 border-t border-[var(--line)] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-slate-500">
            {pagination.filteredCount} matching lead
            {pagination.filteredCount === 1 ? "" : "s"} · Page {pagination.page}{" "}
            of {pagination.pageCount}
          </p>
          <nav aria-label="Lead pagination" className="flex items-center gap-2">
            <PaginationLink
              query={query}
              page={pagination.page - 1}
              disabled={pagination.page <= 1}
              label="Previous"
              icon={ChevronLeft}
            />
            <PaginationLink
              query={query}
              page={pagination.page + 1}
              disabled={pagination.page >= pagination.pageCount}
              label="Next"
              icon={ChevronRight}
            />
          </nav>
        </div>
      </section>

      <div className="dashboard-grid mb-4">
        <section
          id="activity"
          className="card scroll-mt-6 px-5 py-5"
          aria-labelledby="recent-activity-title"
        >
          <div className="mb-5">
            <p className="eyebrow mb-1.5">Immutable timeline</p>
            <h2
              id="recent-activity-title"
              className="text-lg font-semibold tracking-tight text-slate-900"
            >
              Recent activity
            </h2>
          </div>
          <ol className="grid gap-x-6 md:grid-cols-2">
            {recentActivity.map((activity) => (
              <li
                key={activity.id}
                className="flex gap-3 border-b border-slate-100 py-3"
              >
                <span className="mt-1.5 size-2.5 shrink-0 rounded-full bg-[var(--accent)]" />
                <div>
                  <Link
                    href={`/dashboard/leads/${activity.leadId}`}
                    className="text-xs leading-5 font-medium text-slate-700 hover:text-[var(--brand)]"
                  >
                    {activity.summary}
                  </Link>
                  <p className="mt-1 text-[0.64rem] text-slate-400">
                    {formatDate(activity.occurredAt, {
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    })}{" "}
                    ·{" "}
                    {activity.actorUser?.name ??
                      titleCaseEnum(activity.actorType)}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="card px-5 py-5" aria-labelledby="tasks-title">
          <div className="mb-5">
            <p className="eyebrow mb-1.5">Central Time</p>
            <h2
              id="tasks-title"
              className="text-lg font-semibold tracking-tight text-slate-900"
            >
              Upcoming tasks
            </h2>
          </div>
          <ol className="space-y-3">
            {upcomingTasks.length ? (
              upcomingTasks.map((task) => (
                <li
                  key={task.id}
                  className="rounded-xl border border-slate-200 bg-[#fbfcf9] p-3"
                >
                  <Link
                    href={`/dashboard/leads/${task.leadId}`}
                    className="text-xs font-semibold text-slate-700 hover:text-[var(--brand)]"
                  >
                    {task.title}
                  </Link>
                  <p className="mt-1 text-[0.65rem] text-slate-400">
                    {task.lead.firstName} {task.lead.lastName} ·{" "}
                    {formatDate(task.dueAt, {
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    })}
                  </p>
                </li>
              ))
            ) : (
              <p className="text-xs text-slate-400">No upcoming tasks.</p>
            )}
          </ol>
        </section>
      </div>

      <section id="integrations" className="card scroll-mt-6 p-5 sm:p-6">
        <div className="mb-5 flex items-end justify-between">
          <div>
            <p className="eyebrow mb-1.5">Deferred integrations</p>
            <h2 className="text-lg font-semibold tracking-tight text-slate-900">
              Future automation
            </h2>
          </div>
          <p className="text-xs text-slate-400">No connections active</p>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <IntegrationCard
            icon={PhoneCall}
            name="Twilio"
            purpose="Calling remains deferred"
          />
          <IntegrationCard
            icon={Radio}
            name="OpenAI Realtime"
            purpose="Voice conversations remain deferred"
          />
          <IntegrationCard
            icon={DatabaseZap}
            name="AgencyZoom"
            purpose="CRM synchronization remains deferred"
          />
        </div>
      </section>
    </main>
  );
}

type IconComponent = React.ComponentType<{ className?: string }>;

function MetricCard({
  label,
  value,
  detail,
  icon: Icon,
  tone,
}: {
  label: string;
  value: number;
  detail: string;
  icon: IconComponent;
  tone: "green" | "blue" | "amber" | "violet" | "cyan";
}) {
  const tones = {
    green: "bg-emerald-50 text-emerald-700",
    blue: "bg-blue-50 text-blue-700",
    amber: "bg-amber-50 text-amber-700",
    violet: "bg-violet-50 text-violet-700",
    cyan: "bg-cyan-50 text-cyan-700",
  };

  return (
    <article className="card p-5">
      <div className="mb-5 flex items-start justify-between">
        <span
          className={`grid size-9 place-items-center rounded-xl ${tones[tone]}`}
        >
          <Icon className="size-[1.05rem]" />
        </span>
        <ArrowRight className="size-3.5 -rotate-45 text-slate-300" />
      </div>
      <p className="text-[1.8rem] leading-none font-semibold tracking-[-0.05em] text-slate-900">
        {value}
      </p>
      <p className="mt-2 text-xs font-semibold text-slate-700">{label}</p>
      <p className="mt-1 text-[0.68rem] text-slate-400">{detail}</p>
    </article>
  );
}

function FilterSelect({
  name,
  label,
  defaultValue,
  options,
}: {
  name: string;
  label: string;
  defaultValue?: string;
  options: { value: string; label: string }[];
}) {
  return (
    <label className="min-w-0">
      <span className="sr-only">{label}</span>
      <select
        name={name}
        defaultValue={defaultValue ?? ""}
        className="form-control"
      >
        <option value="">{label}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function PaginationLink({
  query,
  page,
  disabled,
  label,
  icon: Icon,
}: {
  query: LeadListQuery;
  page: number;
  disabled: boolean;
  label: string;
  icon: IconComponent;
}) {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value && key !== "page") params.set(key, value);
  });
  params.set("page", String(page));

  if (disabled) {
    return (
      <span className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-300">
        <Icon className="size-3.5" />
        {label}
      </span>
    );
  }

  return (
    <Link
      href={`/dashboard?${params.toString()}`}
      className="focus-ring inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
    >
      <Icon className="size-3.5" />
      {label}
    </Link>
  );
}

function IntegrationCard({
  icon: Icon,
  name,
  purpose,
}: {
  icon: IconComponent;
  name: string;
  purpose: string;
}) {
  return (
    <article className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-[#fbfcf9] p-4">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white text-[var(--brand)] shadow-sm ring-1 ring-slate-200/70">
        <Icon className="size-[1.05rem]" />
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-semibold text-slate-800">{name}</h3>
        <p className="mt-1 text-[0.68rem] text-slate-500">{purpose}</p>
      </div>
    </article>
  );
}

function OperationQueue({
  title,
  icon: Icon,
  empty,
  items,
}: {
  title: string;
  icon: IconComponent;
  empty: string;
  items: Array<{
    id: string;
    leadId: string;
    title: string;
    detail: string;
    status: string;
  }>;
}) {
  return (
    <article className="p-5 sm:p-6">
      <div className="mb-4 flex items-center gap-2">
        <span className="grid size-8 place-items-center rounded-lg bg-emerald-50 text-[var(--brand)]">
          <Icon className="size-4" />
        </span>
        <h3 className="text-sm font-semibold text-slate-800">{title}</h3>
      </div>
      {items.length ? (
        <ol className="space-y-2">
          {items.map((item) => (
            <li key={item.id}>
              <Link
                href={`/dashboard/leads/${item.leadId}#ava-operating-framework`}
                className="focus-ring block rounded-xl border border-slate-200 bg-[#fbfcf9] p-3 hover:border-emerald-200"
              >
                <div className="flex items-start justify-between gap-3">
                  <p className="line-clamp-2 text-xs font-semibold text-slate-700">
                    {item.title}
                  </p>
                  <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[0.58rem] font-bold tracking-wide text-slate-500 ring-1 ring-slate-200">
                    {item.status}
                  </span>
                </div>
                <p className="mt-1 text-[0.65rem] text-slate-400">
                  {item.detail}
                </p>
              </Link>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-xs text-slate-400">{empty}</p>
      )}
    </article>
  );
}
