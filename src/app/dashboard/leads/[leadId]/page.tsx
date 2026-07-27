import {
  ArrowLeft,
  Bot,
  CalendarClock,
  CarFront,
  CheckCircle2,
  Clock3,
  FileClock,
  Home,
  Mail,
  PencilLine,
  Phone,
  PhoneCall,
  ShieldCheck,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ConsentBadge, StatusBadge } from "@/components/status-badge";
import { AvaOperatingPanel } from "@/components/ava-operating-panel";
import { LeadOperations } from "@/components/lead-operations";
import { LeadDecisionPanel } from "@/components/lead-decision-panel";
import { requireAgencyContext } from "@/lib/auth/agency-context";
import {
  getAgencyMembers,
  getAvaOperatingConfiguration,
  getLeadDetail,
} from "@/lib/data/dashboard";
import { formatDate, initials, titleCaseEnum } from "@/lib/presentation";

type LeadDetailPageProps = {
  params: Promise<{ leadId: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
};

export async function generateMetadata({
  params,
}: LeadDetailPageProps): Promise<Metadata> {
  const context = await requireAgencyContext();
  const { leadId } = await params;
  const lead = await getLeadDetail(context, leadId);
  return { title: lead ? `${lead.firstName} ${lead.lastName}` : "Lead" };
}

export default async function LeadDetailPage({
  params,
  searchParams,
}: LeadDetailPageProps) {
  const context = await requireAgencyContext();
  const [{ leadId }, query] = await Promise.all([params, searchParams]);
  const [lead, members, avaConfiguration] = await Promise.all([
    getLeadDetail(context, leadId),
    getAgencyMembers(context),
    getAvaOperatingConfiguration(context),
  ]);

  if (!lead) {
    notFound();
  }

  return (
    <main className="mx-auto w-full max-w-[96rem] px-5 py-6 sm:px-7 sm:py-8 xl:px-10">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/dashboard"
          className="focus-ring inline-flex items-center gap-2 rounded-lg text-xs font-semibold text-slate-500 hover:text-[var(--brand)]"
        >
          <ArrowLeft className="size-3.5" />
          Back to Texas lead operations
        </Link>
        {!lead.archivedAt ? (
          <Link
            href={`/dashboard/leads/${lead.id}/edit`}
            className="button-secondary"
          >
            <PencilLine className="size-3.5" />
            Edit profile
          </Link>
        ) : null}
      </div>

      {query.notice ? <Message tone="notice" text={query.notice} /> : null}
      {query.error ? <Message tone="error" text={query.error} /> : null}

      <header className="card mb-4 overflow-hidden">
        <div className="flex flex-col justify-between gap-5 px-5 py-6 sm:flex-row sm:items-center sm:px-7">
          <div className="flex items-center gap-4">
            <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-sm font-bold text-[var(--brand)]">
              {initials(lead.firstName, lead.lastName)}
            </span>
            <div>
              <div className="mb-1.5 flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-semibold tracking-[-0.04em] text-slate-900">
                  {lead.firstName} {lead.lastName}
                </h1>
                <StatusBadge status={lead.status} />
                {lead.archivedAt ? (
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[0.67rem] font-bold text-slate-500">
                    Archived
                  </span>
                ) : null}
              </div>
              <p className="text-xs text-slate-500">
                {lead.source ?? "Source not recorded"} ·{" "}
                {lead.texasCounty ? `${lead.texasCounty} County · ` : ""}
                Added {formatDate(lead.createdAt)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-[#fafbf7] px-4 py-3">
            <ShieldCheck className="size-4 text-[var(--brand)]" />
            <div>
              <p className="eyebrow">Agency authorization</p>
              <p className="text-xs font-semibold text-slate-700">
                {lead.agency.name}
              </p>
              <p className="mt-0.5 text-[0.62rem] text-slate-400">
                {context.userName} · {titleCaseEnum(context.role)}
              </p>
            </div>
          </div>
        </div>
        <div className="border-t border-[var(--line)] bg-amber-50/50 px-5 py-3 sm:px-7">
          <p className="text-[0.68rem] leading-5 text-amber-900">
            Texas operations only. Contact details never imply permission;
            communication consent is append-only and method-specific.
          </p>
        </div>
      </header>

      <div className="detail-grid">
        <div className="min-w-0 space-y-4">
          <section className="card p-5 sm:p-6">
            <SectionHeader
              eyebrow="Lead profile"
              title="Contact & assignment"
              icon={Mail}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              {lead.contacts.map((contact) => (
                <article
                  key={contact.id}
                  className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-[#fbfcf9] p-4"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white text-slate-500 ring-1 ring-slate-200/70">
                    {contact.method === "EMAIL" ? (
                      <Mail className="size-4" />
                    ) : (
                      <Phone className="size-4" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <p className="eyebrow">
                      {titleCaseEnum(contact.method)}
                      {contact.isPrimary ? " · Primary" : ""}
                    </p>
                    <p className="mt-1 text-sm font-medium break-words text-slate-800">
                      {contact.value}
                    </p>
                    <p className="mt-1 text-[0.65rem] text-slate-400">
                      {contact.verifiedAt
                        ? `Verified ${formatDate(contact.verifiedAt)}`
                        : "Not verified"}
                    </p>
                  </div>
                </article>
              ))}
            </div>
            <div className="mt-5 grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-4">
              <Value
                label="Assigned to"
                value={lead.assignedTo?.name ?? "Unassigned"}
              />
              <Value
                label="Texas county"
                value={lead.texasCounty ?? "Not collected"}
              />
              <Value label="Version" value={String(lead.version)} />
              <Value
                label="Next callback"
                value={
                  lead.nextCallbackAt
                    ? formatDate(lead.nextCallbackAt, {
                        month: "short",
                        day: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                      })
                    : "Not scheduled"
                }
              />
            </div>
          </section>

          <section className="card p-5 sm:p-6">
            <SectionHeader
              eyebrow="Append-only history"
              title="Consent records"
              icon={CheckCircle2}
            />
            <div className="space-y-3">
              {lead.consentRecords.length ? (
                lead.consentRecords.map((consent) => (
                  <article
                    key={consent.id}
                    className="rounded-2xl border border-slate-200 p-4"
                  >
                    <div className="flex flex-col justify-between gap-3 sm:flex-row">
                      <div>
                        <div className="mb-2 flex items-center gap-2">
                          <ConsentBadge status={consent.status} />
                          <span className="text-xs font-semibold text-slate-700">
                            {titleCaseEnum(consent.method)}
                          </span>
                        </div>
                        <p className="text-xs leading-5 text-slate-600">
                          {consent.notes ?? "No additional note."}
                        </p>
                      </div>
                      <p className="text-[0.65rem] text-slate-400">
                        {formatDate(consent.capturedAt, {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                          hour: "numeric",
                          minute: "2-digit",
                        })}
                        <br />
                        {consent.source} ·{" "}
                        {consent.createdByUser?.name ??
                          titleCaseEnum(consent.actorType)}
                      </p>
                    </div>
                  </article>
                ))
              ) : (
                <Empty text="No consent record exists. Treat consent as unknown." />
              )}
            </div>
          </section>

          <section className="intake-grid">
            <SummaryCard title="Auto intake" icon={CarFront}>
              <Value
                label="Completion"
                value={titleCaseEnum(
                  lead.autoIntake?.completionState ?? "NOT_STARTED",
                )}
              />
              <p className="mt-4 text-xs text-slate-500">
                {lead.autoIntake?.drivers.length ?? 0} driver
                {(lead.autoIntake?.drivers.length ?? 0) === 1 ? "" : "s"} ·{" "}
                {lead.autoIntake?.vehicles.length ?? 0} vehicle
                {(lead.autoIntake?.vehicles.length ?? 0) === 1 ? "" : "s"}
              </p>
              <div className="mt-4 space-y-2">
                {lead.autoIntake?.drivers.map((driver) => (
                  <p
                    key={driver.id}
                    className="rounded-lg bg-slate-50 p-2 text-xs"
                  >
                    {driver.firstName} {driver.lastName} · TX license{" "}
                    {titleCaseEnum(driver.licenseNumberState)}
                  </p>
                ))}
                {lead.autoIntake?.vehicles.map((vehicle) => (
                  <p
                    key={vehicle.id}
                    className="rounded-lg bg-slate-50 p-2 text-xs"
                  >
                    {vehicle.year ?? titleCaseEnum(vehicle.yearState)}{" "}
                    {vehicle.make ?? titleCaseEnum(vehicle.makeState)}{" "}
                    {vehicle.model ?? titleCaseEnum(vehicle.modelState)}
                  </p>
                ))}
              </div>
            </SummaryCard>

            <SummaryCard title="Texas home intake" icon={Home}>
              <Value
                label="Completion"
                value={titleCaseEnum(
                  lead.homeIntake?.completionState ?? "NOT_STARTED",
                )}
              />
              <div className="mt-4 grid grid-cols-2 gap-4">
                <Value
                  label="Property"
                  value={
                    lead.homeIntake?.propertyAddressLine1 ??
                    titleCaseEnum(
                      lead.homeIntake?.propertyAddressState ?? "NOT_ASKED",
                    )
                  }
                />
                <Value
                  label="City"
                  value={
                    lead.homeIntake?.propertyCity ??
                    titleCaseEnum(
                      lead.homeIntake?.propertyCityState ?? "NOT_ASKED",
                    )
                  }
                />
                <Value
                  label="County"
                  value={
                    lead.homeIntake?.texasCounty ??
                    titleCaseEnum(
                      lead.homeIntake?.texasCountyState ?? "NOT_ASKED",
                    )
                  }
                />
                <Value label="State" value="Texas" />
              </div>
            </SummaryCard>
          </section>

          <LeadDecisionPanel lead={lead} />

          <AvaOperatingPanel
            lead={lead}
            members={members}
            configuration={avaConfiguration}
          />

          <LeadOperations lead={lead} members={members} />
        </div>

        <aside className="space-y-4">
          <section className="card p-5">
            <SectionHeader
              eyebrow="Upcoming work"
              title="Tasks"
              icon={CalendarClock}
            />
            <div className="space-y-3">
              {lead.tasks.length ? (
                lead.tasks.map((task) => (
                  <article
                    key={task.id}
                    className="rounded-xl border border-slate-200 p-3"
                  >
                    <p className="text-xs font-semibold text-slate-700">
                      {task.title}
                    </p>
                    <p className="mt-1 text-[0.64rem] text-slate-400">
                      {titleCaseEnum(task.status)} ·{" "}
                      {formatDate(task.dueAt, {
                        month: "short",
                        day: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </p>
                  </article>
                ))
              ) : (
                <Empty text="No tasks scheduled." />
              )}
            </div>
          </section>

          <section className="card p-5">
            <SectionHeader
              eyebrow="Immutable history"
              title="Business timeline"
              icon={Clock3}
            />
            <Timeline
              entries={lead.timelineEvents.map((event) => ({
                id: event.id,
                summary: event.summary,
                date: event.occurredAt,
                actor: event.actorUser?.name ?? titleCaseEnum(event.actorType),
              }))}
            />
          </section>

          <section className="card p-5">
            <SectionHeader
              eyebrow="Reconstructable change log"
              title="Audit history"
              icon={FileClock}
            />
            <Timeline
              entries={lead.auditEvents.map((event) => ({
                id: event.id,
                summary: event.summary,
                date: event.occurredAt,
                actor: event.actorUser?.name ?? titleCaseEnum(event.actorType),
              }))}
            />
          </section>

          <section className="card p-5">
            <SectionHeader
              eyebrow="Deferred"
              title="Call history"
              icon={PhoneCall}
            />
            <div className="rounded-xl border border-blue-100 bg-blue-50 p-3">
              <div className="flex gap-2">
                <Bot className="mt-0.5 size-3.5 shrink-0 text-blue-700" />
                <p className="text-[0.67rem] leading-5 text-blue-900">
                  {lead.calls.length} fictional historical record
                  {lead.calls.length === 1 ? "" : "s"}. Twilio and AI calling
                  remain unimplemented.
                </p>
              </div>
            </div>
          </section>
        </aside>
      </div>
    </main>
  );
}

function Message({ tone, text }: { tone: "notice" | "error"; text: string }) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={`mb-4 rounded-xl border px-4 py-3 text-xs font-medium ${
        tone === "error"
          ? "border-red-200 bg-red-50 text-red-700"
          : "border-emerald-200 bg-emerald-50 text-emerald-700"
      }`}
    >
      {text}
    </p>
  );
}

type IconComponent = React.ComponentType<{ className?: string }>;

function SectionHeader({
  eyebrow,
  title,
  icon: Icon,
}: {
  eyebrow: string;
  title: string;
  icon: IconComponent;
}) {
  return (
    <div className="mb-5 flex items-center justify-between">
      <div>
        <p className="eyebrow mb-1.5">{eyebrow}</p>
        <h2 className="text-lg font-semibold tracking-tight text-slate-900">
          {title}
        </h2>
      </div>
      <span className="grid size-9 place-items-center rounded-xl bg-slate-50 text-slate-400">
        <Icon className="size-4" />
      </span>
    </div>
  );
}

function SummaryCard({
  title,
  icon: Icon,
  children,
}: {
  title: string;
  icon: IconComponent;
  children: React.ReactNode;
}) {
  return (
    <section className="card p-5 sm:p-6">
      <div className="mb-5 flex items-center gap-3">
        <span className="grid size-10 place-items-center rounded-xl bg-emerald-50 text-[var(--brand)]">
          <Icon className="size-4" />
        </span>
        <div>
          <p className="eyebrow">Structured intake</p>
          <h2 className="mt-1 text-base font-semibold text-slate-800">
            {title}
          </h2>
        </div>
      </div>
      {children}
    </section>
  );
}

function Value({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="eyebrow">{label}</p>
      <p className="mt-1.5 text-xs font-medium text-slate-700">{value}</p>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-4 text-center text-[0.68rem] text-slate-500">
      {text}
    </p>
  );
}

function Timeline({
  entries,
}: {
  entries: { id: string; summary: string; date: Date; actor: string }[];
}) {
  if (!entries.length) {
    return <Empty text="No history available." />;
  }

  return (
    <ol>
      {entries.map((entry, index) => (
        <li key={entry.id} className="relative flex gap-3 pb-5 last:pb-0">
          {index < entries.length - 1 ? (
            <span className="absolute top-4 bottom-0 left-[0.31rem] w-px bg-slate-200" />
          ) : null}
          <span className="relative mt-1.5 size-2.5 shrink-0 rounded-full bg-[var(--accent)] ring-4 ring-white" />
          <div>
            <p className="text-xs leading-5 font-medium text-slate-700">
              {entry.summary}
            </p>
            <p className="mt-1 text-[0.64rem] text-slate-400">
              {formatDate(entry.date, {
                month: "short",
                day: "numeric",
                hour: "numeric",
                minute: "2-digit",
              })}{" "}
              · {entry.actor}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
