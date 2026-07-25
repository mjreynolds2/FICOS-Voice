import {
  ArrowRight,
  CalendarCheck2,
  CheckCircle2,
  ChevronRight,
  CircleGauge,
  Clock3,
  DatabaseZap,
  PhoneCall,
  Radio,
  ShieldCheck,
  Sparkles,
  UsersRound,
} from "lucide-react";
import Link from "next/link";
import { StatusBadge } from "@/components/status-badge";
import { getDashboardData } from "@/lib/data/dashboard";
import { formatDate, initials, titleCaseEnum } from "@/lib/presentation";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const {
    agency,
    agencies,
    leads,
    statusCounts,
    recentActivity,
    affirmativeConsentCount,
  } = await getDashboardData();
  const appointmentCount =
    statusCounts.find((item) => item.status === "APPOINTMENT_SET")?._count
      ._all ?? 0;
  const partialIntakeCount = leads.filter(
    (lead) =>
      lead.autoIntake?.completionState === "PARTIAL" ||
      lead.homeIntake?.completionState === "PARTIAL",
  ).length;

  return (
    <main className="mx-auto w-full max-w-[94rem] px-5 py-6 sm:px-7 sm:py-8 xl:px-10">
      <div className="mb-8 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
        <div>
          <div className="mb-2 flex items-center gap-2">
            <span className="eyebrow">Lead operations</span>
            <span className="size-1 rounded-full bg-[var(--accent)]" />
            <span className="text-xs text-slate-500">Read-only milestone</span>
          </div>
          <h1 className="text-[2rem] font-semibold tracking-[-0.045em] text-slate-900 sm:text-[2.35rem]">
            Good afternoon, Morgan.
          </h1>
          <p className="mt-2 max-w-xl text-sm leading-6 text-slate-500">
            A clear view of intake progress, permission status, and recent lead
            activity.
          </p>
        </div>

        <div className="card flex min-w-64 items-center gap-3 rounded-2xl px-4 py-3">
          <span className="grid size-9 place-items-center rounded-xl bg-emerald-50 text-[var(--brand)]">
            <ShieldCheck className="size-[1.05rem]" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="eyebrow">Selected agency</p>
            <p className="truncate text-sm font-semibold text-slate-800">
              {agency.name}
            </p>
          </div>
          <span className="rounded-full bg-slate-100 px-2 py-1 text-[0.65rem] font-semibold text-slate-500">
            {agencies.length} agencies
          </span>
        </div>
      </div>

      <section aria-label="Lead summary" className="metric-grid mb-4">
        <MetricCard
          label="Total leads"
          value={leads.length}
          detail="In selected agency"
          icon={UsersRound}
          tone="green"
        />
        <MetricCard
          label="Affirmed consent"
          value={affirmativeConsentCount}
          detail="Explicit records only"
          icon={CheckCircle2}
          tone="blue"
        />
        <MetricCard
          label="Appointments"
          value={appointmentCount}
          detail="Current lead status"
          icon={CalendarCheck2}
          tone="amber"
        />
        <MetricCard
          label="Partial intake"
          value={partialIntakeCount}
          detail="Needs more details"
          icon={CircleGauge}
          tone="violet"
        />
      </section>

      <div className="dashboard-grid mb-4">
        <section
          id="leads"
          className="card min-w-0 scroll-mt-6 overflow-hidden"
        >
          <div className="flex flex-col gap-4 border-b border-[var(--line)] px-5 py-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="eyebrow mb-1.5">Pipeline</p>
              <h2 className="text-lg font-semibold tracking-tight text-slate-900">
                Active leads
              </h2>
            </div>
            <div
              aria-label="Lead status summary"
              className="flex flex-wrap gap-1.5"
            >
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

          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Lead</th>
                  <th>Status</th>
                  <th>Consent</th>
                  <th>Intake</th>
                  <th>Added</th>
                  <th>
                    <span className="sr-only">Open</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {leads.map((lead) => {
                  const primaryContact = lead.contacts[0];
                  const latestConsent = lead.consentRecords[0];
                  const intakeStates = [
                    lead.autoIntake?.completionState,
                    lead.homeIntake?.completionState,
                  ].filter(Boolean);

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
                          </div>
                        </div>
                      </td>
                      <td>
                        <StatusBadge status={lead.status} />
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
                            No record
                          </span>
                        )}
                      </td>
                      <td>
                        <div className="flex items-center gap-1.5">
                          {intakeStates.length ? (
                            intakeStates.map((state, index) => (
                              <span
                                key={`${state}-${index}`}
                                className="size-2 rounded-full bg-amber-400"
                                title={titleCaseEnum(state ?? "")}
                              />
                            ))
                          ) : (
                            <span className="text-xs text-slate-400">
                              Not started
                            </span>
                          )}
                        </div>
                      </td>
                      <td>
                        <span className="text-xs text-slate-500">
                          {formatDate(lead.createdAt, {
                            month: "short",
                            day: "numeric",
                          })}
                        </span>
                      </td>
                      <td>
                        <Link
                          href={`/dashboard/leads/${lead.id}`}
                          className="focus-ring grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          aria-label={`View ${lead.firstName} ${lead.lastName}`}
                        >
                          <ChevronRight className="size-4" />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section
          id="activity"
          className="card scroll-mt-6 px-5 py-5"
          aria-labelledby="recent-activity-title"
        >
          <div className="mb-5 flex items-center justify-between">
            <div>
              <p className="eyebrow mb-1.5">Audit trail</p>
              <h2
                id="recent-activity-title"
                className="text-lg font-semibold tracking-tight text-slate-900"
              >
                Recent activity
              </h2>
            </div>
            <Clock3 className="size-4 text-slate-400" />
          </div>
          <ol className="space-y-0">
            {recentActivity.map((activity, index) => (
              <li
                key={activity.id}
                className="relative flex gap-3 pb-5 last:pb-0"
              >
                {index < recentActivity.length - 1 ? (
                  <span className="absolute top-5 bottom-0 left-[0.43rem] w-px bg-slate-200" />
                ) : null}
                <span className="relative mt-1.5 size-3.5 shrink-0 rounded-full border-[3px] border-white bg-[var(--accent)] shadow-[0_0_0_1px_#e2e5dc]" />
                <div>
                  <p className="text-xs leading-5 font-medium text-slate-700">
                    {activity.summary}
                  </p>
                  <p className="mt-1 text-[0.66rem] text-slate-400">
                    {formatDate(activity.occurredAt, {
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    })}
                    {activity.lead
                      ? ` · ${activity.lead.firstName} ${activity.lead.lastName}`
                      : ""}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      </div>

      <section id="integrations" className="card scroll-mt-6 p-5 sm:p-6">
        <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="eyebrow mb-1.5">Future workflow</p>
            <h2 className="text-lg font-semibold tracking-tight text-slate-900">
              Automation readiness
            </h2>
          </div>
          <p className="text-xs text-slate-400">
            Placeholders · no connections active
          </p>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <IntegrationCard
            icon={PhoneCall}
            name="Twilio"
            purpose="Call transport and live transfer"
          />
          <IntegrationCard
            icon={Radio}
            name="OpenAI Realtime"
            purpose="Ava voice conversations"
          />
          <IntegrationCard
            icon={DatabaseZap}
            name="AgencyZoom"
            purpose="Lead intake and CRM synchronization"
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
  tone: "green" | "blue" | "amber" | "violet";
}) {
  const tones = {
    green: "bg-emerald-50 text-emerald-700",
    blue: "bg-blue-50 text-blue-700",
    amber: "bg-amber-50 text-amber-700",
    violet: "bg-violet-50 text-violet-700",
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
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold text-slate-800">{name}</h3>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[0.58rem] font-bold tracking-wide text-slate-500 uppercase">
            Planned
          </span>
        </div>
        <p className="mt-1 text-[0.68rem] text-slate-500">{purpose}</p>
      </div>
      <Sparkles className="size-3.5 text-[var(--accent)]" />
    </article>
  );
}
