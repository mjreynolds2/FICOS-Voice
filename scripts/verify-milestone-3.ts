import "dotenv/config";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../src/generated/prisma/client";
import { generateAndSaveDecisionPlan } from "../src/lib/commands/decision-plan-service";
import { NotFoundError } from "../src/lib/commands/errors";

const databaseUrl = process.env.DATABASE_URL;
const userEmail = process.env.DEV_USER_EMAIL;
if (!databaseUrl || !userEmail) {
  throw new Error("DATABASE_URL and DEV_USER_EMAIL are required.");
}

const prisma = new PrismaClient({
  adapter: new PrismaBetterSqlite3({ url: databaseUrl }),
});

const expected = [
  { firstName: "Priya", lastName: "Nair", classification: "AUTO" },
  { firstName: "Elena", lastName: "Garza", classification: "HOME" },
  {
    firstName: "Jennifer",
    lastName: "Martinez",
    classification: "AUTO_HOME",
  },
  { firstName: "Marcus", lastName: "Chen", classification: "UNKNOWN" },
] as const;

async function main() {
  const membership = await prisma.agencyMembership.findFirst({
    where: {
      user: { email: userEmail },
      agency: { slug: "summit-shield" },
    },
  });
  if (!membership) throw new Error("Development agency membership not found.");
  const context = {
    agencyId: membership.agencyId,
    userId: membership.userId,
  };

  for (const representative of expected) {
    const lead = await prisma.lead.findFirstOrThrow({
      where: {
        agencyId: context.agencyId,
        firstName: representative.firstName,
        lastName: representative.lastName,
      },
    });
    const result = await generateAndSaveDecisionPlan(prisma, context, lead.id);
    if (
      result.output.classification.classifiedLeadType !==
      representative.classification
    ) {
      throw new Error(
        `${representative.firstName} classified as ${result.output.classification.classifiedLeadType}; expected ${representative.classification}.`,
      );
    }
    console.log(
      `${representative.firstName} ${representative.lastName}: plan v${result.plan.planVersion}, ${representative.classification}, readiness ${result.plan.readinessScore}/100`,
    );
  }

  const otherAgencyLead = await prisma.lead.findFirstOrThrow({
    where: { agencyId: { not: context.agencyId } },
  });
  try {
    await generateAndSaveDecisionPlan(prisma, context, otherAgencyLead.id);
    throw new Error("Cross-agency decision plan generation was not denied.");
  } catch (error) {
    if (!(error instanceof NotFoundError)) throw error;
    console.log("Cross-agency generation: denied");
  }
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error: unknown) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
