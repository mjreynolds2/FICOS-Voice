import type { MetricKind, PrismaClient } from "@/generated/prisma/client";
import type { CorrelationIds } from "@/lib/observability/correlation";
import { asJson } from "@/lib/commands/audit";
import { sanitizePersistenceValue } from "@/lib/privacy/persistence-sanitizer";

export const METRIC_KEYS = {
  activeConversations: "conversations.active",
  callbackQueue: "callbacks.queue_depth",
  handoffQueue: "handoffs.queue_depth",
  processingLatency: "operations.processing_latency_ms",
  policyExecution: "policies.execution_count",
  errors: "errors.count",
  retries: "retries.count",
} as const;

export type MetricPoint = {
  key: string;
  kind: MetricKind;
  value: number;
  labels?: Record<string, string>;
};

export class InMemoryMetrics {
  private readonly points: MetricPoint[] = [];

  record(point: MetricPoint): void {
    this.points.push({ ...point, labels: { ...point.labels } });
  }

  snapshot(): readonly MetricPoint[] {
    return this.points.map((point) => ({
      ...point,
      labels: { ...point.labels },
    }));
  }

  sum(key: string): number {
    return this.points
      .filter((point) => point.key === key)
      .reduce((total, point) => total + point.value, 0);
  }
}

export async function persistMetric(
  db: PrismaClient,
  correlation: CorrelationIds,
  point: MetricPoint,
  agencyId?: string,
): Promise<void> {
  await db.metricEvent.create({
    data: {
      agencyId,
      metricKey: point.key,
      kind: point.kind,
      value: point.value,
      labels: asJson(
        sanitizePersistenceValue(point.labels ?? {}, { context: "metric" }),
      ),
      ...correlation,
    },
  });
}
