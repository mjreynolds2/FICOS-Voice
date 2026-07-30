import { TraceEventStatus, type PrismaClient } from "@/generated/prisma/client";
import { asJson } from "@/lib/commands/audit";
import type { CorrelationIds } from "@/lib/observability/correlation";
import { sanitizePersistenceValue } from "@/lib/privacy/persistence-sanitizer";

export const TRACE_OPERATIONS = {
  policyExecution: "policy.execution",
  conversationLifecycle: "conversation.lifecycle",
  callback: "callback.lifecycle",
  handoff: "handoff.lifecycle",
  authorization: "authorization.check",
  dashboard: "dashboard.operation",
} as const;

export async function traceOperation<T>(
  db: PrismaClient,
  input: {
    agencyId?: string;
    component: string;
    operation: string;
    correlation: CorrelationIds;
    attributes?: Record<string, unknown>;
    clock?: () => number;
  },
  operation: () => Promise<T>,
): Promise<T> {
  const clock = input.clock ?? Date.now;
  const started = clock();
  await db.traceEvent.create({
    data: {
      agencyId: input.agencyId,
      ...input.correlation,
      component: input.component,
      operation: input.operation,
      eventName: `${input.operation}.started`,
      status: TraceEventStatus.STARTED,
      attributes: asJson(
        sanitizePersistenceValue(input.attributes ?? {}, { context: "trace" }),
      ),
    },
  });
  try {
    const result = await operation();
    await db.traceEvent.create({
      data: {
        agencyId: input.agencyId,
        ...input.correlation,
        component: input.component,
        operation: input.operation,
        eventName: `${input.operation}.completed`,
        status: TraceEventStatus.SUCCEEDED,
        durationMs: Math.max(0, clock() - started),
        attributes: asJson(
          sanitizePersistenceValue(input.attributes ?? {}, {
            context: "trace",
          }),
        ),
      },
    });
    return result;
  } catch (error) {
    await db.traceEvent.create({
      data: {
        agencyId: input.agencyId,
        ...input.correlation,
        component: input.component,
        operation: input.operation,
        eventName: `${input.operation}.failed`,
        status: TraceEventStatus.FAILED,
        durationMs: Math.max(0, clock() - started),
        attributes: asJson(
          sanitizePersistenceValue(
            {
              ...input.attributes,
              errorClass: error instanceof Error ? error.name : "UnknownError",
            },
            { context: "trace" },
          ),
        ),
      },
    });
    throw error;
  }
}
