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
  Phone,
  PhoneCall,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ConsentBadge, StatusBadge } from "@/components/status-badge";
import { getLeadDetail } from "@/lib/data/dashboard";
import { formatDate, initials, titleCaseEnum } from "@/lib/presentation";

type LeadDetailPageProps = {
  params: Promise<{ leadId: string }>;
};

export async function generateMetadata({
  params,
}: LeadDetailPageProps): Promise<Metadata> {
  const { leadId } = await params;
  const lead = await getLeadDetail(leadId);

  return {
    title: lead ? `${lead.firstName} ${lead.lastName}` : "Lead",
  };
}

export default async function LeadDetailPage({ params }: LeadDetailPageProps) {
  const { leadId } = await params;
  const lead = await getLeadDetail(leadId);

  if (!lead) {
    notFound();
  }

  return (
    <main className="mx-auto w-full max-w-[94rem] px-5 py-6 sm:px-7 sm:py-8 xl:px-10">
      <Link
        href="/dashboard"
        className="focus-ring mb-6 inline-flex items-center gap-2 rounded-lg text-xs font-semibold text-slate-500 hover:text-[var(--brand)]"
      >
        <ArrowLeft className="size-3.5" />
        Back to all leads
      </Link>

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
              </div>
              <p className="text-xs text-slate-500">
                {lead.source ?? "Source not recorded"} · Added{" "}
                {formatDate(lead.createdAt)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-[#fafbf7] px-4 py-3">
            <ShieldCheck className="size-4 text-[var(--brand)]" />
            <div>
              <p className="eyebrow">Agency context</p>
              <p className="text-xs font-semibold text-slate-700">
                {lead.agency.name}
              </p>
            </div>
          </div>
        </div>
        <div className="border-t border-[var(--line)] bg-amber-50/50 px-5 py-3 sm:px-7">
          <p className="text-[0.68rem] leading-5 text-amber-900">
            Read-only Milestone 1 view. Contact details do not imply permission
            to call, text, or email; use the explicit consent history below.
          </p>
        </div>
      </header>

      <div className="detail-grid">
        <div className="min-w-0 space-y-4">
          <section className="card p-5 sm:p-6" aria-labelledby="contact-title">
            <SectionHeader
              eyebrow="Lead profile"
              title="Contact & assignment"
              id="contact-title"
              icon={UserRound}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              {lead.contacts.map((contact) => (
                <div
                  key={contact.id}
                  className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-[#fbfcf9] p-4"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white text-slate-500 shadow-sm ring-1 ring-slate-200/70">
                    {contact.method === "EMAIL" ? (
                      <Mail className="size-4" />
                    ) : (
                      <Phone className="size-4" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="eyebrow">{titleCaseEnum(contact.method)}</p>
                      {contact.isPrimary ? (
                        <span className="text-[0.6rem] font-semibold text-emerald-700">
                          Primary
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 text-sm font-medium break-words text-slate-800">
                      {contact.value}
                    </p>
                    <p className="mt-1 text-[0.67rem] text-slate-400">
                      {contact.verifiedAt
                        ? `Verified ${formatDate(contact.verifiedAt)}`
                        : "Not verified"}
                    </p>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-4 grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-3">
              <ValueRow
                label="Assigned to"
                value={lead.assignedTo?.name ?? "Unassigned"}
              />
              <ValueRow label="Source" value={lead.source ?? "Not collected"} />
              <ValueRow
                label="Last contacted"
                value={
                  lead.lastContactedAt
                    ? formatDate(lead.lastContactedAt, {
                        month: "short",
                        day: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                      })
                    : "No contact recorded"
                }
              />
            </div>
          </section>

          <section className="card p-5 sm:p-6" aria-labelledby="consent-title">
            <SectionHeader
              eyebrow="Permission history"
              title="Consent visibility"
              id="consent-title"
              icon={CheckCircle2}
            />
            {lead.consentRecords.length ? (
              <div className="space-y-3">
                {lead.consentRecords.map((consent) => (
                  <article
                    key={consent.id}
                    className="rounded-2xl border border-slate-200 p-4"
                  >
                    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                      <div>
                        <div className="mb-2 flex flex-wrap items-center gap-2">
                          <ConsentBadge status={consent.status} />
                          <span className="text-xs font-semibold text-slate-700">
                            {titleCaseEnum(consent.method)}
                          </span>
                          {consent.contact ? (
                            <span className="text-xs text-slate-400">
                              {consent.contact.value}
                            </span>
                          ) : null}
                        </div>
                        <p className="text-xs leading-5 text-slate-600">
                          {consent.notes ?? "No additional consent note."}
                        </p>
                      </div>
                      <div className="shrink-0 text-left sm:text-right">
                        <p className="text-[0.67rem] font-semibold text-slate-600">
                          {formatDate(consent.capturedAt, {
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                            hour: "numeric",
                            minute: "2-digit",
                          })}
                        </p>
                        <p className="mt-1 text-[0.65rem] text-slate-400">
                          {consent.source} · {titleCaseEnum(consent.actorType)}
                        </p>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <EmptyState text="No consent record exists. Treat permission as unknown." />
            )}
          </section>

          <section className="intake-grid" aria-label="Intake summaries">
            <IntakeCard
              title="Auto intake"
              icon={CarFront}
              state={lead.autoIntake?.completionState ?? "NOT_STARTED"}
            >
              {lead.autoIntake ? (
                <>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-4">
                    <ValueRow
                      label="Currently insured"
                      value={answer(
                        lead.autoIntake.currentlyInsured === null
                          ? null
                          : lead.autoIntake.currentlyInsured
                            ? "Yes"
                            : "No",
                        lead.autoIntake.currentlyInsuredUnknown,
                      )}
                    />
                    <ValueRow
                      label="Carrier"
                      value={answer(
                        lead.autoIntake.currentCarrier,
                        lead.autoIntake.currentCarrierUnknown,
                      )}
                    />
                    <ValueRow
                      label="Policy expiration"
                      value={answer(
                        lead.autoIntake.policyExpirationDate
                          ? formatDate(lead.autoIntake.policyExpirationDate)
                          : null,
                        lead.autoIntake.policyExpirationUnknown,
                      )}
                    />
                    <ValueRow
                      label="Desired effective"
                      value={answer(
                        lead.autoIntake.desiredEffectiveDate
                          ? formatDate(lead.autoIntake.desiredEffectiveDate)
                          : null,
                        lead.autoIntake.desiredEffectiveUnknown,
                      )}
                    />
                  </div>

                  <div className="mt-5 border-t border-slate-100 pt-4">
                    <p className="eyebrow mb-3">
                      Drivers · {lead.autoIntake.drivers.length}
                    </p>
                    {lead.autoIntake.drivers.map((driver) => (
                      <div
                        key={driver.id}
                        className="mb-2 rounded-xl bg-slate-50 p-3 last:mb-0"
                      >
                        <p className="text-xs font-semibold text-slate-700">
                          {driver.firstName} {driver.lastName}
                          {driver.isPrimary ? " · Primary" : ""}
                        </p>
                        <p className="mt-1 text-[0.66rem] text-slate-500">
                          License state:{" "}
                          {answer(
                            driver.licenseState,
                            driver.licenseStateUnknown,
                          )}{" "}
                          · Number:{" "}
                          {answer(
                            driver.licenseNumber,
                            driver.licenseNumberUnknown,
                          )}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="mt-5 border-t border-slate-100 pt-4">
                    <p className="eyebrow mb-3">
                      Vehicles · {lead.autoIntake.vehicles.length}
                    </p>
                    {lead.autoIntake.vehicles.map((vehicle) => (
                      <div
                        key={vehicle.id}
                        className="rounded-xl bg-slate-50 p-3"
                      >
                        <p className="text-xs font-semibold text-slate-700">
                          {[
                            answer(
                              vehicle.year?.toString() ?? null,
                              vehicle.yearUnknown,
                            ),
                            answer(vehicle.make, vehicle.makeUnknown),
                            answer(vehicle.model, vehicle.modelUnknown),
                          ].join(" ")}
                        </p>
                        <p className="mt-1 text-[0.66rem] text-slate-500">
                          VIN: {answer(vehicle.vin, vehicle.vinUnknown)} ·{" "}
                          {vehicle.annualMileage
                            ? `${vehicle.annualMileage.toLocaleString()} mi/year`
                            : "Mileage not collected"}
                        </p>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <EmptyState text="Auto intake has not started." />
              )}
            </IntakeCard>

            <IntakeCard
              title="Home intake"
              icon={Home}
              state={lead.homeIntake?.completionState ?? "NOT_STARTED"}
            >
              {lead.homeIntake ? (
                <div className="grid grid-cols-2 gap-x-4 gap-y-4">
                  <ValueRow
                    label="Property"
                    value={
                      lead.homeIntake.propertyAddressLine1
                        ? `${lead.homeIntake.propertyAddressLine1}, ${lead.homeIntake.propertyCity ?? ""} ${lead.homeIntake.propertyState ?? ""}`
                        : (lead.homeIntake.propertyCity ?? "Not collected")
                    }
                  />
                  <ValueRow
                    label="Dwelling use"
                    value={answer(
                      lead.homeIntake.dwellingUse,
                      lead.homeIntake.dwellingUseUnknown,
                    )}
                  />
                  <ValueRow
                    label="Year built"
                    value={answer(
                      lead.homeIntake.yearBuilt?.toString() ?? null,
                      lead.homeIntake.yearBuiltUnknown,
                    )}
                  />
                  <ValueRow
                    label="Square feet"
                    value={answer(
                      lead.homeIntake.squareFeet?.toLocaleString() ?? null,
                      lead.homeIntake.squareFeetUnknown,
                    )}
                  />
                  <ValueRow
                    label="Roof year"
                    value={answer(
                      lead.homeIntake.roofYear?.toString() ?? null,
                      lead.homeIntake.roofYearUnknown,
                    )}
                  />
                  <ValueRow
                    label="Current carrier"
                    value={answer(
                      lead.homeIntake.currentCarrier,
                      lead.homeIntake.currentCarrierUnknown,
                    )}
                  />
                  {lead.homeIntake.coverageNotes ? (
                    <div className="col-span-2 rounded-xl bg-slate-50 p-3">
                      <p className="eyebrow mb-1">Notes</p>
                      <p className="text-xs leading-5 text-slate-600">
                        {lead.homeIntake.coverageNotes}
                      </p>
                    </div>
                  ) : null}
                </div>
              ) : (
                <EmptyState text="Home intake has not started." />
              )}
            </IntakeCard>
          </section>
        </div>

        <aside className="space-y-4">
          <section className="card p-5" aria-labelledby="call-history-title">
            <SectionHeader
              eyebrow="History placeholder"
              title="Call history"
              id="call-history-title"
              icon={PhoneCall}
            />
            <div className="mb-4 rounded-xl border border-blue-100 bg-blue-50 px-3.5 py-3">
              <div className="flex gap-2.5">
                <Bot className="mt-0.5 size-3.5 shrink-0 text-blue-700" />
                <p className="text-[0.67rem] leading-5 text-blue-900">
                  These are fictional demonstration records. Twilio, live
                  calling, and OpenAI Realtime are not connected.
                </p>
              </div>
            </div>
            {lead.calls.length ? (
              <div className="space-y-3">
                {lead.calls.map((call) => (
                  <article
                    key={call.id}
                    className="rounded-2xl border border-slate-200 p-4"
                  >
                    <div className="mb-3 flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-semibold text-slate-800">
                          {titleCaseEnum(call.direction)} call
                        </p>
                        <p className="mt-1 text-[0.65rem] text-slate-400">
                          {formatDate(call.createdAt, {
                            month: "short",
                            day: "numeric",
                            hour: "numeric",
                            minute: "2-digit",
                          })}
                        </p>
                      </div>
                      <span className="rounded-full bg-slate-100 px-2 py-1 text-[0.62rem] font-bold text-slate-600">
                        {titleCaseEnum(call.status)}
                      </span>
                    </div>
                    <p className="text-xs leading-5 text-slate-600">
                      {call.summary ?? "No call summary recorded."}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2 text-[0.63rem] text-slate-500">
                      <span>{titleCaseEnum(call.outcome ?? "UNKNOWN")}</span>
                      <span>·</span>
                      <span>
                        {call.durationSeconds
                          ? `${Math.floor(call.durationSeconds / 60)}m ${call.durationSeconds % 60}s`
                          : "Duration unavailable"}
                      </span>
                      <span>·</span>
                      <span>{titleCaseEnum(call.actorType)} action</span>
                    </div>
                    {call.transcriptEntries.length ? (
                      <p className="mt-3 border-t border-slate-100 pt-3 text-[0.65rem] text-slate-400">
                        {call.transcriptEntries.length} sample transcript
                        entries retained
                      </p>
                    ) : null}
                  </article>
                ))}
              </div>
            ) : (
              <EmptyState text="No call history is available." />
            )}
          </section>

          <section className="card p-5" aria-labelledby="audit-history-title">
            <SectionHeader
              eyebrow="Immutable record"
              title="Audit history"
              id="audit-history-title"
              icon={FileClock}
            />
            {lead.auditEvents.length ? (
              <ol>
                {lead.auditEvents.map((event, index) => (
                  <li
                    key={event.id}
                    className="relative flex gap-3 pb-5 last:pb-0"
                  >
                    {index < lead.auditEvents.length - 1 ? (
                      <span className="absolute top-4 bottom-0 left-[0.31rem] w-px bg-slate-200" />
                    ) : null}
                    <span className="relative mt-1.5 size-2.5 shrink-0 rounded-full bg-[var(--accent)] ring-4 ring-white" />
                    <div>
                      <p className="text-xs leading-5 font-medium text-slate-700">
                        {event.summary}
                      </p>
                      <p className="mt-1 text-[0.64rem] text-slate-400">
                        {formatDate(event.occurredAt, {
                          month: "short",
                          day: "numeric",
                          hour: "numeric",
                          minute: "2-digit",
                        })}{" "}
                        ·{" "}
                        {event.actorUser?.name ??
                          titleCaseEnum(event.actorType)}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <EmptyState text="No audit events are available." />
            )}
          </section>

          <section className="rounded-2xl border border-dashed border-slate-300 bg-white/45 p-5">
            <div className="mb-3 flex items-center gap-2 text-slate-600">
              <CalendarClock className="size-4" />
              <h2 className="text-xs font-semibold">Milestone 2 placeholder</h2>
            </div>
            <p className="text-[0.68rem] leading-5 text-slate-500">
              Assignment, intake edits, status changes, and consent-recording
              commands are intentionally deferred.
            </p>
          </section>
        </aside>
      </div>
    </main>
  );
}

type IconComponent = React.ComponentType<{ className?: string }>;

function SectionHeader({
  eyebrow,
  title,
  id,
  icon: Icon,
}: {
  eyebrow: string;
  title: string;
  id: string;
  icon: IconComponent;
}) {
  return (
    <div className="mb-5 flex items-center justify-between">
      <div>
        <p className="eyebrow mb-1.5">{eyebrow}</p>
        <h2
          id={id}
          className="text-lg font-semibold tracking-tight text-slate-900"
        >
          {title}
        </h2>
      </div>
      <span className="grid size-9 place-items-center rounded-xl bg-slate-50 text-slate-400">
        <Icon className="size-4" />
      </span>
    </div>
  );
}

function ValueRow({ label, value }: { label: string; value: string }) {
  const muted = value === "Unknown" || value === "Not collected";

  return (
    <div>
      <p className="eyebrow">{label}</p>
      <p
        className={`mt-1.5 text-xs font-medium ${
          muted ? "text-slate-400 italic" : "text-slate-700"
        }`}
      >
        {value}
      </p>
    </div>
  );
}

function IntakeCard({
  title,
  icon: Icon,
  state,
  children,
}: {
  title: string;
  icon: IconComponent;
  state: string;
  children: React.ReactNode;
}) {
  return (
    <section className="card p-5 sm:p-6">
      <div className="mb-5 flex items-start justify-between">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-xl bg-emerald-50 text-[var(--brand)]">
            <Icon className="size-[1.05rem]" />
          </span>
          <div>
            <p className="eyebrow">Structured intake</p>
            <h2 className="mt-1 text-base font-semibold text-slate-800">
              {title}
            </h2>
          </div>
        </div>
        <StatusBadge status={state} />
      </div>
      {children}
    </section>
  );
}

function EmptyState({ text }: { text: string }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-4 text-center">
      <Clock3 className="mx-auto mb-2 size-4 text-slate-400" />
      <p className="text-[0.68rem] text-slate-500">{text}</p>
    </div>
  );
}

function answer(value: string | null, explicitlyUnknown: boolean): string {
  if (explicitlyUnknown) {
    return "Unknown";
  }

  return value ?? "Not collected";
}
