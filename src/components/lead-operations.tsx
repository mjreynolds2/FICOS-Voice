import {
  AnswerState,
  ConsentStatus,
  ContactMethod,
  LeadStatus,
} from "@/generated/prisma/client";
import {
  archiveLeadAction,
  assignLeadAction,
  changeLeadStatusAction,
  recordConsentAction,
  restoreLeadAction,
  scheduleCallbackAction,
  updateAutoIntakeAction,
  updateHomeIntakeAction,
  upsertContactAction,
  upsertDriverAction,
  upsertVehicleAction,
} from "@/app/dashboard/leads/actions";
import type { getAgencyMembers, getLeadDetail } from "@/lib/data/dashboard";
import { titleCaseEnum } from "@/lib/presentation";

type LeadDetail = NonNullable<Awaited<ReturnType<typeof getLeadDetail>>>;
type AgencyMembers = Awaited<ReturnType<typeof getAgencyMembers>>;

export function LeadOperations({
  lead,
  members,
}: {
  lead: LeadDetail;
  members: AgencyMembers;
}) {
  if (lead.archivedAt) {
    return (
      <section className="card border-slate-300 bg-slate-50 p-5">
        <p className="eyebrow mb-1.5">Archived record</p>
        <h2 className="text-lg font-semibold text-slate-800">
          Restore this lead to resume operations
        </h2>
        <p className="mt-2 text-xs leading-5 text-slate-500">
          Archived leads remain in the timeline and audit history but are
          excluded from active metrics.
        </p>
        <form action={restoreLeadAction} className="mt-4">
          <input type="hidden" name="leadId" value={lead.id} />
          <button type="submit" className="button-primary">
            Restore lead
          </button>
        </form>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      <OperationsCard
        title="Workflow controls"
        subtitle="Assignment, status, and callback"
      >
        <div className="grid gap-4 lg:grid-cols-3">
          <form action={assignLeadAction} className="operation-form">
            <input type="hidden" name="leadId" value={lead.id} />
            <label>
              <span className="form-label">Assigned producer</span>
              <select
                name="assignedToId"
                defaultValue={lead.assignedToId ?? ""}
                className="form-control"
              >
                <option value="">Unassigned</option>
                {members.map((membership) => (
                  <option key={membership.userId} value={membership.userId}>
                    {membership.user.name}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className="button-secondary w-full">
              Update assignment
            </button>
          </form>

          <form action={changeLeadStatusAction} className="operation-form">
            <input type="hidden" name="leadId" value={lead.id} />
            <label>
              <span className="form-label">Lead status</span>
              <select
                name="status"
                defaultValue={lead.status}
                className="form-control"
              >
                {Object.values(LeadStatus).map((status) => (
                  <option key={status} value={status}>
                    {titleCaseEnum(status)}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className="button-secondary w-full">
              Change status
            </button>
          </form>

          <form action={scheduleCallbackAction} className="operation-form">
            <input type="hidden" name="leadId" value={lead.id} />
            <label>
              <span className="form-label">Callback date & time</span>
              <input
                type="datetime-local"
                name="dueAt"
                required
                className="form-control"
              />
            </label>
            <input
              name="title"
              required
              defaultValue="Call lead back"
              className="form-control"
              aria-label="Callback task title"
            />
            <button type="submit" className="button-secondary w-full">
              Schedule callback
            </button>
          </form>
        </div>
      </OperationsCard>

      <OperationsCard
        title="Append consent history"
        subtitle="Prior records are never overwritten"
      >
        <form
          action={recordConsentAction}
          className="grid gap-3 md:grid-cols-5"
        >
          <input type="hidden" name="leadId" value={lead.id} />
          <label>
            <span className="form-label">Status</span>
            <select name="status" className="form-control">
              {Object.values(ConsentStatus).map((status) => (
                <option key={status} value={status}>
                  {titleCaseEnum(status)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="form-label">Method</span>
            <select name="method" className="form-control">
              {Object.values(ContactMethod).map((method) => (
                <option key={method} value={method}>
                  {titleCaseEnum(method)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="form-label">Contact point</span>
            <select name="contactId" className="form-control">
              <option value="">General record</option>
              {lead.contacts.map((contact) => (
                <option key={contact.id} value={contact.id}>
                  {contact.value}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="form-label">Source</span>
            <input
              name="source"
              required
              placeholder="Agent conversation"
              className="form-control"
            />
          </label>
          <label>
            <span className="form-label">Notes</span>
            <input name="notes" className="form-control" />
          </label>
          <div className="md:col-span-5 md:text-right">
            <button type="submit" className="button-primary">
              Append consent record
            </button>
          </div>
        </form>
      </OperationsCard>

      <OperationsCard
        title="Contact information"
        subtitle="Contact details do not imply consent"
      >
        <div className="space-y-3">
          {lead.contacts.map((contact) => (
            <details
              key={contact.id}
              className="rounded-xl border border-slate-200 bg-white p-4"
            >
              <summary className="cursor-pointer text-xs font-semibold text-slate-700">
                Edit {titleCaseEnum(contact.method)} · {contact.value}
              </summary>
              <ContactForm leadId={lead.id} contact={contact} />
            </details>
          ))}
          <details className="rounded-xl border border-dashed border-slate-300 bg-slate-50/50 p-4">
            <summary className="cursor-pointer text-xs font-semibold text-[var(--brand)]">
              Add contact point
            </summary>
            <ContactForm leadId={lead.id} />
          </details>
        </div>
      </OperationsCard>

      <OperationsCard
        title="Auto intake"
        subtitle="Known, unknown, skipped, and not asked remain distinct"
      >
        <div className="space-y-3">
          <details className="rounded-xl border border-slate-200 bg-white p-4">
            <summary className="cursor-pointer text-xs font-semibold text-slate-700">
              Auto coverage, timing, and Texas garaging
            </summary>
            <AutoIntakeForm lead={lead} />
          </details>
          {lead.autoIntake?.drivers.map((driver) => (
            <details
              key={driver.id}
              className="rounded-xl border border-slate-200 bg-white p-4"
            >
              <summary className="cursor-pointer text-xs font-semibold text-slate-700">
                Driver · {driver.firstName} {driver.lastName}
              </summary>
              <DriverForm leadId={lead.id} driver={driver} />
            </details>
          ))}
          <details className="rounded-xl border border-dashed border-slate-300 bg-slate-50/50 p-4">
            <summary className="cursor-pointer text-xs font-semibold text-[var(--brand)]">
              Add driver
            </summary>
            <DriverForm leadId={lead.id} />
          </details>

          {lead.autoIntake?.vehicles.map((vehicle) => (
            <details
              key={vehicle.id}
              className="rounded-xl border border-slate-200 bg-white p-4"
            >
              <summary className="cursor-pointer text-xs font-semibold text-slate-700">
                Vehicle · {vehicle.year ?? "Year unknown"} {vehicle.make ?? ""}{" "}
                {vehicle.model ?? ""}
              </summary>
              <VehicleForm leadId={lead.id} vehicle={vehicle} />
            </details>
          ))}
          <details className="rounded-xl border border-dashed border-slate-300 bg-slate-50/50 p-4">
            <summary className="cursor-pointer text-xs font-semibold text-[var(--brand)]">
              Add vehicle
            </summary>
            <VehicleForm leadId={lead.id} />
          </details>
        </div>
      </OperationsCard>

      <OperationsCard
        title="Texas home intake"
        subtitle="Texas property details only"
      >
        <HomeForm lead={lead} />
      </OperationsCard>

      <section className="rounded-2xl border border-red-100 bg-red-50/50 p-5">
        <p className="eyebrow mb-1.5 text-red-600">Record lifecycle</p>
        <h2 className="text-sm font-semibold text-red-900">Archive lead</h2>
        <p className="mt-1 text-xs leading-5 text-red-700/75">
          Archiving preserves the timeline and audit history and cancels open
          tasks. The lead can be restored later.
        </p>
        <form action={archiveLeadAction} className="mt-4">
          <input type="hidden" name="leadId" value={lead.id} />
          <button type="submit" className="button-danger">
            Archive lead
          </button>
        </form>
      </section>
    </div>
  );
}

function OperationsCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <section className="card p-5 sm:p-6">
      <div className="mb-5">
        <p className="eyebrow mb-1.5">Business operation</p>
        <h2 className="text-lg font-semibold tracking-tight text-slate-900">
          {title}
        </h2>
        <p className="mt-1 text-xs text-slate-400">{subtitle}</p>
      </div>
      {children}
    </section>
  );
}

type ContactRecord = LeadDetail["contacts"][number];

function ContactForm({
  leadId,
  contact,
}: {
  leadId: string;
  contact?: ContactRecord;
}) {
  return (
    <form
      action={upsertContactAction}
      className="mt-4 grid gap-3 md:grid-cols-5"
    >
      <input type="hidden" name="leadId" value={leadId} />
      {contact ? (
        <input type="hidden" name="contactId" value={contact.id} />
      ) : null}
      <select
        name="method"
        defaultValue={contact?.method ?? ContactMethod.PHONE}
        className="form-control"
        aria-label="Contact method"
      >
        {Object.values(ContactMethod).map((method) => (
          <option key={method} value={method}>
            {titleCaseEnum(method)}
          </option>
        ))}
      </select>
      <input
        name="value"
        required
        defaultValue={contact?.value}
        placeholder="Phone or email"
        className="form-control md:col-span-2"
        aria-label="Contact value"
      />
      <input
        name="label"
        defaultValue={contact?.label ?? ""}
        placeholder="Label"
        className="form-control"
        aria-label="Contact label"
      />
      <label className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 text-xs text-slate-600">
        <input
          type="checkbox"
          name="isPrimary"
          defaultChecked={contact?.isPrimary}
        />
        Primary
      </label>
      <div className="md:col-span-5 md:text-right">
        <button type="submit" className="button-secondary">
          {contact ? "Update contact" : "Add contact"}
        </button>
      </div>
    </form>
  );
}

type DriverRecord = NonNullable<LeadDetail["autoIntake"]>["drivers"][number];

function DriverForm({
  leadId,
  driver,
}: {
  leadId: string;
  driver?: DriverRecord;
}) {
  return (
    <form
      action={upsertDriverAction}
      className="mt-4 grid gap-3 md:grid-cols-4"
    >
      <input type="hidden" name="leadId" value={leadId} />
      {driver ? (
        <input type="hidden" name="driverId" value={driver.id} />
      ) : null}
      <LabeledInput
        label="First name"
        name="firstName"
        defaultValue={driver?.firstName}
        required
      />
      <LabeledInput
        label="Last name"
        name="lastName"
        defaultValue={driver?.lastName}
        required
      />
      <LabeledInput
        label="Date of birth"
        name="dateOfBirth"
        type="date"
        defaultValue={driver?.dateOfBirth?.toISOString().slice(0, 10)}
      />
      <AnswerSelect
        label="Birth date state"
        name="dateOfBirthState"
        defaultValue={driver?.dateOfBirthState}
      />
      <AnswerSelect
        label="Texas license state"
        name="licenseStateState"
        defaultValue={driver?.licenseStateState}
      />
      <LabeledInput
        label="License number"
        name="licenseNumber"
        defaultValue={driver?.licenseNumber ?? ""}
      />
      <AnswerSelect
        label="License number state"
        name="licenseNumberState"
        defaultValue={driver?.licenseNumberState}
      />
      <label className="flex items-end gap-2 pb-3 text-xs text-slate-600">
        <input
          type="checkbox"
          name="isPrimary"
          defaultChecked={driver?.isPrimary}
        />
        Primary driver
      </label>
      <div className="md:col-span-4 md:text-right">
        <button type="submit" className="button-secondary">
          {driver ? "Update driver" : "Add driver"}
        </button>
      </div>
    </form>
  );
}

type VehicleRecord = NonNullable<LeadDetail["autoIntake"]>["vehicles"][number];

function VehicleForm({
  leadId,
  vehicle,
}: {
  leadId: string;
  vehicle?: VehicleRecord;
}) {
  return (
    <form
      action={upsertVehicleAction}
      className="mt-4 grid gap-3 md:grid-cols-4"
    >
      <input type="hidden" name="leadId" value={leadId} />
      {vehicle ? (
        <input type="hidden" name="vehicleId" value={vehicle.id} />
      ) : null}
      <LabeledInput
        label="Year"
        name="year"
        type="number"
        defaultValue={vehicle?.year?.toString()}
      />
      <AnswerSelect
        label="Year state"
        name="yearState"
        defaultValue={vehicle?.yearState}
      />
      <LabeledInput
        label="Make"
        name="make"
        defaultValue={vehicle?.make ?? ""}
      />
      <AnswerSelect
        label="Make state"
        name="makeState"
        defaultValue={vehicle?.makeState}
      />
      <LabeledInput
        label="Model"
        name="model"
        defaultValue={vehicle?.model ?? ""}
      />
      <AnswerSelect
        label="Model state"
        name="modelState"
        defaultValue={vehicle?.modelState}
      />
      <LabeledInput label="VIN" name="vin" defaultValue={vehicle?.vin ?? ""} />
      <AnswerSelect
        label="VIN state"
        name="vinState"
        defaultValue={vehicle?.vinState}
      />
      <LabeledInput
        label="Ownership"
        name="ownership"
        defaultValue={vehicle?.ownership ?? ""}
      />
      <LabeledInput
        label="Primary use"
        name="primaryUse"
        defaultValue={vehicle?.primaryUse ?? ""}
      />
      <LabeledInput
        label="Annual mileage"
        name="annualMileage"
        type="number"
        defaultValue={vehicle?.annualMileage?.toString()}
      />
      <div className="flex items-end justify-end">
        <button type="submit" className="button-secondary">
          {vehicle ? "Update vehicle" : "Add vehicle"}
        </button>
      </div>
    </form>
  );
}

function HomeForm({ lead }: { lead: LeadDetail }) {
  const home = lead.homeIntake;
  return (
    <form action={updateHomeIntakeAction} className="grid gap-3 md:grid-cols-4">
      <input type="hidden" name="leadId" value={lead.id} />
      <LabeledInput
        label="Street address"
        name="propertyAddressLine1"
        defaultValue={home?.propertyAddressLine1 ?? ""}
      />
      <AnswerSelect
        label="Address state"
        name="propertyAddressState"
        defaultValue={home?.propertyAddressState}
      />
      <LabeledInput
        label="Texas city"
        name="propertyCity"
        defaultValue={home?.propertyCity ?? ""}
      />
      <AnswerSelect
        label="City state"
        name="propertyCityState"
        defaultValue={home?.propertyCityState}
      />
      <LabeledInput
        label="ZIP code"
        name="propertyPostalCode"
        defaultValue={home?.propertyPostalCode ?? ""}
      />
      <AnswerSelect
        label="ZIP answer state"
        name="propertyPostalCodeState"
        defaultValue={home?.propertyPostalCodeState}
      />
      <LabeledInput
        label="Texas county"
        name="texasCounty"
        defaultValue={home?.texasCounty ?? lead.texasCounty ?? ""}
      />
      <AnswerSelect
        label="County state"
        name="texasCountyState"
        defaultValue={home?.texasCountyState}
      />
      <LabeledInput
        label="Dwelling use"
        name="dwellingUse"
        defaultValue={home?.dwellingUse ?? ""}
      />
      <AnswerSelect
        label="Dwelling-use state"
        name="dwellingUseState"
        defaultValue={home?.dwellingUseState}
      />
      <LabeledInput
        label="Ownership"
        name="ownership"
        defaultValue={home?.ownership ?? ""}
      />
      <AnswerSelect
        label="Ownership state"
        name="ownershipState"
        defaultValue={home?.ownershipState}
      />
      <LabeledInput
        label="Construction type"
        name="constructionType"
        defaultValue={home?.constructionType ?? ""}
      />
      <AnswerSelect
        label="Construction state"
        name="constructionTypeState"
        defaultValue={home?.constructionTypeState}
      />
      <LabeledInput
        label="Year built"
        name="yearBuilt"
        type="number"
        defaultValue={home?.yearBuilt?.toString()}
      />
      <AnswerSelect
        label="Year-built state"
        name="yearBuiltState"
        defaultValue={home?.yearBuiltState}
      />
      <LabeledInput
        label="Square feet"
        name="squareFeet"
        type="number"
        defaultValue={home?.squareFeet?.toString()}
      />
      <AnswerSelect
        label="Square-feet state"
        name="squareFeetState"
        defaultValue={home?.squareFeetState}
      />
      <LabeledInput
        label="Roof year"
        name="roofYear"
        type="number"
        defaultValue={home?.roofYear?.toString()}
      />
      <AnswerSelect
        label="Roof-year state"
        name="roofYearState"
        defaultValue={home?.roofYearState}
      />
      <label>
        <span className="form-label">Currently insured</span>
        <select
          name="currentlyInsured"
          defaultValue={
            home?.currentlyInsured === null ||
            home?.currentlyInsured === undefined
              ? ""
              : String(home.currentlyInsured)
          }
          className="form-control"
        >
          <option value="">No value</option>
          <option value="true">Yes</option>
          <option value="false">No</option>
        </select>
      </label>
      <AnswerSelect
        label="Insurance answer state"
        name="currentlyInsuredState"
        defaultValue={home?.currentlyInsuredState}
      />
      <LabeledInput
        label="Current carrier"
        name="currentCarrier"
        defaultValue={home?.currentCarrier ?? ""}
      />
      <AnswerSelect
        label="Carrier answer state"
        name="currentCarrierState"
        defaultValue={home?.currentCarrierState}
      />
      <LabeledInput
        label="Requested effective date"
        name="desiredEffectiveDate"
        type="date"
        defaultValue={
          home?.desiredEffectiveDate
            ? home.desiredEffectiveDate.toISOString().slice(0, 10)
            : ""
        }
      />
      <AnswerSelect
        label="Effective-date state"
        name="desiredEffectiveState"
        defaultValue={home?.desiredEffectiveState}
      />
      <label className="md:col-span-4">
        <span className="form-label">Coverage notes</span>
        <textarea
          name="coverageNotes"
          rows={3}
          defaultValue={home?.coverageNotes ?? ""}
          className="form-control resize-y"
        />
      </label>
      <div className="md:col-span-4 md:text-right">
        <button type="submit" className="button-primary">
          Save Texas home intake
        </button>
      </div>
    </form>
  );
}

function AutoIntakeForm({ lead }: { lead: LeadDetail }) {
  const auto = lead.autoIntake;
  const dateValue = (date?: Date | null) =>
    date ? date.toISOString().slice(0, 10) : "";
  return (
    <form
      action={updateAutoIntakeAction}
      className="mt-4 grid gap-3 md:grid-cols-4"
    >
      <input type="hidden" name="leadId" value={lead.id} />
      <label>
        <span className="form-label">Currently insured</span>
        <select
          name="currentlyInsured"
          defaultValue={
            auto?.currentlyInsured === null ||
            auto?.currentlyInsured === undefined
              ? ""
              : String(auto.currentlyInsured)
          }
          className="form-control"
        >
          <option value="">No value</option>
          <option value="true">Yes</option>
          <option value="false">No</option>
        </select>
      </label>
      <AnswerSelect
        label="Insurance answer state"
        name="currentlyInsuredState"
        defaultValue={auto?.currentlyInsuredState}
      />
      <LabeledInput
        label="Current carrier"
        name="currentCarrier"
        defaultValue={auto?.currentCarrier ?? ""}
      />
      <AnswerSelect
        label="Carrier answer state"
        name="currentCarrierState"
        defaultValue={auto?.currentCarrierState}
      />
      <LabeledInput
        label="Policy expiration"
        name="policyExpirationDate"
        type="date"
        defaultValue={dateValue(auto?.policyExpirationDate)}
      />
      <AnswerSelect
        label="Expiration answer state"
        name="policyExpirationState"
        defaultValue={auto?.policyExpirationState}
      />
      <LabeledInput
        label="Requested effective date"
        name="desiredEffectiveDate"
        type="date"
        defaultValue={dateValue(auto?.desiredEffectiveDate)}
      />
      <AnswerSelect
        label="Effective-date state"
        name="desiredEffectiveState"
        defaultValue={auto?.desiredEffectiveState}
      />
      <LabeledInput
        label="Garaging street"
        name="garagingAddressLine1"
        defaultValue={auto?.garagingAddressLine1 ?? ""}
      />
      <AnswerSelect
        label="Street answer state"
        name="garagingAddressState"
        defaultValue={auto?.garagingAddressState}
      />
      <LabeledInput
        label="Texas garaging city"
        name="garagingCity"
        defaultValue={auto?.garagingCity ?? ""}
      />
      <AnswerSelect
        label="City answer state"
        name="garagingCityState"
        defaultValue={auto?.garagingCityState}
      />
      <LabeledInput
        label="Garaging ZIP"
        name="garagingPostalCode"
        defaultValue={auto?.garagingPostalCode ?? ""}
      />
      <AnswerSelect
        label="ZIP answer state"
        name="garagingPostalCodeState"
        defaultValue={auto?.garagingPostalCodeState}
      />
      <label className="md:col-span-4">
        <span className="form-label">Auto coverage notes</span>
        <textarea
          name="coverageNotes"
          rows={3}
          defaultValue={auto?.coverageNotes ?? ""}
          className="form-control resize-y"
        />
      </label>
      <div className="md:col-span-4 md:text-right">
        <button type="submit" className="button-primary">
          Save Texas auto intake
        </button>
      </div>
    </form>
  );
}

function AnswerSelect({
  label,
  name,
  defaultValue = AnswerState.NOT_ASKED,
}: {
  label: string;
  name: string;
  defaultValue?: AnswerState;
}) {
  return (
    <label>
      <span className="form-label">{label}</span>
      <select name={name} defaultValue={defaultValue} className="form-control">
        {Object.values(AnswerState).map((state) => (
          <option key={state} value={state}>
            {titleCaseEnum(state)}
          </option>
        ))}
      </select>
    </label>
  );
}

function LabeledInput({
  label,
  name,
  defaultValue,
  type = "text",
  required = false,
}: {
  label: string;
  name: string;
  defaultValue?: string;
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
        defaultValue={defaultValue}
        className="form-control"
      />
    </label>
  );
}
