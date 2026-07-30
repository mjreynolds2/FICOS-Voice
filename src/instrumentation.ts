export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NODE_ENV !== "production") return;

  const [{ prisma }, { runProductionBootstrap }] = await Promise.all([
    import("@/lib/prisma"),
    import("@/lib/recovery/production-bootstrap"),
  ]);
  await runProductionBootstrap({ db: prisma });
}
