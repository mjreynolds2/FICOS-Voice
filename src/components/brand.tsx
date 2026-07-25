import Link from "next/link";

export function Brand() {
  return (
    <Link
      href="/dashboard"
      className="focus-ring flex items-center gap-3 rounded-xl"
      aria-label="FICOS Voice dashboard"
    >
      <span className="grid size-10 place-items-center rounded-xl border border-white/15 bg-white/10 text-[0.7rem] font-extrabold tracking-wide text-white">
        FV
      </span>
      <span>
        <span className="block text-[0.64rem] font-bold tracking-[0.18em] text-emerald-200 uppercase">
          FICOS
        </span>
        <span className="block text-base font-semibold tracking-tight text-white">
          Voice
        </span>
      </span>
    </Link>
  );
}
