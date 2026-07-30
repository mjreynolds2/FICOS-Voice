import { createHash } from "node:crypto";
import { lstat, readFile, readdir, rm } from "node:fs/promises";
import path from "node:path";

export const ARTIFACT_FAILURE = "FICOS_M6_ARTIFACT_INVALID";
export const BUILD_FAILURE = "FICOS_M6_BUILD_FAILED";
export const SOURCE_CHANGED_FAILURE = "FICOS_M6_SOURCE_CHANGED_DURING_BUILD";
export const PROHIBITED_SYMBOL_FAILURE = "FICOS_M6_PROHIBITED_ARTIFACT_SYMBOL";

export class ArtifactVerificationError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(code);
    this.name = "ArtifactVerificationError";
    this.code = code;
  }
}

function fail(code = ARTIFACT_FAILURE): never {
  throw new ArtifactVerificationError(code);
}

function hasErrnoCode(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === code
  );
}

export type BuildFilesystem = Pick<
  typeof import("node:fs/promises"),
  "lstat" | "rm"
>;

async function safeLstat(filePath: string) {
  try {
    return await lstat(filePath);
  } catch {
    fail();
  }
}

async function assertRegularFile(filePath: string): Promise<void> {
  const entry = await safeLstat(filePath);
  if (!entry.isFile() || entry.isSymbolicLink()) fail();
  try {
    await readFile(filePath);
  } catch {
    fail();
  }
}

async function collectFiles(
  root: string,
  include: (filePath: string) => boolean,
  output: string[],
): Promise<void> {
  const directory = await safeLstat(root);
  if (!directory.isDirectory() || directory.isSymbolicLink()) fail();
  let entries;
  try {
    entries = (await readdir(root, { withFileTypes: true })).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
  } catch {
    fail();
  }
  for (const entry of entries) {
    const filePath = path.join(root, entry.name);
    const actual = await safeLstat(filePath);
    if (actual.isSymbolicLink()) fail();
    if (actual.isDirectory()) {
      await collectFiles(filePath, include, output);
    } else if (actual.isFile() && include(filePath)) {
      try {
        await readFile(filePath);
      } catch {
        fail();
      }
      output.push(filePath);
    } else if (!actual.isFile()) {
      fail();
    }
  }
}

function isSourceFile(filePath: string): boolean {
  if (filePath.includes(`${path.sep}generated${path.sep}`)) return false;
  if (/\.(?:integration\.)?test\.(?:ts|tsx|js|mjs|cjs)$/.test(filePath)) {
    return false;
  }
  return /\.(?:ts|tsx|js|mjs|cjs|json|sql)$/.test(filePath);
}

async function addOptionalFile(
  projectRoot: string,
  relativePath: string,
  files: string[],
): Promise<void> {
  const filePath = path.join(projectRoot, relativePath);
  try {
    const entry = await lstat(filePath);
    if (entry.isSymbolicLink() || !entry.isFile()) fail();
    await readFile(filePath);
    files.push(filePath);
  } catch (error) {
    if (error instanceof ArtifactVerificationError) throw error;
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return;
    }
    fail();
  }
}

export async function fingerprintProductionInputs(
  projectRoot: string,
): Promise<string> {
  const files: string[] = [];
  await collectFiles(path.join(projectRoot, "src"), isSourceFile, files);
  for (const sourceRoot of ["app", "public"]) {
    const root = path.join(projectRoot, sourceRoot);
    try {
      await lstat(root);
    } catch (error) {
      if (hasErrnoCode(error, "ENOENT")) continue;
      fail();
    }
    await collectFiles(
      root,
      (filePath) => !filePath.includes(`${path.sep}.next${path.sep}`),
      files,
    );
  }
  await collectFiles(
    path.join(projectRoot, "prisma", "migrations"),
    (filePath) => filePath.endsWith(".sql"),
    files,
  );
  await collectFiles(
    path.join(projectRoot, "scripts"),
    (filePath) =>
      /\.(?:ts|mjs|js)$/.test(filePath) &&
      !filePath.endsWith("verify-milestone-6.ts") &&
      !filePath.endsWith("verify-milestone-6-artifact.ts"),
    files,
  );
  for (const relativePath of [
    "package.json",
    "package-lock.json",
    "tsconfig.json",
    "prisma/schema.prisma",
    "prisma.config.ts",
    ".env.example",
  ]) {
    const filePath = path.join(projectRoot, relativePath);
    await assertRegularFile(filePath);
    files.push(filePath);
  }
  for (const relativePath of [
    "next.config.js",
    "next.config.mjs",
    "next.config.ts",
    "postcss.config.js",
    "postcss.config.mjs",
    "postcss.config.ts",
    "tailwind.config.js",
    "tailwind.config.mjs",
    "tailwind.config.ts",
  ])
    await addOptionalFile(projectRoot, relativePath, files);
  files.sort();
  const hash = createHash("sha256");
  for (const filePath of files) {
    hash.update(path.relative(projectRoot, filePath));
    hash.update("\0");
    hash.update(await readFile(filePath));
    hash.update("\0");
  }
  return hash.digest("hex");
}

export async function removeExistingBuild(
  projectRoot: string,
  filesystem: BuildFilesystem = { lstat, rm },
): Promise<void> {
  const buildRoot = path.join(projectRoot, ".next");
  let entry;
  try {
    entry = await filesystem.lstat(buildRoot);
  } catch (error) {
    if (hasErrnoCode(error, "ENOENT")) return;
    fail();
  }
  if (entry.isSymbolicLink() || !entry.isDirectory()) fail();
  try {
    await filesystem.rm(buildRoot, { recursive: true, force: true });
  } catch {
    fail();
  }
  let remaining;
  try {
    remaining = await filesystem.lstat(buildRoot);
  } catch (error) {
    if (hasErrnoCode(error, "ENOENT")) return;
    fail();
  }
  if (remaining) fail();
}

export async function discoverServerFiles(
  projectRoot: string,
): Promise<string[]> {
  const serverRoot = path.join(projectRoot, ".next", "server");
  const files: string[] = [];
  await collectFiles(
    serverRoot,
    (filePath) => /\.(?:js|mjs|cjs|map)$/.test(filePath),
    files,
  );
  if (!files.some((filePath) => /\.(?:js|mjs|cjs)$/.test(filePath))) fail();
  return files.sort();
}

export async function assertCompleteProductionArtifact(
  projectRoot: string,
): Promise<string[]> {
  const requiredFiles = [
    ".next/build-manifest.json",
    ".next/required-server-files.json",
    ".next/server/middleware-manifest.json",
    ".next/server/pages-manifest.json",
    ".next/server/app-paths-manifest.json",
    ".next/server/instrumentation.js",
    ".next/server/server-reference-manifest.json",
    ".next/server/server-reference-manifest.js",
  ];
  for (const relativePath of requiredFiles) {
    await assertRegularFile(path.join(projectRoot, relativePath));
  }
  for (const relativePath of [".next/server/app", ".next/server/chunks"]) {
    const entry = await safeLstat(path.join(projectRoot, relativePath));
    if (!entry.isDirectory() || entry.isSymbolicLink()) fail();
  }
  let requiredServerFiles: { version?: number };
  try {
    requiredServerFiles = JSON.parse(
      await readFile(
        path.join(projectRoot, ".next/required-server-files.json"),
        "utf8",
      ),
    ) as { version?: number };
  } catch {
    fail();
  }
  if (requiredServerFiles.version !== 1) fail();
  return discoverServerFiles(projectRoot);
}

export async function scanForProhibitedSymbols(
  files: readonly string[],
): Promise<void> {
  const prohibited =
    /resetProductionBootstrapForTests|resetProductionBootstrap|resetBootstrap|resetForTests|afterReplayReservedForTest|recoveryOverrideForTest|FICOS_RELEASE_SERVER_TEST|FICOS_RELEASE_STARTUP_DELAY|process\.env\.VITEST/;
  for (const filePath of files) {
    let source: Buffer;
    try {
      source = await readFile(filePath);
    } catch {
      fail();
    }
    if (prohibited.test(source.toString("utf8")))
      fail(PROHIBITED_SYMBOL_FAILURE);
  }
}
