import {
  Activity,
  Bot,
  FileSliders,
  LayoutDashboard,
  LogOut,
  Settings,
  UsersRound,
} from "lucide-react";
import Link from "next/link";
import { Brand } from "@/components/brand";

const navigation = [
  {
    label: "Overview",
    href: "/dashboard",
    icon: LayoutDashboard,
    active: true,
  },
  { label: "Leads", href: "/dashboard#leads", icon: UsersRound, active: false },
  {
    label: "Activity",
    href: "/dashboard#activity",
    icon: Activity,
    active: false,
  },
  {
    label: "Policy operations",
    href: "/dashboard/operations",
    icon: FileSliders,
    active: false,
  },
  {
    label: "Ava plans",
    href: "/dashboard#integrations",
    icon: Bot,
    active: false,
  },
];

export function DashboardShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <aside className="hidden min-h-screen flex-col bg-[var(--brand-strong)] px-4 py-5 lg:sticky lg:top-0 lg:flex lg:h-screen">
        <div className="px-2">
          <Brand />
        </div>

        <nav aria-label="Primary navigation" className="mt-10 space-y-1">
          {navigation.map(({ label, href, icon: Icon, active }) => (
            <Link
              key={label}
              href={href}
              data-active={active}
              className="sidebar-link focus-ring relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-emerald-100/65 transition hover:bg-white/5 hover:text-white"
            >
              <Icon className="size-[1.05rem]" strokeWidth={1.8} />
              {label}
            </Link>
          ))}
        </nav>

        <div className="mt-auto space-y-3">
          <div className="rounded-2xl border border-white/10 bg-white/[0.055] p-4">
            <div className="mb-2 flex items-center gap-2 text-emerald-100">
              <Bot className="size-4" />
              <span className="text-xs font-semibold">Ava by FICOS</span>
            </div>
            <p className="text-[0.69rem] leading-5 text-emerald-100/55">
              Texas operations are active. Voice automation remains deferred.
            </p>
          </div>
          <Link
            href="/dashboard#settings"
            className="focus-ring flex items-center gap-3 rounded-xl px-3 py-2 text-xs font-medium text-emerald-100/60 hover:text-white"
          >
            <Settings className="size-4" />
            Settings
          </Link>
          <form action="/api/dev-session/sign-out" method="post">
            <button
              type="submit"
              className="focus-ring flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-xs font-medium text-emerald-100/60 hover:text-white"
            >
              <LogOut className="size-4" />
              End dev session
            </button>
          </form>
        </div>
      </aside>

      <div className="min-w-0">
        <header className="flex items-center justify-between border-b border-[var(--line)] bg-[var(--brand-strong)] px-5 py-3 lg:hidden">
          <Brand />
          <div className="flex gap-2">
            <Link
              href="/dashboard/operations"
              className="focus-ring rounded-lg border border-white/15 px-3 py-1.5 text-xs font-semibold text-white"
            >
              Operations
            </Link>
            <Link
              href="/dashboard#leads"
              className="focus-ring rounded-lg border border-white/15 px-3 py-1.5 text-xs font-semibold text-white"
            >
              Leads
            </Link>
          </div>
        </header>
        {children}
      </div>
    </div>
  );
}
