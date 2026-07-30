import { AsyncLocalStorage } from "node:async_hooks";
import { secureId } from "@/lib/security/ids";

export type CorrelationIds = Readonly<{
  requestId: string;
  conversationId: string;
  traceId: string;
}>;

const storage = new AsyncLocalStorage<CorrelationIds>();

export function createCorrelationIds(
  input: Partial<CorrelationIds> = {},
): CorrelationIds {
  const ambient = storage.getStore();
  return Object.freeze({
    requestId: input.requestId?.trim() || ambient?.requestId || secureId("req"),
    conversationId:
      input.conversationId?.trim() ||
      ambient?.conversationId ||
      secureId("conv"),
    traceId: input.traceId?.trim() || ambient?.traceId || secureId("trace"),
  });
}

export function getAmbientCorrelationIds(): CorrelationIds | undefined {
  return storage.getStore();
}

export function getCorrelationIds(): CorrelationIds {
  return storage.getStore() ?? createCorrelationIds();
}

export function runWithCorrelation<T>(
  ids: Partial<CorrelationIds>,
  operation: () => T,
): T {
  return storage.run(createCorrelationIds(ids), operation);
}
