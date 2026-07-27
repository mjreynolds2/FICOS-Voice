import "server-only";
import { notFound, redirect } from "next/navigation";
import type { AgencyRole } from "@/generated/prisma/client";
import { hasDevelopmentSession } from "@/lib/auth/dev-access";
import { getServerEnv } from "@/lib/env";
import { prisma } from "@/lib/prisma";

export const DEFAULT_AGENCY_SLUG = "summit-shield";

export type AgencyContext = {
  agencyId: string;
  agencyName: string;
  agencySlug: string;
  userId: string;
  userName: string;
  userEmail: string;
  role: AgencyRole;
};

export async function requireAgencyContext(
  agencySlug = DEFAULT_AGENCY_SLUG,
): Promise<AgencyContext> {
  if (!(await hasDevelopmentSession())) {
    redirect("/sign-in?returnTo=%2Fdashboard");
  }

  const membership = await prisma.agencyMembership.findFirst({
    where: {
      user: { email: getServerEnv().DEV_USER_EMAIL },
      agency: { slug: agencySlug },
    },
    include: {
      user: true,
      agency: true,
    },
  });

  if (!membership) {
    notFound();
  }

  return {
    agencyId: membership.agencyId,
    agencyName: membership.agency.name,
    agencySlug: membership.agency.slug,
    userId: membership.userId,
    userName: membership.user.name,
    userEmail: membership.user.email,
    role: membership.role,
  };
}
