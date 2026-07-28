"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { QueueOperatorAction } from "@/generated/prisma/client";
import { requireAgencyContext } from "@/lib/auth/agency-context";
import {
  activatePolicy,
  generatePolicyImpactPreview,
  reviewPolicy,
} from "@/lib/commands/policy-service";
import { operateQueueItem } from "@/lib/commands/queue-service";
import { generateRetentionEligibilityPreview } from "@/lib/commands/retention-service";
import { runAndPersistSimulations } from "@/lib/commands/simulation-service";
import { prisma } from "@/lib/prisma";

function field(formData: FormData, key: string) {
  const value = formData.get(key);
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${key} is required.`);
  }
  return value.trim();
}

function message(error: unknown) {
  return error instanceof Error ? error.message : "Operation failed.";
}

function finish(result: { ok: boolean; message: string }) {
  revalidatePath("/dashboard/operations");
  const key = result.ok ? "notice" : "error";
  redirect(
    `/dashboard/operations?${key}=${encodeURIComponent(result.message)}`,
  );
}

export async function previewPolicyAction(formData: FormData) {
  let result;
  try {
    const context = await requireAgencyContext();
    await generatePolicyImpactPreview(prisma, context, {
      policyId: field(formData, "policyId"),
      reason: "Manual policy impact preview requested from operations.",
    });
    result = { ok: true, message: "Deterministic impact preview generated." };
  } catch (error) {
    result = { ok: false, message: message(error) };
  }
  finish(result);
}

export async function reviewPolicyAction(formData: FormData) {
  let result;
  try {
    const context = await requireAgencyContext();
    const decision = field(formData, "decision");
    if (!["APPROVE", "REQUEST_CHANGES", "REJECT"].includes(decision)) {
      throw new Error("Invalid policy review decision.");
    }
    await reviewPolicy(prisma, context, {
      policyId: field(formData, "policyId"),
      decision: decision as "APPROVE" | "REQUEST_CHANGES" | "REJECT",
      reason: field(formData, "reason"),
    });
    result = { ok: true, message: `Policy review recorded: ${decision}.` };
  } catch (error) {
    result = { ok: false, message: message(error) };
  }
  finish(result);
}

export async function activatePolicyAction(formData: FormData) {
  let result;
  try {
    const context = await requireAgencyContext();
    await activatePolicy(prisma, context, {
      policyId: field(formData, "policyId"),
      reason: field(formData, "reason"),
      emergencyOverride: false,
    });
    result = { ok: true, message: "Approved policy activated." };
  } catch (error) {
    result = { ok: false, message: message(error) };
  }
  finish(result);
}

export async function queueOperatorAction(formData: FormData) {
  let result;
  try {
    const context = await requireAgencyContext();
    const action = field(formData, "action");
    if (
      !Object.values(QueueOperatorAction).includes(
        action as QueueOperatorAction,
      )
    ) {
      throw new Error("Invalid queue action.");
    }
    await operateQueueItem(prisma, context, {
      queueItemId: field(formData, "queueItemId"),
      action: action as QueueOperatorAction,
      reason: field(formData, "reason"),
    });
    result = { ok: true, message: `Local queue action recorded: ${action}.` };
  } catch (error) {
    result = { ok: false, message: message(error) };
  }
  finish(result);
}

export async function runSimulationsAction() {
  let result;
  try {
    const context = await requireAgencyContext();
    const run = await runAndPersistSimulations(prisma, context, {
      label: "Manual operations regression",
    });
    result = {
      ok: true,
      message: `Simulation run ${run.status.toLowerCase()}: ${run.sessions.length} scenarios.`,
    };
  } catch (error) {
    result = { ok: false, message: message(error) };
  }
  finish(result);
}

export async function previewRetentionAction() {
  let result;
  try {
    const context = await requireAgencyContext();
    await generateRetentionEligibilityPreview(prisma, context);
    result = {
      ok: true,
      message: "Retention eligibility preview generated; no records deleted.",
    };
  } catch (error) {
    result = { ok: false, message: message(error) };
  }
  finish(result);
}
