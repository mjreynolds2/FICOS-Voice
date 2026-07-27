import { titleCaseEnum } from "@/lib/presentation";

const statusClasses: Record<string, string> = {
  NEW: "bg-blue-50 text-blue-700 ring-blue-600/10",
  CONTACTED: "bg-violet-50 text-violet-700 ring-violet-600/10",
  QUALIFYING: "bg-amber-50 text-amber-800 ring-amber-700/10",
  APPOINTMENT_SET: "bg-emerald-50 text-emerald-700 ring-emerald-600/10",
  QUOTE_READY: "bg-teal-50 text-teal-700 ring-teal-600/10",
  QUOTED: "bg-cyan-50 text-cyan-700 ring-cyan-600/10",
  WON: "bg-green-50 text-green-700 ring-green-600/10",
  LOST: "bg-slate-100 text-slate-600 ring-slate-500/10",
  DO_NOT_CONTACT: "bg-red-50 text-red-700 ring-red-600/10",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-1 text-[0.67rem] font-bold ring-1 ring-inset ${
        statusClasses[status] ?? "bg-slate-100 text-slate-700 ring-slate-500/10"
      }`}
    >
      {titleCaseEnum(status)}
    </span>
  );
}

const consentClasses: Record<string, string> = {
  GRANTED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  DENIED: "bg-red-50 text-red-700 border-red-200",
  UNKNOWN: "bg-slate-50 text-slate-600 border-slate-200",
  REVOKED: "bg-orange-50 text-orange-700 border-orange-200",
};

export function ConsentBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex rounded-full border px-2.5 py-1 text-[0.67rem] font-bold ${
        consentClasses[status] ?? consentClasses.UNKNOWN
      }`}
    >
      {titleCaseEnum(status)}
    </span>
  );
}
