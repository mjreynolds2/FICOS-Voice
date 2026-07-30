import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import Database from "better-sqlite3";

export async function applyTestMigrations(
  filePath: string,
  options: { through?: string; after?: string } = {},
) {
  const sqlite = new Database(filePath);
  const migrationsRoot = path.join(process.cwd(), "prisma", "migrations");
  const entries = (await readdir(migrationsRoot, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  for (const migration of entries) {
    if (options.after && migration <= options.after) continue;
    if (options.through && migration > options.through) continue;
    sqlite.exec(
      await readFile(
        path.join(migrationsRoot, migration, "migration.sql"),
        "utf8",
      ),
    );
  }
  sqlite.close();
}
