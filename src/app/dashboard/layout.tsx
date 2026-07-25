import { DashboardShell } from "@/components/dashboard-shell";
import { requireDevelopmentSession } from "@/lib/auth/dev-access";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requireDevelopmentSession();

  return <DashboardShell>{children}</DashboardShell>;
}
