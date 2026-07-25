import { NextResponse } from "next/server";
import {
  DEV_SESSION_COOKIE,
  DEV_SESSION_MAX_AGE_SECONDS,
  isDevelopmentGateEnabled,
} from "@/lib/auth/dev-access";
import {
  createDevelopmentSessionToken,
  matchesSecret,
} from "@/lib/auth/session-token";
import { getServerEnv } from "@/lib/env";

export async function POST(request: Request) {
  const formData = await request.formData();
  const accessCode = formData.get("accessCode");
  const requestedReturnTo = formData.get("returnTo");
  const returnTo =
    typeof requestedReturnTo === "string" &&
    requestedReturnTo.startsWith("/") &&
    !requestedReturnTo.startsWith("//")
      ? requestedReturnTo
      : "/dashboard";

  if (
    !isDevelopmentGateEnabled() ||
    typeof accessCode !== "string" ||
    !matchesSecret(accessCode, getServerEnv().DEV_ACCESS_CODE)
  ) {
    return NextResponse.redirect(
      new URL(
        `/sign-in?error=invalid&returnTo=${encodeURIComponent(returnTo)}`,
        request.url,
      ),
      303,
    );
  }

  const response = NextResponse.redirect(new URL(returnTo, request.url), 303);
  response.cookies.set({
    name: DEV_SESSION_COOKIE,
    value: createDevelopmentSessionToken(getServerEnv().DEV_SESSION_SECRET),
    httpOnly: true,
    sameSite: "lax",
    secure: false,
    path: "/",
    maxAge: DEV_SESSION_MAX_AGE_SECONDS,
  });

  return response;
}
