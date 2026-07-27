import {
  ApprovalDecisionType,
  ApprovalRequestStatus,
  ApprovalRequestType,
  ConversationMemoryCategory,
  ConversationWorkflowStatus,
  HandoffUrgency,
  OperatingPolicyStatus,
} from "@/generated/prisma/client";
import {
  appendConversationMemoryAction,
  createConversationWorkflowAction,
  createHandoffAction,
  decideApprovalAction,
  requestApprovalAction,
  transitionConversationAction,
} from "@/app/dashboard/leads/actions";
import { allowedConversationTransitions } from "@/lib/ava/state-machine";
import type {
  getAvaOperatingConfiguration,
  getLeadDetail,
} from "@/lib/data/dashboard";
import { formatDate, titleCaseEnum } from "@/lib/presentation";

type LeadDetail = NonNullable<Awaited<ReturnType<typeof getLeadDetail>>>;
type AvaConfiguration = Awaited<
  ReturnType<typeof getAvaOperatingConfiguration>
>;

export function AvaOperatingPanel({
  lead,
  members,
  configuration,
}: {
  lead: LeadDetail;
  members: Awaited<
    ReturnType<typeof import("@/lib/data/dashboard").getAgencyMembers>
  >;
  configuration: AvaConfiguration;
}) {
  const latestPlan = lead.decisionPlans[0];
  const workflow = lead.conversationWorkflows.find(
    (item) => item.status === ConversationWorkflowStatus.OPEN,
  );
  const transitions = workflow
    ? allowedConversationTransitions(
        workflow.currentState,
        configuration.transitionRules,
      )
    : [];
  const pendingApprovals = lead.approvalRequests.filter(
    (approval) => approval.status === ApprovalRequestStatus.PENDING,
  );
  const activePolicies = configuration.policies.filter(
    (policy) =>
      policy.status === OperatingPolicyStatus.ACTIVE && policy.enabled,
  );

  return (
    <section
      id="ava-operating-framework"
      className="card scroll-mt-6 overflow-hidden"
    >
      <header className="border-b border-[var(--line)] bg-slate-950 px-5 py-6 text-white sm:px-6">
        <p className="text-[0.62rem] font-bold tracking-[0.16em] text-emerald-300 uppercase">
          Milestone 4 · Ava operating system
        </p>
        <div className="mt-2 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">
              Human-controlled operating framework
            </h2>
            <p className="mt-2 max-w-3xl text-xs leading-5 text-slate-300">
              This records deterministic workflow state, approvals, structured
              handoffs, and persistent memory. No live conversation, call, AI
              request, CRM request, or automatic execution occurs here.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-[0.62rem] font-semibold">
            <DarkPill>
              {activePolicies.length} active policy
              {activePolicies.length === 1 ? "" : "ies"}
            </DarkPill>
            <DarkPill>
              {configuration.transitionRules.length} state paths
            </DarkPill>
            <DarkPill>{pendingApprovals.length} awaiting approval</DarkPill>
          </div>
        </div>
      </header>

      <div className="grid gap-0 xl:grid-cols-[1.05fr_0.95fr]">
        <div className="space-y-6 border-b border-slate-200 p-5 sm:p-6 xl:border-r xl:border-b-0">
          <PanelSection
            eyebrow="Deterministic state engine"
            title="Conversation workflow"
          >
            {workflow ? (
              <>
                <div className="grid gap-3 sm:grid-cols-3">
                  <DataPoint
                    label="Current state"
                    value={titleCaseEnum(workflow.currentState)}
                  />
                  <DataPoint
                    label="Workflow version"
                    value={`v${workflow.version}`}
                  />
                  <DataPoint
                    label="Plan reference"
                    value={
                      workflow.decisionPlanId
                        ? `Plan v${
                            lead.decisionPlans.find(
                              (plan) => plan.id === workflow.decisionPlanId,
                            )?.planVersion ?? "—"
                          }`
                        : "None"
                    }
                  />
                </div>
                {transitions.length ? (
                  <form
                    action={transitionConversationAction}
                    className="mt-4 grid gap-3 rounded-2xl border border-slate-200 bg-[#fbfcf9] p-4 sm:grid-cols-2"
                  >
                    <input type="hidden" name="leadId" value={lead.id} />
                    <input
                      type="hidden"
                      name="workflowId"
                      value={workflow.id}
                    />
                    <input
                      type="hidden"
                      name="expectedVersion"
                      value={workflow.version}
                    />
                    <label>
                      <span className="form-label">Next legal state</span>
                      <select name="toState" className="form-control" required>
                        {transitions.map((transition) => (
                          <option
                            key={`${transition.stableKey}:${transition.version}`}
                            value={transition.toState}
                          >
                            {titleCaseEnum(transition.toState)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span className="form-label">Transition reason</span>
                      <input
                        name="reason"
                        className="form-control"
                        minLength={3}
                        maxLength={500}
                        placeholder="Record why the state changed"
                        required
                      />
                    </label>
                    <button className="button-secondary sm:col-span-2 sm:justify-self-start">
                      Record state transition
                    </button>
                  </form>
                ) : (
                  <InfoBox>
                    This workflow is terminal or has no active technical
                    transition path.
                  </InfoBox>
                )}
                <ol className="mt-4 space-y-2">
                  {workflow.transitions.map((transition) => (
                    <li
                      key={transition.id}
                      className="rounded-xl border border-slate-200 p-3"
                    >
                      <p className="text-xs font-semibold text-slate-700">
                        {titleCaseEnum(transition.fromState)} →{" "}
                        {titleCaseEnum(transition.toState)}
                      </p>
                      <p className="mt-1 text-[0.67rem] leading-5 text-slate-500">
                        {transition.reason} · {transition.ruleKey} v
                        {transition.ruleVersion}
                      </p>
                    </li>
                  ))}
                </ol>
              </>
            ) : (
              <form
                action={createConversationWorkflowAction}
                className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-4"
              >
                <input type="hidden" name="leadId" value={lead.id} />
                <input
                  type="hidden"
                  name="decisionPlanId"
                  value={latestPlan?.id ?? ""}
                />
                <p className="text-xs leading-5 text-slate-500">
                  Start a local workflow in the New state. This does not start a
                  conversation or place a call.
                </p>
                <button className="button-secondary mt-3">
                  Create local workflow
                </button>
              </form>
            )}
          </PanelSection>

          <PanelSection
            eyebrow="Append-only memory"
            title="Conversation memory"
          >
            <form
              action={appendConversationMemoryAction}
              className="grid gap-3 rounded-2xl border border-slate-200 bg-[#fbfcf9] p-4 sm:grid-cols-2"
            >
              <input type="hidden" name="leadId" value={lead.id} />
              <input
                type="hidden"
                name="workflowId"
                value={workflow?.id ?? ""}
              />
              <label>
                <span className="form-label">Memory category</span>
                <select name="category" className="form-control" required>
                  {Object.values(ConversationMemoryCategory).map((category) => (
                    <option key={category} value={category}>
                      {titleCaseEnum(category)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="form-label">Source</span>
                <input
                  name="source"
                  className="form-control"
                  placeholder="Lead notes, human review, form"
                  minLength={2}
                  maxLength={200}
                  required
                />
              </label>
              <label className="sm:col-span-2">
                <span className="form-label">Summary</span>
                <input
                  name="summary"
                  className="form-control"
                  minLength={2}
                  maxLength={1000}
                  required
                />
              </label>
              <label className="sm:col-span-2">
                <span className="form-label">Details</span>
                <textarea
                  name="details"
                  className="form-control min-h-20"
                  maxLength={3000}
                />
              </label>
              <button className="button-secondary sm:col-span-2 sm:justify-self-start">
                Append memory
              </button>
            </form>
            <ol className="mt-4 space-y-2">
              {lead.conversationMemory.map((entry) => (
                <li
                  key={entry.id}
                  className="rounded-xl border border-slate-200 p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-700">
                      {entry.summary}
                    </p>
                    <SoftPill>{titleCaseEnum(entry.category)}</SoftPill>
                  </div>
                  <p className="mt-1 text-[0.65rem] text-slate-400">
                    {entry.source} · {entry.capturedByUser.name} ·{" "}
                    {formatDate(entry.occurredAt)}
                  </p>
                </li>
              ))}
            </ol>
          </PanelSection>

          <PanelSection eyebrow="Licensed staff" title="Structured handoff">
            <form
              action={createHandoffAction}
              className="grid gap-3 rounded-2xl border border-slate-200 bg-[#fbfcf9] p-4 sm:grid-cols-2"
            >
              <input type="hidden" name="leadId" value={lead.id} />
              <input
                type="hidden"
                name="decisionPlanId"
                value={latestPlan?.id ?? ""}
              />
              <input
                type="hidden"
                name="workflowId"
                value={workflow?.id ?? ""}
              />
              <label>
                <span className="form-label">Urgency</span>
                <select name="urgency" className="form-control" required>
                  {Object.values(HandoffUrgency).map((urgency) => (
                    <option key={urgency} value={urgency}>
                      {titleCaseEnum(urgency)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="form-label">Assign licensed staff</span>
                <select name="assignedToUserId" className="form-control">
                  <option value="">Unassigned</option>
                  {members.map((membership) => (
                    <option key={membership.userId} value={membership.userId}>
                      {membership.user.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="sm:col-span-2">
                <span className="form-label">Reason</span>
                <input
                  name="reason"
                  className="form-control"
                  minLength={3}
                  maxLength={500}
                  required
                />
              </label>
              <label className="sm:col-span-2">
                <span className="form-label">Handoff summary</span>
                <textarea
                  name="summary"
                  className="form-control min-h-24"
                  minLength={3}
                  maxLength={3000}
                  required
                />
              </label>
              <button className="button-secondary sm:col-span-2 sm:justify-self-start">
                Create handoff record
              </button>
            </form>
            <ol className="mt-4 space-y-2">
              {lead.handoffs.map((handoff) => (
                <li
                  key={handoff.id}
                  className="rounded-xl border border-slate-200 p-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-700">
                      {handoff.reason}
                    </p>
                    <SoftPill>
                      {titleCaseEnum(handoff.urgency)} ·{" "}
                      {titleCaseEnum(handoff.status)}
                    </SoftPill>
                  </div>
                  <p className="mt-2 text-xs leading-5 text-slate-500">
                    {handoff.summary}
                  </p>
                  <p className="mt-1 text-[0.65rem] text-slate-400">
                    {handoff.assignedToUser?.name ?? "Unassigned"} · no live
                    transfer performed
                  </p>
                </li>
              ))}
            </ol>
          </PanelSection>
        </div>

        <div className="space-y-6 p-5 sm:p-6">
          <PanelSection
            eyebrow="Human approval framework"
            title="Approval decisions"
          >
            {latestPlan ? (
              <form
                action={requestApprovalAction}
                className="rounded-2xl border border-slate-200 bg-[#fbfcf9] p-4"
              >
                <input type="hidden" name="leadId" value={lead.id} />
                <input
                  type="hidden"
                  name="type"
                  value={ApprovalRequestType.CALL_PLAN}
                />
                <input
                  type="hidden"
                  name="decisionPlanId"
                  value={latestPlan.id}
                />
                <label>
                  <span className="form-label">
                    Request review of call plan v{latestPlan.planVersion}
                  </span>
                  <input
                    name="reason"
                    className="form-control"
                    minLength={3}
                    maxLength={1000}
                    placeholder="Explain why human review is requested"
                    required
                  />
                </label>
                <button className="button-secondary mt-3">
                  Request plan approval
                </button>
              </form>
            ) : (
              <InfoBox>Generate a deterministic call plan first.</InfoBox>
            )}

            {workflow ? (
              <form
                action={requestApprovalAction}
                className="mt-3 rounded-2xl border border-slate-200 bg-[#fbfcf9] p-4"
              >
                <input type="hidden" name="leadId" value={lead.id} />
                <input
                  type="hidden"
                  name="type"
                  value={ApprovalRequestType.HUMAN_OVERRIDE}
                />
                <input type="hidden" name="workflowId" value={workflow.id} />
                <label>
                  <span className="form-label">Request a human override</span>
                  <input
                    name="reason"
                    className="form-control"
                    minLength={3}
                    maxLength={1000}
                    placeholder="Describe the proposed override"
                    required
                  />
                </label>
                <button className="button-secondary mt-3">
                  Request override approval
                </button>
              </form>
            ) : null}

            <ol className="mt-4 space-y-3">
              {lead.approvalRequests.map((approval) => (
                <li
                  key={approval.id}
                  className="rounded-2xl border border-slate-200 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-slate-700">
                        {titleCaseEnum(approval.type)}
                      </p>
                      <p className="mt-1 text-[0.67rem] leading-5 text-slate-500">
                        {approval.reason}
                      </p>
                    </div>
                    <SoftPill>{titleCaseEnum(approval.status)}</SoftPill>
                  </div>
                  {approval.status === ApprovalRequestStatus.PENDING ? (
                    <form
                      action={decideApprovalAction}
                      className="mt-3 rounded-xl bg-slate-50 p-3"
                    >
                      <input type="hidden" name="leadId" value={lead.id} />
                      <input
                        type="hidden"
                        name="approvalRequestId"
                        value={approval.id}
                      />
                      <label>
                        <span className="form-label">Decision reason</span>
                        <input
                          name="reason"
                          className="form-control"
                          minLength={3}
                          maxLength={1000}
                          required
                        />
                      </label>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button
                          name="decisionType"
                          value={
                            approval.type === ApprovalRequestType.HUMAN_OVERRIDE
                              ? ApprovalDecisionType.APPROVE_OVERRIDE
                              : ApprovalDecisionType.APPROVE
                          }
                          className="button-primary"
                        >
                          Approve
                        </button>
                        <button
                          name="decisionType"
                          value={ApprovalDecisionType.REJECT}
                          className="button-secondary"
                        >
                          Reject
                        </button>
                        <button
                          name="decisionType"
                          value={ApprovalDecisionType.CANCEL}
                          className="button-secondary"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  ) : null}
                  {approval.decisions.map((decision) => (
                    <p
                      key={decision.id}
                      className="mt-2 border-t border-slate-100 pt-2 text-[0.65rem] text-slate-400"
                    >
                      {titleCaseEnum(decision.decisionType)} by{" "}
                      {decision.decidedByUser.name}: {decision.reason}
                    </p>
                  ))}
                </li>
              ))}
            </ol>
          </PanelSection>

          <PanelSection
            eyebrow="Local AgencyZoom planning"
            title="Execution queue"
          >
            <p className="mb-4 text-xs leading-5 text-slate-500">
              Approval may move a planned command to Approved. Milestone 4
              provides no external executor and never simulates completion.
            </p>
            <ol className="space-y-3">
              {latestPlan?.plannedAgencyZoomCommands.map((command) => {
                const approvals = lead.approvalRequests.filter(
                  (approval) =>
                    approval.plannedAgencyZoomCommandId === command.id,
                );
                const queue = approvals.find(
                  (approval) => approval.executionQueueItem,
                )?.executionQueueItem;
                const hasPending = approvals.some(
                  (approval) =>
                    approval.status === ApprovalRequestStatus.PENDING,
                );
                return (
                  <li
                    key={command.id}
                    className="rounded-2xl border border-slate-200 p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-slate-700">
                          {titleCaseEnum(command.commandType)}
                        </p>
                        <p className="mt-1 text-[0.67rem] leading-5 text-slate-500">
                          {command.reason}
                        </p>
                      </div>
                      <SoftPill>
                        {queue
                          ? titleCaseEnum(queue.status)
                          : titleCaseEnum(command.lifecycleState)}
                      </SoftPill>
                    </div>
                    {!hasPending && !queue ? (
                      <form action={requestApprovalAction} className="mt-3">
                        <input type="hidden" name="leadId" value={lead.id} />
                        <input
                          type="hidden"
                          name="type"
                          value={
                            ApprovalRequestType.AGENCY_ZOOM_COMMAND_EXECUTION
                          }
                        />
                        <input
                          type="hidden"
                          name="decisionPlanId"
                          value={latestPlan.id}
                        />
                        <input
                          type="hidden"
                          name="plannedAgencyZoomCommandId"
                          value={command.id}
                        />
                        <input
                          type="hidden"
                          name="workflowId"
                          value={workflow?.id ?? ""}
                        />
                        <input
                          name="reason"
                          className="form-control"
                          minLength={3}
                          maxLength={1000}
                          placeholder="Reason to request human approval"
                          required
                        />
                        <button className="button-secondary mt-2">
                          Request execution approval
                        </button>
                      </form>
                    ) : null}
                    {queue ? (
                      <p className="mt-2 text-[0.63rem] text-slate-400">
                        Local queue · {queue.attemptCount} attempts · external
                        request sent: no
                      </p>
                    ) : null}
                  </li>
                );
              }) ?? <InfoBox>No deterministic command plan exists.</InfoBox>}
            </ol>
          </PanelSection>

          <PanelSection
            eyebrow="Versioned configuration"
            title="Behavior policy registry"
          >
            <p className="mb-4 text-xs leading-5 text-slate-500">
              Only Ava’s established identity constraints are active. Other
              behavior categories remain disabled drafts until the agency
              supplies approved rules.
            </p>
            <ol className="grid gap-2 sm:grid-cols-2">
              {configuration.policies.map((policy) => (
                <li
                  key={policy.id}
                  className="rounded-xl border border-slate-200 p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-[0.68rem] font-semibold text-slate-700">
                      {titleCaseEnum(policy.category)}
                    </p>
                    <SoftPill>
                      {policy.enabled
                        ? titleCaseEnum(policy.status)
                        : "Disabled"}
                    </SoftPill>
                  </div>
                  <p className="mt-1 text-[0.62rem] text-slate-400">
                    {policy.stableKey} · v{policy.version}
                  </p>
                </li>
              ))}
            </ol>
          </PanelSection>
        </div>
      </div>
    </section>
  );
}

function PanelSection({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <p className="eyebrow">{eyebrow}</p>
      <h3 className="mt-1.5 mb-4 text-base font-semibold text-slate-800">
        {title}
      </h3>
      {children}
    </section>
  );
}

function DataPoint({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <p className="eyebrow">{label}</p>
      <p className="mt-1.5 text-xs font-semibold text-slate-700">{value}</p>
    </div>
  );
}

function DarkPill({ children }: { children: React.ReactNode }) {
  return (
    <span className="rounded-full border border-slate-700 bg-slate-900 px-2.5 py-1 text-slate-200">
      {children}
    </span>
  );
}

function SoftPill({ children }: { children: React.ReactNode }) {
  return (
    <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-[0.58rem] font-bold tracking-wide text-slate-500">
      {children}
    </span>
  );
}

function InfoBox({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-xs leading-5 text-slate-500">
      {children}
    </p>
  );
}
