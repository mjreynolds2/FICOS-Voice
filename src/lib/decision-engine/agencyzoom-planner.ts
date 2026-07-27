import type {
  DecisionEngineInput,
  PlannedAgencyZoomCommand,
  ReadinessResult,
  RecommendedNextAction,
} from "@/lib/decision-engine/types";
import { DECISION_ENGINE_VERSION } from "@/lib/decision-engine/texas-rules";

export const SUPPORTED_AGENCY_ZOOM_COMMANDS = [
  "MOVE_AGENCY_ZOOM_LEAD_STAGE",
  "ASSIGN_AGENCY_ZOOM_LEAD",
  "REASSIGN_AGENCY_ZOOM_LEAD",
  "ADD_AGENCY_ZOOM_NOTE",
  "CREATE_AGENCY_ZOOM_TASK",
  "UPDATE_AGENCY_ZOOM_LEAD",
  "MARK_AGENCY_ZOOM_LEAD_QUOTED",
  "MARK_AGENCY_ZOOM_LEAD_CONTACTED",
  "MARK_AGENCY_ZOOM_LEAD_DEAD",
  "REQUEST_AGENCY_ZOOM_SYNCHRONIZATION",
] as const;

const STAGE_BY_ACTION: Partial<
  Record<RecommendedNextAction["action"], string>
> = {
  PREPARE_FOR_QUOTE: "Quote Ready",
  NEEDS_HUMAN_REVIEW: "Needs Review",
  CONFIRM_LEAD_TYPE: "Needs Review",
  CONFIRM_CONSENT: "Consent Review",
  COMPLETE_AUTO_INTAKE: "Intake",
  COMPLETE_HOME_INTAKE: "Intake",
  COMPLETE_BUNDLED_INTAKE: "Intake",
  SCHEDULE_CALLBACK: "Callback Scheduled",
  DO_NOT_CONTACT: "Do Not Contact",
};

type CommandDraft = Omit<
  PlannedAgencyZoomCommand,
  | "lifecycleState"
  | "readyToExecute"
  | "idempotencyBasis"
  | "originatingEngineVersion"
> & {
  sequence: number;
};

function finalize(
  input: DecisionEngineInput,
  draft: CommandDraft,
): PlannedAgencyZoomCommand {
  return {
    ...draft,
    lifecycleState: "RECOMMENDED",
    readyToExecute: draft.missingRequiredValues.length === 0,
    idempotencyBasis: [
      input.lead.agencyId,
      input.lead.id,
      input.lead.version,
      DECISION_ENGINE_VERSION,
      draft.commandType,
      draft.sequence,
    ].join(":"),
    originatingEngineVersion: DECISION_ENGINE_VERSION,
  };
}

export function planAgencyZoomCommands(
  input: DecisionEngineInput,
  nextAction: RecommendedNextAction,
  readiness: ReadinessResult,
): PlannedAgencyZoomCommand[] {
  const commands: CommandDraft[] = [];
  const profile = input.agencyZoom;
  const agencyZoomLeadId = profile?.agencyZoomLeadId ?? null;
  const knownBase = {
    agencyZoomLeadId,
    externalRecordVersion: profile?.externalRecordVersion ?? null,
  };

  if (!agencyZoomLeadId || !profile?.lastSynchronizedAt) {
    commands.push({
      sequence: commands.length + 1,
      commandType: "REQUEST_AGENCY_ZOOM_SYNCHRONIZATION",
      reason:
        "AgencyZoom identity or synchronization metadata is missing or incomplete.",
      requiredInputs: ["agencyId", "leadId"],
      currentKnownValues: {
        agencyId: input.lead.agencyId,
        leadId: input.lead.id,
        agencyZoomLeadId,
      },
      missingRequiredValues: [],
      executionTiming: "MANUAL_REVIEW",
      requiresHumanApproval: true,
    });
  }

  const recommendedStage = STAGE_BY_ACTION[nextAction.action];
  if (recommendedStage && profile?.stage !== recommendedStage) {
    commands.push({
      sequence: commands.length + 1,
      commandType: "MOVE_AGENCY_ZOOM_LEAD_STAGE",
      reason: `The deterministic next action maps to the proposed "${recommendedStage}" stage.`,
      requiredInputs: ["agencyZoomLeadId", "targetStage"],
      currentKnownValues: {
        ...knownBase,
        currentStage: profile?.stage ?? null,
        targetStage: recommendedStage,
      },
      missingRequiredValues: agencyZoomLeadId ? [] : ["agencyZoomLeadId"],
      executionTiming: "IMMEDIATE_AFTER_APPROVAL",
      requiresHumanApproval: true,
    });
  }

  commands.push({
    sequence: commands.length + 1,
    commandType: "ADD_AGENCY_ZOOM_NOTE",
    reason: "Preserve the deterministic plan summary for future agency review.",
    requiredInputs: ["agencyZoomLeadId", "noteText"],
    currentKnownValues: {
      ...knownBase,
      noteText: `${nextAction.label}: ${nextAction.reason}`,
    },
    missingRequiredValues: agencyZoomLeadId ? [] : ["agencyZoomLeadId"],
    executionTiming: "AFTER_CONTACT",
    requiresHumanApproval: true,
  });

  if (
    [
      "COMPLETE_AUTO_INTAKE",
      "COMPLETE_HOME_INTAKE",
      "COMPLETE_BUNDLED_INTAKE",
      "SCHEDULE_CALLBACK",
      "NEEDS_HUMAN_REVIEW",
      "CONFIRM_CONSENT",
      "CONFIRM_LEAD_TYPE",
    ].includes(nextAction.action)
  ) {
    commands.push({
      sequence: commands.length + 1,
      commandType: "CREATE_AGENCY_ZOOM_TASK",
      reason: "The recommended next action requires tracked follow-up.",
      requiredInputs: ["agencyZoomLeadId", "taskTitle"],
      currentKnownValues: {
        ...knownBase,
        taskTitle: nextAction.label,
        callbackAt: input.lead.nextCallbackAt ?? null,
      },
      missingRequiredValues: agencyZoomLeadId ? [] : ["agencyZoomLeadId"],
      executionTiming:
        nextAction.action === "SCHEDULE_CALLBACK"
          ? "AT_CALLBACK_TIME"
          : "IMMEDIATE_AFTER_APPROVAL",
      requiresHumanApproval: true,
    });
  }

  if (input.lead.assignedToId) {
    commands.push({
      sequence: commands.length + 1,
      commandType: profile?.externalAssignee
        ? "REASSIGN_AGENCY_ZOOM_LEAD"
        : "ASSIGN_AGENCY_ZOOM_LEAD",
      reason:
        "The FICOS lead has an agency assignment that can be reconciled later.",
      requiredInputs: ["agencyZoomLeadId", "externalAssignee"],
      currentKnownValues: {
        ...knownBase,
        ficosAssignedToId: input.lead.assignedToId,
        externalAssignee: profile?.externalAssignee ?? null,
      },
      missingRequiredValues: [
        ...(agencyZoomLeadId ? [] : ["agencyZoomLeadId"]),
        "externalAssignee",
      ],
      executionTiming: "MANUAL_REVIEW",
      requiresHumanApproval: true,
    });
  }

  commands.push({
    sequence: commands.length + 1,
    commandType: "UPDATE_AGENCY_ZOOM_LEAD",
    reason:
      "The future integration can reconcile the current FICOS status and product classification.",
    requiredInputs: ["agencyZoomLeadId", "externalRecordVersion"],
    currentKnownValues: {
      ...knownBase,
      ficosStatus: input.lead.status,
      readinessStatus: readiness.status,
    },
    missingRequiredValues: [
      ...(agencyZoomLeadId ? [] : ["agencyZoomLeadId"]),
      ...(profile?.externalRecordVersion ? [] : ["externalRecordVersion"]),
    ],
    executionTiming: "MANUAL_REVIEW",
    requiresHumanApproval: true,
  });

  if (input.lead.status === "CONTACTED") {
    commands.push({
      sequence: commands.length + 1,
      commandType: "MARK_AGENCY_ZOOM_LEAD_CONTACTED",
      reason: "FICOS currently records the lead as contacted.",
      requiredInputs: ["agencyZoomLeadId"],
      currentKnownValues: knownBase,
      missingRequiredValues: agencyZoomLeadId ? [] : ["agencyZoomLeadId"],
      executionTiming: "AFTER_CONTACT",
      requiresHumanApproval: true,
    });
  }
  if (input.lead.status === "QUOTED") {
    commands.push({
      sequence: commands.length + 1,
      commandType: "MARK_AGENCY_ZOOM_LEAD_QUOTED",
      reason: "FICOS currently records the lead as quoted.",
      requiredInputs: ["agencyZoomLeadId"],
      currentKnownValues: knownBase,
      missingRequiredValues: agencyZoomLeadId ? [] : ["agencyZoomLeadId"],
      executionTiming: "WHEN_QUOTE_READY",
      requiresHumanApproval: true,
    });
  }
  if (
    input.lead.status === "LOST" ||
    input.lead.status === "DO_NOT_CONTACT" ||
    input.lead.archivedAt
  ) {
    commands.push({
      sequence: commands.length + 1,
      commandType: "MARK_AGENCY_ZOOM_LEAD_DEAD",
      reason:
        "The FICOS lead is lost, archived, or marked Do Not Contact and requires human-confirmed disposition.",
      requiredInputs: ["agencyZoomLeadId", "dispositionReason"],
      currentKnownValues: {
        ...knownBase,
        dispositionReason: input.lead.archivedAt
          ? "Archived in FICOS"
          : input.lead.status,
      },
      missingRequiredValues: agencyZoomLeadId ? [] : ["agencyZoomLeadId"],
      executionTiming: "MANUAL_REVIEW",
      requiresHumanApproval: true,
    });
  }

  return commands.map((command) => finalize(input, command));
}
