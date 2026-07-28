import { describe, expect, it } from "vitest";
import {
  SimulatedAgencyZoomAdapter,
  SimulatedRealtimeVoiceProvider,
  SimulatedTelephonyProvider,
} from "@/lib/providers";

const occurredAt = "2026-07-27T18:00:00.000Z";

describe("provider-neutral simulated adapters", () => {
  it("implements telephony idempotency without external execution", async () => {
    const provider = new SimulatedTelephonyProvider();
    const command = {
      commandId: "command-1",
      type: "INITIATE_TRANSFER" as const,
      agencyId: "agency-1",
      idempotencyKey: "transfer:1",
      occurredAt,
      payload: { timeoutSeconds: 15 },
    };
    const first = await provider.execute(command);
    const duplicate = await provider.execute(command);

    expect(first).toMatchObject({
      ok: true,
      duplicate: false,
      simulated: true,
    });
    expect(duplicate).toMatchObject({
      ok: true,
      duplicate: true,
      simulated: true,
    });
  });

  it("emits deterministic transcript fixtures without contacting a model", async () => {
    const provider = new SimulatedRealtimeVoiceProvider([
      {
        key: "fixture",
        entries: [{ speaker: "CUSTOMER", text: "Fixture only." }],
      },
    ]);
    const result = await provider.execute({
      commandId: "voice-1",
      type: "CREATE_SESSION",
      agencyId: "agency-1",
      idempotencyKey: "voice:1",
      occurredAt,
      payload: { fixtureKey: "fixture" },
    });

    expect(result.ok && result.value.events[0]?.payload).toMatchObject({
      aiModelContacted: false,
      deterministicTranscript: [{ speaker: "CUSTOMER", text: "Fixture only." }],
    });
    expect(result.ok && result.value.usage).toEqual({
      inputUnits: 0,
      outputUnits: 0,
    });
  });

  it("validates CRM mappings and classifies simulated failures", async () => {
    const provider = new SimulatedAgencyZoomAdapter();
    const missing = await provider.execute({
      commandId: "crm-1",
      type: "UPDATE_LEAD",
      agencyId: "agency-1",
      idempotencyKey: "crm:missing",
      occurredAt,
      payload: {},
    });
    const failed = await provider.execute({
      commandId: "crm-2",
      type: "UPDATE_LEAD",
      agencyId: "agency-1",
      idempotencyKey: "crm:failed",
      occurredAt,
      payload: {
        agencyZoomLeadId: "AZ-1",
        simulateFailure: true,
      },
    });

    expect(missing.ok).toBe(false);
    expect(!missing.ok && missing.error.retry).toBe("OPERATOR_REVIEW");
    expect(failed.ok && failed.value).toMatchObject({
      status: "SIMULATED_FAILED",
      retryClassification: "OPERATOR_REVIEW",
      mappedPayload: {
        simulated: true,
        externalRequestSent: false,
      },
    });
  });
});
