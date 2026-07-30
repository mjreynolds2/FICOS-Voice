export type DependencyStatus = {
  name: string;
  status: "UP" | "DOWN" | "DEGRADED";
  required: boolean;
  detail?: string;
};

export type HealthSnapshot = {
  status: "HEALTHY" | "DEGRADED" | "UNHEALTHY";
  timestamp: string;
  liveness: boolean;
  readiness: boolean;
  simulation: { enabled: true; externalProvidersConnected: false };
  dependencies: DependencyStatus[];
};

export class HealthService {
  constructor(
    private readonly checks: Array<() => Promise<DependencyStatus>>,
    private readonly clock: () => Date = () => new Date(),
    private readonly requireProductionBootstrap = false,
  ) {}

  liveness() {
    return { alive: true, timestamp: this.clock().toISOString() };
  }

  async snapshot(): Promise<HealthSnapshot> {
    const dependencies = await Promise.all(
      this.checks.map(async (check) => {
        try {
          return await check();
        } catch (error) {
          const safeFailure = serializePersistenceSafeFailure(error);
          return {
            name: "unknown",
            status: "DOWN" as const,
            required: true,
            detail: safeFailure.summary,
          };
        }
      }),
    );
    const requiredDown = dependencies.some(
      (item) => item.required && item.status === "DOWN",
    );
    const bootstrapReady =
      !this.requireProductionBootstrap ||
      (
        await import("@/lib/recovery/production-bootstrap")
      ).productionBootstrapComplete();
    const degraded = dependencies.some((item) => item.status !== "UP");
    return {
      status:
        requiredDown || !bootstrapReady
          ? "UNHEALTHY"
          : degraded
            ? "DEGRADED"
            : "HEALTHY",
      timestamp: this.clock().toISOString(),
      liveness: true,
      readiness: !requiredDown && bootstrapReady,
      simulation: { enabled: true, externalProvidersConnected: false },
      dependencies,
    };
  }
}
import { serializePersistenceSafeFailure } from "@/lib/privacy/persistence-sanitizer";
