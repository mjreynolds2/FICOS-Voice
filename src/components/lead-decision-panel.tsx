import {
  AlertTriangle,
  ArrowRight,
  Bot,
  BrainCircuit,
  CheckCircle2,
  CircleSlash2,
  Clock3,
  FileQuestion,
  Gauge,
  History,
  ListChecks,
  RefreshCw,
  Route,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { generateDecisionPlanAction } from "@/app/dashboard/leads/actions";
import type { getLeadDetail } from "@/lib/data/dashboard";
import type {
  CallFlowStep,
  ClassificationResult,
  ConsentEvaluation,
  DecisionQuestion,
  MissingInformationItem,
  ProductSignal,
  ReadinessResult,
  RecommendedNextAction,
} from "@/lib/decision-engine/types";
import { formatDate, titleCaseEnum } from "@/lib/presentation";

type LeadDetail = NonNullable<Awaited<ReturnType<typeof getLeadDetail>>>;

function asValue<T>(value: unknown): T {
  return value as T;
}

export function LeadDecisionPanel({ lead }: { lead: LeadDetail }) {
  const latest = lead.decisionPlans[0];
  const stale = latest ? latest.leadVersion !== lead.version : false;

  return (
    <section className="card overflow-hidden">
      <div className="border-b border-slate-200 bg-[var(--brand)] px-5 py-5 text-white sm:px-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2 text-emerald-100">
              <BrainCircuit className="size-4" />
              <p className="text-[0.67rem] font-bold tracking-[0.14em] uppercase">
                Texas decision engine
              </p>
            </div>
            <h2 className="mt-1.5 text-xl font-semibold tracking-[-0.03em]">
              Deterministic call plan
            </h2>
            <p className="mt-1 max-w-2xl text-xs leading-5 text-emerald-50/75">
              Versioned rules analyze the current lead record. No call, AI
              model, or AgencyZoom action is executed.
            </p>
          </div>
          {!lead.archivedAt ? (
            <form action={generateDecisionPlanAction}>
              <input type="hidden" name="leadId" value={lead.id} />
              <button
                type="submit"
                className="focus-ring inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-bold text-[var(--brand)] shadow-sm hover:bg-emerald-50"
              >
                <Sparkles className="size-3.5" />
                {latest ? "Generate new version" : "Generate call plan"}
              </button>
            </form>
          ) : null}
        </div>
      </div>

      {latest ? (
        <DecisionPlanDetail
          leadVersion={lead.version}
          plan={latest}
          history={lead.decisionPlans}
          stale={stale}
        />
      ) : (
        <div className="px-5 py-10 text-center sm:px-6">
          <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-emerald-50 text-[var(--brand)]">
            <FileQuestion className="size-5" />
          </span>
          <p className="mt-4 text-sm font-semibold text-slate-800">
            No decision plan has been generated
          </p>
          <p className="mx-auto mt-1 max-w-lg text-xs leading-5 text-slate-500">
            Generate an immutable snapshot to classify the lead, evaluate
            consent and readiness, order intake questions, and recommend future
            AgencyZoom commands.
          </p>
        </div>
      )}
    </section>
  );
}

function DecisionPlanDetail({
  leadVersion,
  plan,
  history,
  stale,
}: {
  leadVersion: number;
  plan: LeadDetail["decisionPlans"][number];
  history: LeadDetail["decisionPlans"];
  stale: boolean;
}) {
  const classification = asValue<ClassificationResult>(
    plan.classificationResult,
  );
  const readiness = asValue<ReadinessResult>(plan.readinessResult);
  const consent = asValue<ConsentEvaluation>(plan.consentEvaluation);
  const missing = asValue<MissingInformationItem[]>(plan.missingInformation);
  const questions = asValue<DecisionQuestion[]>(plan.questionPlan);
  const callFlow = asValue<CallFlowStep[]>(plan.recommendedCallFlow);
  const nextAction = asValue<RecommendedNextAction>(plan.recommendedNextAction);

  return (
    <div className="space-y-6 p-5 sm:p-6">
      {stale ? (
        <div className="flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-950">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <div>
            <p className="text-xs font-bold">Plan is stale</p>
            <p className="mt-1 text-xs leading-5">
              This plan used lead version {plan.leadVersion}; the current lead
              is version {leadVersion}. Generate a new immutable plan before
              relying on the recommendations.
            </p>
          </div>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric
          label="Plan"
          value={`Version ${plan.planVersion}`}
          detail={plan.engineVersion}
          icon={RefreshCw}
        />
        <Metric
          label="Classification"
          value={titleCaseEnum(plan.classifiedLeadType)}
          detail={`${titleCaseEnum(plan.classificationConfidence)} confidence`}
          icon={BrainCircuit}
        />
        <Metric
          label="Readiness"
          value={`${plan.readinessScore}/100`}
          detail={titleCaseEnum(plan.readinessStatus)}
          icon={Gauge}
        />
        <Metric
          label="Next action"
          value={nextAction.label}
          detail={`Lead v${plan.leadVersion}`}
          icon={ArrowRight}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <PlanSection
          eyebrow="Classification"
          title="Evidence & confidence"
          icon={BrainCircuit}
        >
          <p className="text-xs leading-5 text-slate-600">
            {classification.reason}
          </p>
          <div className="mt-3 space-y-2">
            {classification.supportingSignals.map((signal) => (
              <SignalRow key={signal.key} signal={signal} supporting />
            ))}
            {classification.conflictingSignals.map((signal) => (
              <SignalRow key={signal.key} signal={signal} supporting={false} />
            ))}
            {!classification.supportingSignals.length &&
            !classification.conflictingSignals.length ? (
              <Empty text="No deterministic product signals are available." />
            ) : null}
          </div>
        </PlanSection>

        <PlanSection
          eyebrow="Transparent scoring"
          title="Readiness"
          icon={Gauge}
        >
          <div className="space-y-2">
            {readiness.scoringBreakdown.map((entry) => (
              <div
                key={entry.key}
                className="flex justify-between gap-4 rounded-xl bg-slate-50 px-3 py-2.5"
              >
                <p className="text-xs leading-5 text-slate-600">
                  {entry.explanation}
                </p>
                <span
                  className={`text-xs font-bold ${entry.points < 0 ? "text-red-700" : "text-emerald-700"}`}
                >
                  {entry.points > 0 ? "+" : ""}
                  {entry.points}
                </span>
              </div>
            ))}
          </div>
          <IssueList
            title="Blocking issues"
            items={readiness.blockingIssues}
            tone="block"
          />
          <IssueList title="Warnings" items={readiness.warnings} tone="warn" />
        </PlanSection>

        <PlanSection
          eyebrow="Append-only evaluation"
          title="Consent"
          icon={ShieldCheck}
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[0.67rem] font-bold text-slate-700">
              {titleCaseEnum(consent.effectiveConsentState)}
            </span>
            <span className="text-xs text-slate-500">
              Supported:{" "}
              {consent.contactMethodsCurrentlySupported.length
                ? consent.contactMethodsCurrentlySupported
                    .map(titleCaseEnum)
                    .join(", ")
                : "none"}
            </span>
          </div>
          <p className="mt-3 text-xs leading-5 text-slate-600">
            {consent.recommendedConsentQuestion ??
              "A supported method has effective granted consent."}
          </p>
          <IssueList
            title="Consent issues"
            items={consent.blockingIssues}
            tone="block"
          />
        </PlanSection>

        <PlanSection
          eyebrow="Product intake"
          title="Missing information"
          icon={ListChecks}
        >
          <div className="space-y-2">
            {missing.length ? (
              missing.map((item) => (
                <div
                  key={item.key}
                  className="rounded-xl border border-slate-200 px-3 py-2.5"
                >
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-xs font-semibold text-slate-700">
                      {item.label}
                    </p>
                    <span className="text-[0.62rem] font-bold text-slate-400 uppercase">
                      {titleCaseEnum(item.answerState)}
                    </span>
                  </div>
                  <p className="mt-1 text-[0.67rem] leading-5 text-slate-500">
                    {item.reason}
                  </p>
                </div>
              ))
            ) : (
              <Empty text="No required intake gaps were identified." />
            )}
          </div>
        </PlanSection>
      </div>

      <PlanSection
        eyebrow="Ordered plan"
        title="Recommended questions"
        icon={ListChecks}
      >
        <div className="space-y-2">
          {questions.length ? (
            questions.map((question, index) => (
              <article
                key={question.key}
                className="grid gap-3 rounded-2xl border border-slate-200 p-4 sm:grid-cols-[2rem_1fr_auto]"
              >
                <span className="grid size-8 place-items-center rounded-xl bg-emerald-50 text-xs font-bold text-[var(--brand)]">
                  {index + 1}
                </span>
                <div>
                  <p className="text-sm font-semibold text-slate-800">
                    {question.text}
                  </p>
                  <p className="mt-1 text-xs leading-5 text-slate-500">
                    {question.reason}
                  </p>
                  <p className="mt-1 text-[0.62rem] text-slate-400">
                    {question.key} · {question.category}
                  </p>
                </div>
                <div className="text-right text-[0.62rem] font-bold text-slate-400 uppercase">
                  <p>{question.required ? "Required" : "Optional"}</p>
                  <p className="mt-1">
                    {titleCaseEnum(question.currentAnswerState)}
                  </p>
                </div>
              </article>
            ))
          ) : (
            <Empty text="No questions are currently recommended." />
          )}
        </div>
      </PlanSection>

      <div className="grid gap-4 xl:grid-cols-2">
        <PlanSection
          eyebrow="Structured sequence"
          title="Recommended call flow"
          icon={Route}
        >
          <div className="space-y-2">
            {callFlow.map((step, index) => (
              <div
                key={step.key}
                className="flex gap-3 rounded-xl border border-slate-200 p-3"
              >
                <span className="mt-0.5 text-[0.65rem] font-bold text-slate-400">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <div>
                  <p className="text-xs font-semibold text-slate-700">
                    {step.label}
                  </p>
                  <p className="mt-1 text-[0.67rem] leading-5 text-slate-500">
                    {step.purpose}
                  </p>
                  {step.promptAssetKey ? (
                    <p className="mt-1 text-[0.6rem] font-semibold text-emerald-700">
                      Prompt reference: {step.promptAssetKey} v1
                    </p>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </PlanSection>

        <PlanSection
          eyebrow="Future CRM work"
          title="Planned AgencyZoom commands"
          icon={Bot}
        >
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[0.67rem] leading-5 text-amber-900">
            Recommended only. Nothing is approved, executable through an
            integration, or executed by the Milestone 4 local queue.
          </div>
          <div className="mt-3 space-y-2">
            {plan.plannedAgencyZoomCommands.map((command) => (
              <article
                key={command.id}
                className="rounded-xl border border-slate-200 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-700">
                    {titleCaseEnum(command.commandType)}
                  </p>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[0.6rem] font-bold ${
                      command.readyToExecute
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-amber-50 text-amber-800"
                    }`}
                  >
                    {command.readyToExecute ? "Inputs ready" : "Missing inputs"}
                  </span>
                </div>
                <p className="mt-1 text-[0.67rem] leading-5 text-slate-500">
                  {command.reason}
                </p>
                <p className="mt-1 text-[0.6rem] text-slate-400">
                  {titleCaseEnum(command.lifecycleState)} ·{" "}
                  {titleCaseEnum(command.executionTiming)} · Human approval{" "}
                  {command.requiresHumanApproval ? "required" : "not required"}
                </p>
              </article>
            ))}
          </div>
        </PlanSection>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.25fr_0.75fr]">
        <PlanSection
          eyebrow="Recommended next action"
          title={nextAction.label}
          icon={ArrowRight}
        >
          <p className="text-sm leading-6 text-slate-600">
            {nextAction.reason}
          </p>
          <p className="mt-3 text-[0.67rem] text-slate-400">
            Product recommendation: {titleCaseEnum(plan.productRecommendation)}{" "}
            · Bundle opportunity: {plan.bundleOpportunity ? "Yes" : "No"}
          </p>
        </PlanSection>

        <PlanSection
          eyebrow="Immutable versions"
          title="Plan history"
          icon={History}
        >
          <div className="space-y-2">
            {history.map((historical) => (
              <div
                key={historical.id}
                className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5"
              >
                <div>
                  <p className="text-xs font-semibold text-slate-700">
                    Version {historical.planVersion}
                  </p>
                  <p className="mt-0.5 text-[0.62rem] text-slate-400">
                    Lead v{historical.leadVersion} ·{" "}
                    {historical.generatedByUser.name}
                  </p>
                </div>
                <p className="text-[0.62rem] text-slate-400">
                  {formatDate(historical.generatedAt)}
                </p>
              </div>
            ))}
          </div>
        </PlanSection>
      </div>
    </div>
  );
}

function Metric({
  label,
  value,
  detail,
  icon: Icon,
}: {
  label: string;
  value: string;
  detail: string;
  icon: typeof Clock3;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-[#fbfcf9] p-4">
      <div className="flex items-center justify-between">
        <p className="eyebrow">{label}</p>
        <Icon className="size-3.5 text-slate-400" />
      </div>
      <p className="mt-2 text-sm font-semibold text-slate-800">{value}</p>
      <p className="mt-1 text-[0.62rem] text-slate-400">{detail}</p>
    </div>
  );
}

function PlanSection({
  eyebrow,
  title,
  icon: Icon,
  children,
}: {
  eyebrow: string;
  title: string;
  icon: typeof Clock3;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-slate-200 p-4 sm:p-5">
      <div className="mb-4 flex items-center gap-3">
        <span className="grid size-9 place-items-center rounded-xl bg-emerald-50 text-[var(--brand)]">
          <Icon className="size-4" />
        </span>
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <h3 className="mt-0.5 text-sm font-semibold text-slate-800">
            {title}
          </h3>
        </div>
      </div>
      {children}
    </section>
  );
}

function SignalRow({
  signal,
  supporting,
}: {
  signal: ProductSignal;
  supporting: boolean;
}) {
  return (
    <div className="flex gap-3 rounded-xl border border-slate-200 p-3">
      {supporting ? (
        <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-emerald-600" />
      ) : (
        <CircleSlash2 className="mt-0.5 size-3.5 shrink-0 text-amber-600" />
      )}
      <div>
        <p className="text-xs font-semibold text-slate-700">
          {signal.description}
        </p>
        <p className="mt-1 text-[0.62rem] text-slate-400">
          {signal.source} · weight {signal.weight} ·{" "}
          {titleCaseEnum(signal.confidence)}
        </p>
      </div>
    </div>
  );
}

function IssueList({
  title,
  items,
  tone,
}: {
  title: string;
  items: string[];
  tone: "block" | "warn";
}) {
  if (!items.length) return null;
  return (
    <div
      className={`mt-3 rounded-xl p-3 ${
        tone === "block"
          ? "border border-red-100 bg-red-50"
          : "border border-amber-100 bg-amber-50"
      }`}
    >
      <p
        className={`text-[0.65rem] font-bold ${
          tone === "block" ? "text-red-800" : "text-amber-800"
        }`}
      >
        {title}
      </p>
      <ul className="mt-1 space-y-1">
        {items.map((item) => (
          <li
            key={item}
            className={`text-[0.67rem] leading-5 ${
              tone === "block" ? "text-red-700" : "text-amber-700"
            }`}
          >
            • {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="text-xs leading-5 text-slate-400">{text}</p>;
}
