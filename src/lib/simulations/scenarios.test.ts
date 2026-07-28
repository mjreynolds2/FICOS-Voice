import { describe, expect, it } from "vitest";
import {
  compareSimulationPolicySets,
  runDeterministicSimulations,
  SIMULATION_SCENARIOS,
} from "@/lib/simulations";

const policies = {
  "ava.transfer.core": { defaultAnswerTimeoutSeconds: 15 },
  "ava.cross-sell.core": { maximumBundleDeclines: 2 },
  "ava.callback.core": { maximumSpecificTimeAttempts: 3 },
};

describe("Milestone 5 deterministic end-to-end simulations", () => {
  it("passes all required scenarios without an external side effect", async () => {
    const reports = await runDeterministicSimulations(policies);

    expect(reports).toHaveLength(SIMULATION_SCENARIOS.length);
    expect(reports.every((report) => report.passed)).toBe(true);
    expect(
      reports.every(
        (report) =>
          !report.externalCallsMade &&
          !report.externalCrmWrites &&
          !report.aiModelContacted,
      ),
    ).toBe(true);
    expect(
      reports.find((report) => report.scenarioKey === "remove-me")?.artifacts,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "DO_NOT_CONTACT" }),
      ]),
    );
  });

  it("produces deterministic output for identical policy sets", async () => {
    await expect(runDeterministicSimulations(policies)).resolves.toEqual(
      await runDeterministicSimulations(policies),
    );
  });

  it("reports policy-impact differences without AI", async () => {
    const differences = await compareSimulationPolicySets(policies, {
      ...policies,
      "ava.transfer.core": { defaultAnswerTimeoutSeconds: 20 },
    });

    expect(
      differences.find(
        (difference) => difference.scenarioKey === "agency-no-answer",
      ),
    ).toMatchObject({ changed: true });
  });
});
