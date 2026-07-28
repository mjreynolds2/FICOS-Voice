import {
  AgencyPermission,
  AgencyRole,
  type Prisma,
} from "@/generated/prisma/client";
import { AuthorizationError } from "@/lib/commands/errors";
import type { CommandContext } from "@/lib/commands/lead-service";

type Transaction = Prisma.TransactionClient;

export async function requireAgencyMembership(
  tx: Transaction,
  context: CommandContext,
) {
  const membership = await tx.agencyMembership.findUnique({
    where: {
      userId_agencyId: {
        userId: context.userId,
        agencyId: context.agencyId,
      },
    },
    select: { id: true, role: true },
  });
  if (!membership) throw new AuthorizationError();
  return membership;
}

export async function requireAgencyPermission(
  tx: Transaction,
  context: CommandContext,
  permission: AgencyPermission,
) {
  const membership = await requireAgencyMembership(tx, context);
  if (membership.role === AgencyRole.OWNER) return membership;

  const grant = await tx.agencyPermissionGrant.findFirst({
    where: {
      agencyId: context.agencyId,
      membershipId: membership.id,
      permission,
      revokedAt: null,
    },
    select: { id: true },
  });
  if (!grant) {
    throw new AuthorizationError(
      `The ${permission.toLowerCase().replaceAll("_", " ")} permission is required.`,
    );
  }
  return membership;
}

export async function requireAgencyResource(
  tx: Transaction,
  context: CommandContext,
  resource: { agencyId: string } | null,
  message = "The requested resource was not found for this agency.",
) {
  await requireAgencyMembership(tx, context);
  if (!resource || resource.agencyId !== context.agencyId) {
    throw new AuthorizationError(message);
  }
  return resource;
}
