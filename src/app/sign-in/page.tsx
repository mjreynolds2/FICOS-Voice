import type { Metadata } from "next";
import { ArrowRight, LockKeyhole, ShieldCheck } from "lucide-react";
import { redirect } from "next/navigation";
import {
  hasDevelopmentSession,
  isDevelopmentGateEnabled,
} from "@/lib/auth/dev-access";

export const metadata: Metadata = {
  title: "Development access",
};

export const dynamic = "force-dynamic";

type SignInPageProps = {
  searchParams: Promise<{
    error?: string;
    returnTo?: string;
  }>;
};

export default async function SignInPage({ searchParams }: SignInPageProps) {
  if (await hasDevelopmentSession()) {
    redirect("/dashboard");
  }

  const params = await searchParams;
  const gateEnabled = isDevelopmentGateEnabled();
  const returnTo =
    params.returnTo?.startsWith("/") && !params.returnTo.startsWith("//")
      ? params.returnTo
      : "/dashboard";

  return (
    <main className="grid min-h-screen place-items-center px-5 py-10">
      <section className="card w-full max-w-[31rem] overflow-hidden">
        <div className="bg-[var(--brand)] px-8 py-7 text-white">
          <div className="mb-10 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <BrandMark />
              <div>
                <p className="text-[0.67rem] font-bold tracking-[0.16em] text-emerald-100 uppercase">
                  FICOS
                </p>
                <p className="text-lg font-semibold tracking-tight">Voice</p>
              </div>
            </div>
            <span className="rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[0.67rem] font-bold tracking-[0.1em] uppercase">
              Milestone 1
            </span>
          </div>

          <p className="mb-2 text-2xl font-semibold tracking-[-0.035em]">
            Development workspace
          </p>
          <p className="max-w-sm text-sm leading-6 text-emerald-50/75">
            Review fictional lead intake, consent history, and call records in a
            protected local environment.
          </p>
        </div>

        <div className="px-8 py-8">
          <div className="mb-7 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3.5">
            <div className="flex gap-3">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-amber-700" />
              <p className="text-xs leading-5 text-amber-900">
                <strong className="font-semibold">Development only.</strong>{" "}
                This access gate is intentionally isolated for later
                replacement. It is not production authentication or
                production-grade security.
              </p>
            </div>
          </div>

          {gateEnabled ? (
            <form action="/api/dev-session" method="post" className="space-y-5">
              <input type="hidden" name="returnTo" value={returnTo} />
              <div>
                <label
                  htmlFor="accessCode"
                  className="mb-2 block text-sm font-semibold text-slate-800"
                >
                  Local access code
                </label>
                <div className="relative">
                  <LockKeyhole className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="accessCode"
                    name="accessCode"
                    type="password"
                    required
                    autoComplete="current-password"
                    className="focus-ring w-full rounded-xl border border-slate-200 bg-white py-3 pr-4 pl-10 text-sm text-slate-900 shadow-sm"
                    placeholder="Enter the development code"
                  />
                </div>
                {params.error === "invalid" ? (
                  <p
                    role="alert"
                    className="mt-2 text-xs font-medium text-red-700"
                  >
                    The development access code was not recognized.
                  </p>
                ) : null}
              </div>
              <button
                type="submit"
                className="focus-ring flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--brand)] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[var(--brand-strong)]"
              >
                Enter workspace
                <ArrowRight className="size-4" />
              </button>
            </form>
          ) : (
            <p className="text-sm leading-6 text-slate-600">
              The development access gate is disabled. Set the documented local
              environment values and run the application in development mode.
            </p>
          )}
        </div>
      </section>
    </main>
  );
}

function BrandMark() {
  return (
    <span
      aria-hidden="true"
      className="grid size-10 place-items-center rounded-xl border border-white/15 bg-white/10 text-sm font-bold text-white"
    >
      FV
    </span>
  );
}
