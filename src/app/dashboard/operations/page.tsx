import {
  Activity,
  AlarmClock,
  ArrowRight,
  Ban,
  Bot,
  CheckCircle2,
  ClipboardCheck,
  Database,
  FileClock,
  GitBranch,
  ListChecks,
  PauseCircle,
  PlayCircle,
  RefreshCcw,
  ShieldCheck,
  TriangleAlert,
  UserRoundCog,
  Workflow,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { requireAgencyContext } from "@/lib/auth/agency-context";
import {
  activatePolicyAction,
  previewPolicyAction,
  previewRetentionAction,
  queueOperatorAction,
  reviewPolicyAction,
  runSimulationsAction,
} from "@/app/dashboard/operations/actions";
import { StatusBadge } from "@/components/status-badge";
import { getPolicyOperationsData } from "@/lib/data/operations";
import { formatDate, titleCaseEnum } from "@/lib/presentation";

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<{ notice?: string; error?: string }>;
};

function JsonPreview({ value }: { value: unknown }) {
  return (
    <pre className="mt-3 max-h-72 overflow-auto rounded-xl border border-slate-200 bg-slate-950 p-3 text-[0.66rem] leading-5 text-emerald-100">
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

function Metric({
  icon: Icon,
  label,
  value,
  detail,
}: {
  icon: LucideIcon;
  label: string;
  value: number;
  detail: string;
}) {
  return (
    <div className="card p-4">
      <div className="flex items-start justify-between">
        <span className="grid size-9 place-items-center rounded-xl bg-emerald-50 text-[var(--brand)]">
          <Icon className="size-4" />
        </span>
        <span className="text-2xl font-semibold tracking-[-0.04em] text-slate-900">
          {value}
        </span>
      </div>
      <p className="mt-3 text-xs font-semibold text-slate-800">{label}</p>
      <p className="mt-1 text-[0.68rem] text-slate-500">{detail}</p>
    </div>
  );
}

function SectionHeading({
  eyebrow,
  title,
  detail,
}: {
  eyebrow: string;
  title: string;
  detail: string;
}) {
  return (
    <div className="border-b border-[var(--line)] px-5 py-5 sm:px-6">
      <p className="eyebrow">{eyebrow}</p>
      <div className="mt-1.5 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <h2 className="text-lg font-semibold tracking-tight text-slate-900">
          {title}
        </h2>
        <p className="text-xs text-slate-400">{detail}</p>
      </div>
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="px-5 py-8 text-center text-xs text-slate-400">
      {children}
    </div>
  );
}

export default async function PolicyOperationsPage({
  searchParams,
}: PageProps) {
  const context = await requireAgencyContext();
  const params = await searchParams;
  const data = await getPolicyOperationsData(context);
  const latestSimulation = data.simulationRuns[0];

  return (
    <main className="mx-auto w-full max-w-[96rem] px-5 py-6 sm:px-7 sm:py-8 xl:px-10">
      <div className="mb-6 flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
        <div>
          <div className="mb-2 flex items-center gap-2">
            <span className="eyebrow">Milestone 5</span>
            <span className="size-1 rounded-full bg-[var(--accent)]" />
            <span className="text-xs text-slate-500">
              Texas-only operations
            </span>
          </div>
          <h1 className="text-[2rem] font-semibold tracking-[-0.045em] text-slate-900 sm:text-[2.35rem]">
            Policy & provider operations
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
            Review Ava policy versions, local handoffs, callbacks, command
            plans, deterministic provider simulations, and retention eligibility
            for {context.agencyName}.
          </p>
        </div>
        <Link href="/dashboard" className="button-secondary">
          Lead operations <ArrowRight className="size-4" />
        </Link>
      </div>

      <div className="mb-5 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4">
        <div className="flex gap-3">
          <TriangleAlert className="mt-0.5 size-5 shrink-0 text-amber-700" />
          <div>
            <p className="text-sm font-semibold text-amber-950">
              Simulation boundary
            </p>
            <p className="mt-1 text-xs leading-5 text-amber-800">
              No real call, live transfer, AI model request, provider webhook,
              AgencyZoom update, or external notification occurs here. All
              provider sessions and command results are deterministic local
              simulations.
            </p>
          </div>
        </div>
      </div>

      {params.notice ? (
        <div className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          {params.notice}
        </div>
      ) : null}
      {params.error ? (
        <div className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800">
          {params.error}
        </div>
      ) : null}

      <section
        aria-label="Policy operations metrics"
        className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8"
      >
        <Metric
          icon={FileClock}
          label="Policy drafts"
          value={data.metrics.policyDrafts}
          detail="Editable versions"
        />
        <Metric
          icon={ClipboardCheck}
          label="Awaiting review"
          value={data.metrics.awaitingReview}
          detail="Separate decision"
        />
        <Metric
          icon={ShieldCheck}
          label="Active"
          value={data.metrics.activePolicies}
          detail="Approved versions"
        />
        <Metric
          icon={GitBranch}
          label="Handoffs"
          value={data.metrics.transferQueue}
          detail="Local queue"
        />
        <Metric
          icon={AlarmClock}
          label="Callbacks"
          value={data.metrics.callbacksDue}
          detail="Upcoming / due"
        />
        <Metric
          icon={ListChecks}
          label="CRM review"
          value={data.metrics.queueReview}
          detail="No execute action"
        />
        <Metric
          icon={Bot}
          label="Simulations"
          value={data.metrics.simulatedSessions}
          detail="Latest fixtures"
        />
        <Metric
          icon={Database}
          label="Retention"
          value={data.metrics.retentionApproaching}
          detail="Preview only"
        />
      </section>

      <section className="card mb-5 overflow-hidden">
        <SectionHeading
          eyebrow="Policy control plane"
          title="Review, preview, and activation"
          detail="Approved policy versions are immutable"
        />
        <div className="grid divide-y divide-slate-100 xl:grid-cols-[1.05fr_1.4fr] xl:divide-x xl:divide-y-0">
          <div className="p-5 sm:p-6">
            <h3 className="text-sm font-semibold text-slate-900">
              Awaiting independent review
            </h3>
            <div className="mt-4 space-y-3">
              {data.reviewPolicies.length ? (
                data.reviewPolicies.map((policy) => (
                  <article
                    key={policy.id}
                    className="rounded-2xl border border-slate-200 bg-white p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-slate-800">
                          {policy.title}
                        </p>
                        <p className="mt-1 font-mono text-[0.65rem] text-slate-400">
                          {policy.stableKey} · v{policy.version}
                        </p>
                      </div>
                      <StatusBadge status={policy.status} />
                    </div>
                    <p className="mt-3 text-xs leading-5 text-slate-500">
                      {policy.description}
                    </p>
                    <p className="mt-2 text-[0.68rem] text-slate-400">
                      Author: {policy.author?.name ?? "Legacy / unassigned"}
                    </p>
                    <form
                      action={reviewPolicyAction}
                      className="mt-4 grid gap-2"
                    >
                      <input type="hidden" name="policyId" value={policy.id} />
                      <input
                        className="form-control"
                        name="reason"
                        defaultValue="Reviewed against approved Milestone 5 source rules."
                        aria-label="Policy review reason"
                      />
                      <div className="flex flex-wrap gap-2">
                        <button
                          name="decision"
                          value="APPROVE"
                          className="button-primary"
                        >
                          <CheckCircle2 className="size-4" /> Approve
                        </button>
                        <button
                          name="decision"
                          value="REQUEST_CHANGES"
                          className="button-secondary"
                        >
                          <RefreshCcw className="size-4" /> Request changes
                        </button>
                        <button
                          name="decision"
                          value="REJECT"
                          className="button-danger"
                        >
                          <XCircle className="size-4" /> Reject
                        </button>
                      </div>
                    </form>
                  </article>
                ))
              ) : (
                <Empty>No policy versions are awaiting review.</Empty>
              )}
            </div>
          </div>

          <div className="p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Active and approved versions
              </h3>
              <span className="text-[0.68rem] text-slate-400">
                {data.activePolicies.length} active
              </span>
            </div>
            <div className="mt-4 space-y-3">
              {data.policies
                .filter((policy) =>
                  ["ACTIVE", "APPROVED", "SCHEDULED"].includes(policy.status),
                )
                .map((policy) => {
                  const preview = policy.impactPreviews[0];
                  return (
                    <details
                      key={policy.id}
                      className="group rounded-2xl border border-slate-200 bg-white"
                    >
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5">
                        <div>
                          <p className="text-xs font-semibold text-slate-800">
                            {policy.title}
                          </p>
                          <p className="mt-1 font-mono text-[0.62rem] text-slate-400">
                            {policy.stableKey} · v{policy.version} ·{" "}
                            {titleCaseEnum(policy.category)}
                          </p>
                        </div>
                        <StatusBadge status={policy.status} />
                      </summary>
                      <div className="border-t border-slate-100 px-4 py-4">
                        <p className="text-xs leading-5 text-slate-500">
                          {policy.description}
                        </p>
                        <div className="mt-3 grid gap-2 text-[0.68rem] text-slate-500 sm:grid-cols-3">
                          <span>Author: {policy.author?.name ?? "Legacy"}</span>
                          <span>
                            Reviewer: {policy.reviewer?.name ?? "Not reviewed"}
                          </span>
                          <span>
                            Active:{" "}
                            {policy.activatedAt
                              ? formatDate(policy.activatedAt)
                              : "Not active"}
                          </span>
                        </div>
                        <JsonPreview value={policy.configuration} />
                        <div className="mt-3 flex flex-wrap gap-2">
                          <form action={previewPolicyAction}>
                            <input
                              type="hidden"
                              name="policyId"
                              value={policy.id}
                            />
                            <button className="button-secondary">
                              <Workflow className="size-4" /> Impact preview
                            </button>
                          </form>
                          {policy.status === "APPROVED" && preview ? (
                            <form action={activatePolicyAction}>
                              <input
                                type="hidden"
                                name="policyId"
                                value={policy.id}
                              />
                              <input
                                type="hidden"
                                name="reason"
                                value="Manual activation after approved deterministic preview."
                              />
                              <button className="button-primary">
                                <PlayCircle className="size-4" /> Activate
                              </button>
                            </form>
                          ) : null}
                        </div>
                        {preview ? (
                          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
                            <div className="flex items-center justify-between">
                              <p className="text-xs font-semibold text-slate-700">
                                Latest deterministic impact preview
                              </p>
                              <StatusBadge
                                status={
                                  preview.validForActivation
                                    ? "VALID"
                                    : "BLOCKED"
                                }
                              />
                            </div>
                            <div className="mt-2 grid gap-2 text-[0.66rem] text-slate-500 sm:grid-cols-3">
                              <span>
                                Revision {preview.policyContentRevision}
                              </span>
                              <span>
                                Replaces: {preview.activePolicyId ?? "None"}
                              </span>
                              <span>
                                Rollback: {preview.rollbackTargetId ?? "None"}
                              </span>
                            </div>
                            <JsonPreview
                              value={{
                                differences: preview.behavioralDifferences,
                                conflicts: preview.conflicts,
                                missing: preview.missingRequiredConfig,
                                warnings: preview.validationWarnings,
                              }}
                            />
                          </div>
                        ) : null}
                      </div>
                    </details>
                  );
                })}
            </div>
          </div>
        </div>
      </section>

      <div className="mb-5 grid gap-5 xl:grid-cols-2">
        <section className="card overflow-hidden">
          <SectionHeading
            eyebrow="Licensed handoff lifecycle"
            title="Transfer operations"
            detail={`${data.failedTransfers.length} recoverable / failed`}
          />
          <div className="divide-y divide-slate-100">
            {data.handoffs.length ? (
              data.handoffs.map((handoff) => (
                <article key={handoff.id} className="px-5 py-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <Link
                        href={`/dashboard/leads/${handoff.lead.id}`}
                        className="text-sm font-semibold text-slate-800 hover:text-[var(--brand)]"
                      >
                        {handoff.lead.firstName} {handoff.lead.lastName}
                      </Link>
                      <p className="mt-1 text-xs text-slate-500">
                        {handoff.reason}
                      </p>
                    </div>
                    <StatusBadge status={handoff.status} />
                  </div>
                  <div className="mt-3 grid gap-2 text-[0.68rem] text-slate-500 sm:grid-cols-3">
                    <span>
                      Destination: {handoff.attemptedDestination ?? "Pending"}
                    </span>
                    <span>
                      Assigned: {handoff.assignedToUser?.name ?? "Unassigned"}
                    </span>
                    <span>
                      Callback: {handoff.callback ? "Created" : "None"}
                    </span>
                  </div>
                  {handoff.failureReason ? (
                    <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-[0.68rem] text-red-700">
                      {handoff.failureReason}
                    </p>
                  ) : null}
                  <p className="mt-3 text-[0.65rem] font-medium text-amber-700">
                    Local disposition only — no live transfer performed
                  </p>
                </article>
              ))
            ) : (
              <Empty>No handoff records.</Empty>
            )}
          </div>
        </section>

        <section className="card overflow-hidden">
          <SectionHeading
            eyebrow="Texas callback lifecycle"
            title="Callbacks due & history"
            detail="Central and Mountain time supported"
          />
          <div className="divide-y divide-slate-100">
            {data.callbacks.length ? (
              data.callbacks.map((callback) => (
                <article key={callback.id} className="px-5 py-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <Link
                        href={`/dashboard/leads/${callback.lead.id}`}
                        className="text-sm font-semibold text-slate-800 hover:text-[var(--brand)]"
                      >
                        {callback.lead.firstName} {callback.lead.lastName}
                      </Link>
                      <p className="mt-1 text-xs text-slate-500">
                        {callback.reason}
                      </p>
                    </div>
                    <StatusBadge status={callback.status} />
                  </div>
                  <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[0.68rem] text-slate-500">
                    <span>
                      {formatDate(callback.customerRequestedAt, {
                        month: "short",
                        day: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                        timeZone: callback.timezone,
                        timeZoneName: "short",
                      })}
                    </span>
                    <span>
                      Assignee:{" "}
                      {callback.assignedToUser?.name ?? "Not assigned"}
                    </span>
                    <span>Attempts: {callback.attempts.length}</span>
                  </div>
                  <p className="mt-3 text-[0.65rem] font-medium text-amber-700">
                    No automatic customer contact
                  </p>
                </article>
              ))
            ) : (
              <Empty>No callback records.</Empty>
            )}
          </div>
        </section>
      </div>

      <section className="card mb-5 overflow-hidden">
        <SectionHeading
          eyebrow="AgencyZoom planning queue"
          title="Operator review controls"
          detail="Payload inspection only · real execution unavailable"
        />
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Lead / command</th>
                <th>Status</th>
                <th>Validation</th>
                <th>Last operator</th>
                <th>Local controls</th>
              </tr>
            </thead>
            <tbody>
              {data.queueItems.map((item) => (
                <tr key={item.id}>
                  <td>
                    <Link
                      href={`/dashboard/leads/${item.lead.id}`}
                      className="text-xs font-semibold text-slate-800"
                    >
                      {item.lead.firstName} {item.lead.lastName}
                    </Link>
                    <p className="mt-1 text-[0.65rem] text-slate-400">
                      {titleCaseEnum(item.plannedCommand.commandType)}
                    </p>
                    <details className="mt-2">
                      <summary className="cursor-pointer text-[0.65rem] font-semibold text-[var(--brand)]">
                        Inspect local payload
                      </summary>
                      <JsonPreview value={item.payload} />
                    </details>
                  </td>
                  <td>
                    <StatusBadge status={item.status} />
                  </td>
                  <td>
                    <span className="text-[0.68rem] text-slate-500">
                      {item.validationResult ? "Inspected" : "Pending review"}
                    </span>
                  </td>
                  <td>
                    <span className="text-[0.68rem] text-slate-500">
                      {item.reviewedBy?.name ?? "—"}
                    </span>
                  </td>
                  <td>
                    <form
                      action={queueOperatorAction}
                      className="flex min-w-72 flex-wrap gap-1.5"
                    >
                      <input type="hidden" name="queueItemId" value={item.id} />
                      <input
                        type="hidden"
                        name="reason"
                        value="Manual local queue operator action."
                      />
                      {item.status === "ON_HOLD" ? (
                        <button
                          name="action"
                          value="RELEASE_HOLD"
                          className="button-secondary min-h-8 px-2.5 py-1 text-[0.66rem]"
                        >
                          <PlayCircle className="size-3.5" /> Release
                        </button>
                      ) : (
                        <button
                          name="action"
                          value="PLACE_ON_HOLD"
                          className="button-secondary min-h-8 px-2.5 py-1 text-[0.66rem]"
                        >
                          <PauseCircle className="size-3.5" /> Hold
                        </button>
                      )}
                      {item.status === "FAILED" ? (
                        <button
                          name="action"
                          value="RETRY"
                          className="button-secondary min-h-8 px-2.5 py-1 text-[0.66rem]"
                        >
                          <RefreshCcw className="size-3.5" /> Retry
                        </button>
                      ) : null}
                      <button
                        name="action"
                        value="CANCEL"
                        className="button-danger min-h-8 px-2.5 py-1 text-[0.66rem]"
                      >
                        <Ban className="size-3.5" /> Cancel
                      </button>
                    </form>
                    <p className="mt-2 text-[0.62rem] font-semibold text-amber-700">
                      No execute control is provided
                    </p>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card mb-5 overflow-hidden">
        <SectionHeading
          eyebrow="Provider-neutral fixtures"
          title="Deterministic end-to-end sessions"
          detail="Simulated telephony · realtime voice · AgencyZoom"
        />
        <div className="border-b border-slate-100 px-5 py-4 sm:px-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-semibold text-slate-800">
                {latestSimulation?.label ?? "No simulation run"}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {latestSimulation
                  ? `${latestSimulation.sessions.filter((session) => session.status === "PASSED").length}/${latestSimulation.sessions.length} passed`
                  : "Run the local fixtures to generate a report."}
              </p>
            </div>
            <form action={runSimulationsAction}>
              <button className="button-primary">
                <PlayCircle className="size-4" /> Run local simulations
              </button>
            </form>
          </div>
        </div>
        {latestSimulation ? (
          <div className="grid gap-px bg-slate-100 sm:grid-cols-2 xl:grid-cols-3">
            {latestSimulation.sessions.map((session) => (
              <details key={session.id} className="bg-white p-4">
                <summary className="cursor-pointer list-none">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-slate-800">
                        {session.scenarioName}
                      </p>
                      <p className="mt-1 font-mono text-[0.61rem] text-slate-400">
                        {session.scenarioKey}
                      </p>
                    </div>
                    <StatusBadge status={session.status} />
                  </div>
                </summary>
                <JsonPreview value={session.report} />
                <p className="mt-2 text-[0.62rem] font-semibold text-emerald-700">
                  External calls: 0 · CRM writes: 0 · AI requests: 0
                </p>
              </details>
            ))}
          </div>
        ) : (
          <Empty>No deterministic simulation report available.</Empty>
        )}
      </section>

      <div className="grid gap-5 xl:grid-cols-2">
        <section className="card overflow-hidden">
          <SectionHeading
            eyebrow="Provider event history"
            title="Local adapter events"
            detail={`${data.providerEvents.length} recent records`}
          />
          <div className="divide-y divide-slate-100">
            {data.providerEvents.length ? (
              data.providerEvents.map((event) => (
                <article key={event.id} className="px-5 py-3.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span className="grid size-8 place-items-center rounded-lg bg-slate-100 text-slate-600">
                        <Activity className="size-3.5" />
                      </span>
                      <div>
                        <p className="text-xs font-semibold text-slate-800">
                          {titleCaseEnum(event.providerKind)} ·{" "}
                          {titleCaseEnum(event.eventType)}
                        </p>
                        <p className="mt-1 font-mono text-[0.6rem] text-slate-400">
                          {event.externalEventId}
                        </p>
                      </div>
                    </div>
                    <StatusBadge status={event.status} />
                  </div>
                  <p className="mt-2 text-[0.64rem] text-slate-500">
                    Retry: {titleCaseEnum(event.retryClassification)} ·
                    simulated local record
                  </p>
                </article>
              ))
            ) : (
              <Empty>No provider events recorded.</Empty>
            )}
          </div>
        </section>

        <section className="card overflow-hidden">
          <SectionHeading
            eyebrow="Data classification & retention"
            title="Eligibility preview"
            detail="Automatic deletion disabled"
          />
          <div className="border-b border-slate-100 px-5 py-4">
            <form action={previewRetentionAction}>
              <button className="button-secondary">
                <Database className="size-4" /> Generate eligibility preview
              </button>
            </form>
          </div>
          <div className="divide-y divide-slate-100">
            {data.retentionMetadata.length ? (
              data.retentionMetadata.map((record) => (
                <article key={record.id} className="px-5 py-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-slate-800">
                        {record.entityType}
                      </p>
                      <p className="mt-1 font-mono text-[0.61rem] text-slate-400">
                        {record.entityId}
                      </p>
                    </div>
                    <StatusBadge status={record.deletionStatus} />
                  </div>
                  <div className="mt-2 grid gap-1 text-[0.66rem] text-slate-500 sm:grid-cols-2">
                    <span>{titleCaseEnum(record.classification)}</span>
                    <span>
                      Eligible date:{" "}
                      {record.scheduledDeletionDate
                        ? formatDate(record.scheduledDeletionDate)
                        : "Not scheduled"}
                    </span>
                    <span>Legal hold: {record.legalHold ? "Yes" : "No"}</span>
                    <span>
                      Redaction: {titleCaseEnum(record.redactionStatus)}
                    </span>
                  </div>
                </article>
              ))
            ) : (
              <Empty>No classified records.</Empty>
            )}
          </div>
        </section>
      </div>

      <section className="card mt-5 overflow-hidden">
        <SectionHeading
          eyebrow="Separation of duties"
          title="Agency permission assignments"
          detail={`${data.approvalConflicts.length} policy approval conflicts`}
        />
        <div className="grid gap-px bg-slate-100 sm:grid-cols-2 xl:grid-cols-3">
          {data.permissionGrants.map((grant) => (
            <div
              key={grant.id}
              className="flex items-center gap-3 bg-white p-4"
            >
              <span className="grid size-9 place-items-center rounded-xl bg-emerald-50 text-[var(--brand)]">
                <UserRoundCog className="size-4" />
              </span>
              <div>
                <p className="text-xs font-semibold text-slate-800">
                  {grant.membership.user.name}
                </p>
                <p className="mt-1 text-[0.64rem] text-slate-500">
                  {titleCaseEnum(grant.permission)}
                </p>
              </div>
            </div>
          ))}
          {!data.permissionGrants.length ? (
            <div className="bg-white sm:col-span-2 xl:col-span-3">
              <Empty>No explicit permission grants.</Empty>
            </div>
          ) : null}
        </div>
        <div className="border-t border-slate-100 px-5 py-4 text-[0.68rem] leading-5 text-slate-500">
          Owners retain agency administration authority. Policy authors cannot
          approve their own versions, queue requesters cannot approve their own
          commands, and emergency override requires a separate explicit
          permission and reason.
        </div>
      </section>
    </main>
  );
}
