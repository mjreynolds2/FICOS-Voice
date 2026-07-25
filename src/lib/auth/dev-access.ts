import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getServerEnv } from "@/lib/env";
import {
  createDevelopmentSessionToken,
  matchesSecret,
} from "@/lib/auth/session-token";

export const DEV_SESSION_COOKIE = "ficos_dev_session";
export const DEV_SESSION_MAX_AGE_SECONDS = 60 * 60 * 8;

export function isDevelopmentGateEnabled(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    getServerEnv().ENABLE_DEV_ACCESS_GATE
  );
}

export async function hasDevelopmentSession(): Promise<boolean> {
  if (!isDevelopmentGateEnabled()) {
    return false;
  }

  const value = (await cookies()).get(DEV_SESSION_COOKIE)?.value;
  const expected = createDevelopmentSessionToken(
    getServerEnv().DEV_SESSION_SECRET,
  );

  return Boolean(value && matchesSecret(value, expected));
}

export async function requireDevelopmentSession(): Promise<void> {
  if (!(await hasDevelopmentSession())) {
    redirect("/sign-in?returnTo=%2Fdashboard");
  }
}
