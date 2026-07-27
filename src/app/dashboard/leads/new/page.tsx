import { ArrowLeft, BadgePlus, MapPin } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { createLeadAction } from "@/app/dashboard/leads/actions";
import { requireAgencyContext } from "@/lib/auth/agency-context";
import { getAgencyMembers } from "@/lib/data/dashboard";

export const metadata: Metadata = {
  title: "Create lead",
};

type NewLeadPageProps = {
  searchParams: Promise<{ error?: string }>;
};

export default async function NewLeadPage({ searchParams }: NewLeadPageProps) {
  const context = await requireAgencyContext();
  const [members, params] = await Promise.all([
    getAgencyMembers(context),
    searchParams,
  ]);

  return (
    <main className="mx-auto w-full max-w-4xl px-5 py-7 sm:px-8 sm:py-10">
      <Link
        href="/dashboard"
        className="focus-ring mb-6 inline-flex items-center gap-2 rounded-lg text-xs font-semibold text-slate-500 hover:text-[var(--brand)]"
      >
        <ArrowLeft className="size-3.5" />
        Back to Texas lead operations
      </Link>

      <section className="card overflow-hidden">
        <header className="border-b border-[var(--line)] px-6 py-6 sm:px-8">
          <div className="flex items-center gap-3">
            <span className="grid size-11 place-items-center rounded-2xl bg-emerald-50 text-[var(--brand)]">
              <BadgePlus className="size-5" />
            </span>
            <div>
              <p className="eyebrow">Texas operations</p>
              <h1 className="mt-1 text-2xl font-semibold tracking-[-0.04em] text-slate-900">
                Create lead
              </h1>
            </div>
          </div>
          <p className="mt-4 max-w-2xl text-sm leading-6 text-slate-500">
            Add a Texas prospect. FICOS checks matching names and contact
            information within {context.agencyName} before creating the record.
          </p>
        </header>

        <form action={createLeadAction} className="space-y-7 px-6 py-7 sm:px-8">
          {params.error ? (
            <FormMessage tone="error" text={params.error} />
          ) : null}

          <fieldset>
            <legend className="mb-4 text-sm font-semibold text-slate-800">
              Lead identity
            </legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="First name" name="firstName" required />
              <FormField label="Last name" name="lastName" required />
              <FormField label="Phone" name="phone" type="tel" />
              <FormField label="Email" name="email" type="email" />
            </div>
            <p className="mt-2 text-[0.68rem] text-slate-400">
              At least one phone number or email address is required. Contact
              information never implies consent.
            </p>
          </fieldset>

          <fieldset>
            <legend className="mb-4 flex items-center gap-2 text-sm font-semibold text-slate-800">
              <MapPin className="size-4 text-[var(--brand)]" />
              Texas context
            </legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Texas county" name="texasCounty" />
              <FormField label="Lead source" name="source" />
              <label>
                <span className="form-label">Explicit product type</span>
                <select name="explicitProductType" className="form-control">
                  <option value="UNKNOWN">Unknown</option>
                  <option value="AUTO">Auto</option>
                  <option value="HOME">Home</option>
                  <option value="AUTO_HOME">Auto and Home</option>
                </select>
              </label>
              <label className="sm:col-span-2">
                <span className="form-label">Assign to</span>
                <select name="assignedToId" className="form-control">
                  <option value="">Unassigned</option>
                  {members.map((membership) => (
                    <option key={membership.userId} value={membership.userId}>
                      {membership.user.name} · {membership.role.toLowerCase()}
                    </option>
                  ))}
                </select>
              </label>
              <label className="sm:col-span-2">
                <span className="form-label">Notes</span>
                <textarea
                  name="notes"
                  rows={4}
                  className="form-control resize-y"
                  placeholder="Coverage needs, timing, or context for the agency team"
                />
              </label>
            </div>
          </fieldset>

          <div className="flex flex-col-reverse gap-3 border-t border-slate-100 pt-6 sm:flex-row sm:justify-end">
            <Link href="/dashboard" className="button-secondary">
              Cancel
            </Link>
            <button type="submit" className="button-primary">
              Create Texas lead
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}

function FormField({
  label,
  name,
  type = "text",
  required = false,
}: {
  label: string;
  name: string;
  type?: string;
  required?: boolean;
}) {
  return (
    <label>
      <span className="form-label">{label}</span>
      <input
        name={name}
        type={type}
        required={required}
        className="form-control"
      />
    </label>
  );
}

function FormMessage({ tone, text }: { tone: "error"; text: string }) {
  return (
    <p
      role="alert"
      className={
        tone === "error"
          ? "rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700"
          : ""
      }
    >
      {text}
    </p>
  );
}
