import { ArrowLeft, PencilLine } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { updateLeadAction } from "@/app/dashboard/leads/actions";
import { requireAgencyContext } from "@/lib/auth/agency-context";
import { getLeadDetail } from "@/lib/data/dashboard";

export const metadata: Metadata = {
  title: "Edit lead",
};

type EditLeadPageProps = {
  params: Promise<{ leadId: string }>;
  searchParams: Promise<{ error?: string }>;
};

export default async function EditLeadPage({
  params,
  searchParams,
}: EditLeadPageProps) {
  const context = await requireAgencyContext();
  const [{ leadId }, query] = await Promise.all([params, searchParams]);
  const lead = await getLeadDetail(context, leadId);

  if (!lead) {
    notFound();
  }

  return (
    <main className="mx-auto w-full max-w-4xl px-5 py-7 sm:px-8 sm:py-10">
      <Link
        href={`/dashboard/leads/${lead.id}`}
        className="focus-ring mb-6 inline-flex items-center gap-2 rounded-lg text-xs font-semibold text-slate-500 hover:text-[var(--brand)]"
      >
        <ArrowLeft className="size-3.5" />
        Back to {lead.firstName} {lead.lastName}
      </Link>

      <section className="card overflow-hidden">
        <header className="border-b border-[var(--line)] px-6 py-6 sm:px-8">
          <div className="flex items-center gap-3">
            <span className="grid size-11 place-items-center rounded-2xl bg-emerald-50 text-[var(--brand)]">
              <PencilLine className="size-5" />
            </span>
            <div>
              <p className="eyebrow">Version {lead.version}</p>
              <h1 className="mt-1 text-2xl font-semibold tracking-[-0.04em] text-slate-900">
                Edit lead profile
              </h1>
            </div>
          </div>
        </header>

        <form action={updateLeadAction} className="space-y-6 px-6 py-7 sm:px-8">
          <input type="hidden" name="leadId" value={lead.id} />
          <input type="hidden" name="expectedVersion" value={lead.version} />
          {query.error ? (
            <p
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700"
            >
              {query.error}
            </p>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="First name"
              name="firstName"
              defaultValue={lead.firstName}
              required
            />
            <Field
              label="Last name"
              name="lastName"
              defaultValue={lead.lastName}
              required
            />
            <Field
              label="Texas county"
              name="texasCounty"
              defaultValue={lead.texasCounty ?? ""}
            />
            <Field
              label="Lead source"
              name="source"
              defaultValue={lead.source ?? ""}
            />
            <label>
              <span className="form-label">Explicit product type</span>
              <select
                name="explicitProductType"
                defaultValue={lead.explicitProductType}
                className="form-control"
              >
                <option value="UNKNOWN">Unknown</option>
                <option value="AUTO">Auto</option>
                <option value="HOME">Home</option>
                <option value="AUTO_HOME">Auto and Home</option>
              </select>
            </label>
            <label className="sm:col-span-2">
              <span className="form-label">Notes</span>
              <textarea
                name="notes"
                rows={5}
                defaultValue={lead.notes ?? ""}
                className="form-control resize-y"
              />
            </label>
          </div>

          <div className="rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-[0.68rem] leading-5 text-blue-900">
            Optimistic version checking prevents a stale browser tab from
            overwriting newer changes.
          </div>

          <div className="flex flex-col-reverse gap-3 border-t border-slate-100 pt-6 sm:flex-row sm:justify-end">
            <Link
              href={`/dashboard/leads/${lead.id}`}
              className="button-secondary"
            >
              Cancel
            </Link>
            <button type="submit" className="button-primary">
              Save profile
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}

function Field({
  label,
  name,
  defaultValue,
  required = false,
}: {
  label: string;
  name: string;
  defaultValue: string;
  required?: boolean;
}) {
  return (
    <label>
      <span className="form-label">{label}</span>
      <input
        name={name}
        required={required}
        defaultValue={defaultValue}
        className="form-control"
      />
    </label>
  );
}
