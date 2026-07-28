import type { CallbackStatus, HandoffStatus } from "@/generated/prisma/client";
import { InvalidTransitionError } from "@/lib/commands/errors";

export const HANDOFF_TRANSITIONS = {
  PREPARED: ["DIALING_AGENCY", "CANCELLED"],
  DIALING_AGENCY: [
    "AGENCY_ANSWERED",
    "NO_ANSWER",
    "CUSTOMER_DISCONNECTED",
    "TECHNICAL_FAILURE",
    "CANCELLED",
  ],
  AGENCY_ANSWERED: ["INTRODUCED", "REJECTED_BY_AGENCY", "TECHNICAL_FAILURE"],
  INTRODUCED: ["ACCEPTED", "REJECTED_BY_AGENCY", "CUSTOMER_DISCONNECTED"],
  ACCEPTED: ["CUSTOMER_CONNECTED", "CUSTOMER_DISCONNECTED"],
  CUSTOMER_CONNECTED: ["AVA_DISCONNECTED", "CUSTOMER_DISCONNECTED"],
  AVA_DISCONNECTED: ["COMPLETED", "TECHNICAL_FAILURE"],
  COMPLETED: [],
  NO_ANSWER: ["CALLBACK_REQUIRED", "DIALING_AGENCY", "CANCELLED"],
  REJECTED_BY_AGENCY: ["CALLBACK_REQUIRED", "DIALING_AGENCY", "CANCELLED"],
  CUSTOMER_DISCONNECTED: ["CALLBACK_REQUIRED", "CANCELLED"],
  TECHNICAL_FAILURE: ["CALLBACK_REQUIRED", "DIALING_AGENCY", "CANCELLED"],
  CALLBACK_REQUIRED: ["DIALING_AGENCY", "CANCELLED"],
  CANCELLED: [],
} as const satisfies Record<HandoffStatus, readonly HandoffStatus[]>;

export const CALLBACK_TRANSITIONS = {
  REQUESTED: ["SCHEDULED", "ASSIGNED", "CANCELLED", "EXPIRED"],
  SCHEDULED: ["ASSIGNED", "DUE_SOON", "DUE", "RESCHEDULED", "CANCELLED"],
  ASSIGNED: ["DUE_SOON", "DUE", "RESCHEDULED", "CANCELLED"],
  DUE_SOON: ["DUE", "RESCHEDULED", "CANCELLED"],
  DUE: ["ATTEMPTED", "RESCHEDULED", "CANCELLED", "EXPIRED"],
  ATTEMPTED: ["REACHED", "RESCHEDULED", "FAILED", "CANCELLED"],
  REACHED: ["COMPLETED", "RESCHEDULED"],
  RESCHEDULED: ["SCHEDULED", "ASSIGNED", "DUE_SOON", "DUE", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: [],
  FAILED: ["RESCHEDULED", "CANCELLED", "EXPIRED"],
  EXPIRED: [],
} as const satisfies Record<CallbackStatus, readonly CallbackStatus[]>;

export function requireHandoffTransition(
  from: HandoffStatus,
  to: HandoffStatus,
) {
  if (!(HANDOFF_TRANSITIONS[from] as readonly string[]).includes(to)) {
    throw new InvalidTransitionError(
      `Handoff transition from ${from} to ${to} is not allowed.`,
    );
  }
}

export function requireCallbackTransition(
  from: CallbackStatus,
  to: CallbackStatus,
) {
  if (!(CALLBACK_TRANSITIONS[from] as readonly string[]).includes(to)) {
    throw new InvalidTransitionError(
      `Callback transition from ${from} to ${to} is not allowed.`,
    );
  }
}
