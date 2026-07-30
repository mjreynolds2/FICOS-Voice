import {
  mkdtemp,
  mkdir,
  writeFile,
  rm,
  symlink,
  lstat,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, afterEach } from "vitest";
import {
  ArtifactVerificationError,
  assertCompleteProductionArtifact,
  discoverServerFiles,
  fingerprintProductionInputs,
  removeExistingBuild,
  scanForProhibitedSymbols,
} from "../../../scripts/verify-milestone-6-artifact";

const temporaryRoots: string[] = [];

async function temporaryRoot(): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), "ficos-m6-artifact-"));
  temporaryRoots.push(root);
  return root;
}

afterEach(async () => {
  await Promise.all(
    temporaryRoots
      .splice(0)
      .map((root) => rm(root, { recursive: true, force: true })),
  );
});

describe("Milestone 6 production artifact verification", () => {
  it("fails closed for missing, non-directory, and empty server output", async () => {
    const root = await temporaryRoot();
    await expect(discoverServerFiles(root)).rejects.toBeInstanceOf(
      ArtifactVerificationError,
    );
    await mkdir(path.join(root, ".next"), { recursive: true });
    await writeFile(path.join(root, ".next", "server"), "not a directory");
    await expect(discoverServerFiles(root)).rejects.toBeInstanceOf(
      ArtifactVerificationError,
    );
    await rm(path.join(root, ".next", "server"));
    await mkdir(path.join(root, ".next", "server"));
    await expect(discoverServerFiles(root)).rejects.toBeInstanceOf(
      ArtifactVerificationError,
    );
  });

  it("rejects incomplete artifacts and prohibited symbols", async () => {
    const root = await temporaryRoot();
    await mkdir(path.join(root, ".next", "server", "app"), { recursive: true });
    await mkdir(path.join(root, ".next", "server", "chunks"), {
      recursive: true,
    });
    await writeFile(
      path.join(root, ".next", "server", "chunk.js"),
      "const clean = true;",
    );
    await expect(assertCompleteProductionArtifact(root)).rejects.toBeInstanceOf(
      ArtifactVerificationError,
    );
    await expect(
      scanForProhibitedSymbols([
        path.join(root, ".next", "server", "chunk.js"),
      ]),
    ).resolves.toBeUndefined();
    await writeFile(
      path.join(root, ".next", "server", "chunk.js"),
      "afterReplayReservedForTest",
    );
    await expect(
      scanForProhibitedSymbols([
        path.join(root, ".next", "server", "chunk.js"),
      ]),
    ).rejects.toBeInstanceOf(ArtifactVerificationError);
  });

  it("removes stale output before a new build", async () => {
    const root = await temporaryRoot();
    await mkdir(path.join(root, ".next", "server"), { recursive: true });
    await writeFile(
      path.join(root, ".next", "server", "stale-marker.js"),
      "stale",
    );
    await removeExistingBuild(root);
    await expect(discoverServerFiles(root)).rejects.toBeInstanceOf(
      ArtifactVerificationError,
    );
  });

  it("rejects symlinked build roots instead of following them", async () => {
    const root = await temporaryRoot();
    const outside = await temporaryRoot();
    await mkdir(path.join(outside, "server"), { recursive: true });
    await symlink(outside, path.join(root, ".next"));
    await expect(removeExistingBuild(root)).rejects.toBeInstanceOf(
      ArtifactVerificationError,
    );
  });

  it.each([
    Object.assign(new Error("permission"), { code: "EACCES" }),
    new Error("missing code"),
    { code: "EIO", message: "ENOENT but not the absence result" },
    "filesystem failure",
  ])("fails closed for non-ENOENT initial lstat failures", async (failure) => {
    const root = await temporaryRoot();
    let buildInvoked = false;
    const filesystem = {
      lstat: async () => {
        throw failure;
      },
      rm: async () => {
        buildInvoked = true;
      },
    } as never;
    await expect(removeExistingBuild(root, filesystem)).rejects.toBeInstanceOf(
      ArtifactVerificationError,
    );
    expect(buildInvoked).toBe(false);
  });

  it("accepts only exact ENOENT for an absent build root", async () => {
    const root = await temporaryRoot();
    const filesystem = {
      lstat: async () => {
        const error = new Error("absent");
        Object.assign(error, { code: "ENOENT" });
        throw error;
      },
      rm: async () => {
        throw new Error("removal should not run");
      },
    } as never;
    await expect(
      removeExistingBuild(root, filesystem),
    ).resolves.toBeUndefined();
  });

  it("fails closed when post-removal absence confirmation cannot be inspected", async () => {
    const root = await temporaryRoot();
    const realRoot = await lstat(root);
    let calls = 0;
    const filesystem = {
      lstat: async () => {
        calls += 1;
        if (calls === 1) return realRoot;
        const error = new Error("post-removal I/O failure");
        Object.assign(error, { code: "EIO" });
        throw error;
      },
      rm: async () => undefined,
    } as never;
    await expect(removeExistingBuild(root, filesystem)).rejects.toBeInstanceOf(
      ArtifactVerificationError,
    );
  });

  it("rejects an otherwise populated artifact with a missing required manifest", async () => {
    const root = await temporaryRoot();
    await mkdir(path.join(root, ".next", "server", "app"), {
      recursive: true,
    });
    await mkdir(path.join(root, ".next", "server", "chunks"), {
      recursive: true,
    });
    await writeFile(path.join(root, ".next", "server", "entry.js"), "ok");
    await writeFile(path.join(root, ".next", "build-manifest.json"), "{}");
    await writeFile(
      path.join(root, ".next", "required-server-files.json"),
      '{"version":1}',
    );
    await writeFile(
      path.join(root, ".next", "server", "middleware-manifest.json"),
      "{}",
    );
    await writeFile(
      path.join(root, ".next", "server", "pages-manifest.json"),
      "{}",
    );
    await writeFile(
      path.join(root, ".next", "server", "app-paths-manifest.json"),
      "{}",
    );
    await expect(assertCompleteProductionArtifact(root)).rejects.toBeInstanceOf(
      ArtifactVerificationError,
    );
  });

  it("detects source changes through deterministic fingerprints", async () => {
    const root = await temporaryRoot();
    await mkdir(path.join(root, "src"), { recursive: true });
    await mkdir(path.join(root, "prisma", "migrations"), { recursive: true });
    await mkdir(path.join(root, "scripts"), { recursive: true });
    for (const file of [
      "package.json",
      "package-lock.json",
      "tsconfig.json",
      "prisma/schema.prisma",
      "prisma.config.ts",
      ".env.example",
    ]) {
      await mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await writeFile(path.join(root, file), "fixture");
    }
    await writeFile(
      path.join(root, "src", "main.ts"),
      "export const value = 1;",
    );
    await writeFile(
      path.join(root, "prisma", "migrations", "001.sql"),
      "select 1;",
    );
    await writeFile(
      path.join(root, "scripts", "start-production.ts"),
      "export {};",
    );
    const before = await fingerprintProductionInputs(root);
    await writeFile(
      path.join(root, "src", "main.ts"),
      "export const value = 2;",
    );
    await expect(fingerprintProductionInputs(root)).resolves.not.toBe(before);
  });
});
