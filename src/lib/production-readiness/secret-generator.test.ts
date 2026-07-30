import {
  execFile as execFileCallback,
  spawn,
  type ChildProcess,
} from "node:child_process";
import {
  chmod,
  mkdir,
  mkdtemp,
  open,
  readFile,
  readdir,
  realpath,
  rm,
  stat,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  decodeProductionWebhookSecret,
  isStrongProductionWebhookSecret,
} from "@/lib/config/runtime-config";
import { loadProductionWebhookSecretFile } from "@/lib/security/production-secret-file";

const execFile = promisify(execFileCallback);
const npmExecutable = process.platform === "win32" ? "npm.cmd" : "npm";
let directory: string;

function testPreload(source: string): string {
  return `data:text/javascript,${encodeURIComponent(source)}`;
}

function launchGenerator(
  args: readonly string[],
  environment: Record<string, string> = {},
): {
  child: ChildProcess;
  stdout(): string;
  stderr(): string;
  output(): string;
  completion: Promise<number | null>;
} {
  let capturedStdout = "";
  let capturedStderr = "";
  const child = spawn(
    process.execPath,
    ["--import", "tsx", "scripts/generate-webhook-secret.ts", ...args],
    {
      cwd: process.cwd(),
      env: { ...process.env, ...environment },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  child.stdout?.on("data", (chunk) => {
    capturedStdout += String(chunk);
  });
  child.stderr?.on("data", (chunk) => {
    capturedStderr += String(chunk);
  });
  return {
    child,
    stdout: () => capturedStdout,
    stderr: () => capturedStderr,
    output: () => capturedStdout + capturedStderr,
    completion: new Promise((resolve) => child.once("exit", resolve)),
  };
}

function launchPackageGenerator(args: readonly string[]): {
  stdout(): Buffer;
  stderr(): Buffer;
  completion: Promise<number | null>;
} {
  const stdoutChunks: Buffer[] = [];
  const stderrChunks: Buffer[] = [];
  const child = spawn(
    npmExecutable,
    ["run", "--silent", "secret:generate", "--", ...args],
    {
      cwd: process.cwd(),
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  child.stdout?.on("data", (chunk: Buffer) => {
    stdoutChunks.push(Buffer.from(chunk));
  });
  child.stderr?.on("data", (chunk: Buffer) => {
    stderrChunks.push(Buffer.from(chunk));
  });
  return {
    stdout: () => Buffer.concat(stdoutChunks),
    stderr: () => Buffer.concat(stderrChunks),
    completion: new Promise((resolve) => child.once("close", resolve)),
  };
}

function isCanonicalPrintPayload(payload: Buffer): boolean {
  if (payload.length !== 44 || payload[43] !== 0x0a) return false;
  const encoded = payload.subarray(0, 43).toString("ascii");
  if (!/^[A-Za-z0-9_-]{43}$/.test(encoded)) return false;
  const decoded = Buffer.from(encoded, "base64url");
  try {
    return (
      decoded.length === 32 &&
      decoded.toString("base64url") === encoded &&
      isStrongProductionWebhookSecret(encoded)
    );
  } finally {
    decoded.fill(0);
  }
}

async function waitForFile(filePath: string): Promise<void> {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    try {
      await stat(filePath);
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
  throw new Error("Generator coordination marker was not observed.");
}

beforeEach(async () => {
  directory = await realpath(
    await mkdtemp(path.join(tmpdir(), "ficos-secret-generator-")),
  );
  await chmod(directory, 0o700);
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe("webhook secret generator", () => {
  it("writes a protected canonical secret without logging it", async () => {
    const output = path.join(directory, "webhook.secret");
    const result = await execFile(process.execPath, [
      "--import",
      "tsx",
      "scripts/generate-webhook-secret.ts",
      "--out",
      output,
    ]);
    const encoded = (await readFile(output, "utf8")).trimEnd();
    expect(encoded).toHaveLength(43);
    expect(isStrongProductionWebhookSecret(encoded)).toBe(true);
    expect(decodeProductionWebhookSecret(encoded)).toHaveLength(32);
    expect(loadProductionWebhookSecretFile(output)).toHaveLength(32);
    expect(result.stdout).toBe("");
    expect(result.stderr).toBe("");
    expect((await stat(output)).mode & 0o777).toBe(0o600);
  });

  it("refuses overwrite unless the operator explicitly requests it", async () => {
    const output = path.join(directory, "webhook.secret");
    await execFile(process.execPath, [
      "--import",
      "tsx",
      "scripts/generate-webhook-secret.ts",
      "--out",
      output,
    ]);
    await expect(
      execFile(process.execPath, [
        "--import",
        "tsx",
        "scripts/generate-webhook-secret.ts",
        "--out",
        output,
      ]),
    ).rejects.toBeDefined();
  });

  it("prints a generated value only in explicit print mode", async () => {
    const result = await execFile(process.execPath, [
      "--import",
      "tsx",
      "scripts/generate-webhook-secret.ts",
      "--print",
    ]);
    expect(result.stdout).toHaveLength(44);
    expect(result.stdout.endsWith("\n")).toBe(true);
    const encoded = result.stdout.slice(0, -1);
    expect(encoded).toHaveLength(43);
    expect(isStrongProductionWebhookSecret(encoded)).toBe(true);
    expect(result.stderr).toBe("");
    expect(await readdir(directory)).toHaveLength(0);
  });

  it("emits exactly one key through the documented silent npm command", async () => {
    const launched = launchPackageGenerator(["--print"]);

    await expect(launched.completion).resolves.toBe(0);
    const stdout = launched.stdout();
    const stderr = launched.stderr();
    expect(stdout.length).toBe(44);
    expect(isCanonicalPrintPayload(stdout)).toBe(true);
    expect(stderr.length).toBe(0);
    expect(stdout.includes(Buffer.from("ficos-voice"))).toBe(false);
    expect(stdout.includes(Buffer.from("secret:generate"))).toBe(false);
    expect(stdout.includes(Buffer.from("tsx"))).toBe(false);
    expect(await readdir(directory)).toHaveLength(0);
    stdout.fill(0);
  });

  it("preserves one canonical key through shell command substitution", async () => {
    const command = [
      'captured="$(npm run --silent secret:generate -- --print)" || exit $?',
      '[ "${#captured}" -eq 43 ] || exit 41',
      'case "$captured" in *[!A-Za-z0-9_-]*) exit 42 ;; esac',
      'printf "FICOS_SECRET_CAPTURE_VALID\\n"',
    ].join("\n");

    const result = await execFile("/bin/sh", ["-c", command], {
      cwd: process.cwd(),
    });
    expect(result.stdout).toBe("FICOS_SECRET_CAPTURE_VALID\n");
    expect(result.stderr).toBe("");
    expect(await readdir(directory)).toHaveLength(0);
  });

  it("redirects the documented npm print command as exactly 44 bytes", async () => {
    const redirectedPath = path.join(directory, "redirected.secret");
    const redirected = await open(redirectedPath, "w", 0o600);
    let stderr = Buffer.alloc(0);
    let exitCode: number | null = null;
    try {
      const stderrChunks: Buffer[] = [];
      const child = spawn(
        npmExecutable,
        ["run", "--silent", "secret:generate", "--", "--print"],
        {
          cwd: process.cwd(),
          env: process.env,
          stdio: ["ignore", redirected.fd, "pipe"],
        },
      );
      child.stderr?.on("data", (chunk: Buffer) => {
        stderrChunks.push(Buffer.from(chunk));
      });
      exitCode = await new Promise((resolve) => child.once("close", resolve));
      stderr = Buffer.concat(stderrChunks);
    } finally {
      await redirected.close();
    }

    const payload = await readFile(redirectedPath);
    expect(exitCode).toBe(0);
    expect(payload.length).toBe(44);
    expect(isCanonicalPrintPayload(payload)).toBe(true);
    expect(stderr.length).toBe(0);
    expect(loadProductionWebhookSecretFile(redirectedPath)).toHaveLength(32);
    expect(await readdir(directory)).toEqual(["redirected.secret"]);
    payload.fill(0);
  });

  it("preserves generator argument failures through the silent npm command", async () => {
    const output = path.join(directory, "must-not-exist.secret");
    const launched = launchPackageGenerator(["--print", "--out", output]);

    await expect(launched.completion).resolves.toBe(2);
    expect(launched.stdout().length).toBe(0);
    expect(launched.stderr().toString("ascii")).toBe(
      "FICOS_SECRET_ARGUMENTS_INVALID\n",
    );
    expect(await readdir(directory)).toHaveLength(0);
  });

  it("keeps protected-file success silent through the npm package command", async () => {
    const output = path.join(directory, "package-command.secret");
    const launched = launchPackageGenerator(["--out", output]);

    await expect(launched.completion).resolves.toBe(0);
    expect(launched.stdout().length).toBe(0);
    expect(launched.stderr().length).toBe(0);
    expect(loadProductionWebhookSecretFile(output)).toHaveLength(32);
    expect(await readdir(directory)).toEqual(["package-command.secret"]);
  });

  it.each([
    ["print then output", (output: string) => ["--print", "--out", output]],
    ["output then print", (output: string) => ["--out", output, "--print"]],
    ["print and force", () => ["--print", "--force"]],
    ["force then print", () => ["--force", "--print"]],
    [
      "print, force, and output",
      (output: string) => ["--print", "--force", "--out", output],
    ],
    ["repeated print", () => ["--print", "--print"]],
    ["unknown print option", () => ["--print", "--unknown"]],
    ["print positional argument", () => ["--print", "unexpected"]],
    ["missing output value", () => ["--out"]],
    ["option used as output value", () => ["--out", "--force"]],
    [
      "duplicate output",
      (output: string) => ["--out", output, "--out", `${output}.other`],
    ],
    [
      "duplicate force",
      (output: string) => ["--out", output, "--force", "--force"],
    ],
    ["empty output value", () => ["--out", ""]],
  ] as const)(
    "rejects %s before generating or touching the filesystem",
    async (_label, createArguments) => {
      const output = path.join(directory, "unchanged.secret");
      const original = "approved-original\n";
      await writeFile(output, original, { mode: 0o600 });
      const launched = launchGenerator(createArguments(output));

      await expect(launched.completion).resolves.toBe(2);
      expect(launched.stdout()).toBe("");
      expect(launched.stderr()).toBe("FICOS_SECRET_ARGUMENTS_INVALID\n");
      expect(await readFile(output, "utf8")).toBe(original);
      expect(await readdir(directory)).toEqual(["unchanged.secret"]);
    },
  );

  it("completes one short print write using the same payload", async () => {
    const preload = testPreload(`
      import fs from "node:fs";
      import { syncBuiltinESMExports } from "node:module";
      const original = fs.writeSync;
      let stdoutWrites = 0;
      fs.writeSync = (descriptor, buffer, offset, length, ...rest) => {
        if (descriptor !== 1) {
          return original(descriptor, buffer, offset, length, ...rest);
        }
        stdoutWrites += 1;
        const requested = stdoutWrites === 1 ? 10 : length;
        return original(
          descriptor,
          buffer,
          offset,
          Math.min(requested, length),
          ...rest
        );
      };
      syncBuiltinESMExports();
    `);
    const launched = launchGenerator(["--print"], {
      NODE_OPTIONS: `--import=${preload}`,
    });

    await expect(launched.completion).resolves.toBe(0);
    expect(launched.stdout()).toHaveLength(44);
    expect(launched.stdout().endsWith("\n")).toBe(true);
    expect(
      isStrongProductionWebhookSecret(launched.stdout().slice(0, -1)),
    ).toBe(true);
    expect(launched.stderr()).toBe("");
    expect(await readdir(directory)).toHaveLength(0);
  });

  it("completes repeated short print writes without regenerating", async () => {
    const preload = testPreload(`
      import fs from "node:fs";
      import { syncBuiltinESMExports } from "node:module";
      const original = fs.writeSync;
      const counts = [1, 2, 5];
      let stdoutWrites = 0;
      fs.writeSync = (descriptor, buffer, offset, length, ...rest) => {
        if (descriptor !== 1) {
          return original(descriptor, buffer, offset, length, ...rest);
        }
        const requested = counts[stdoutWrites] ?? length;
        stdoutWrites += 1;
        return original(
          descriptor,
          buffer,
          offset,
          Math.min(requested, length),
          ...rest
        );
      };
      syncBuiltinESMExports();
    `);
    const launched = launchGenerator(["--print"], {
      NODE_OPTIONS: `--import=${preload}`,
    });

    await expect(launched.completion).resolves.toBe(0);
    expect(launched.stdout()).toHaveLength(44);
    expect(
      isStrongProductionWebhookSecret(launched.stdout().slice(0, -1)),
    ).toBe(true);
    expect(launched.stderr()).toBe("");
    expect(await readdir(directory)).toHaveLength(0);
  });

  it("fails safely when a print write makes zero progress", async () => {
    const preload = testPreload(`
      import fs from "node:fs";
      import { syncBuiltinESMExports } from "node:module";
      const original = fs.writeSync;
      fs.writeSync = (descriptor, ...args) => {
        if (descriptor === 1) return 0;
        return original(descriptor, ...args);
      };
      syncBuiltinESMExports();
    `);
    const launched = launchGenerator(["--print"], {
      NODE_OPTIONS: `--import=${preload}`,
    });

    await expect(launched.completion).resolves.toBe(1);
    expect(launched.stdout()).toBe("");
    expect(launched.stderr()).toBe("FICOS_SECRET_PRINT_DELIVERY_FAILED\n");
    expect(await readdir(directory)).toHaveLength(0);
  });

  it("fails safely after a partial print write followed by EPIPE", async () => {
    const preload = testPreload(`
      import fs from "node:fs";
      import { syncBuiltinESMExports } from "node:module";
      const original = fs.writeSync;
      let stdoutWrites = 0;
      fs.writeSync = (descriptor, buffer, offset, length, ...rest) => {
        if (descriptor !== 1) {
          return original(descriptor, buffer, offset, length, ...rest);
        }
        stdoutWrites += 1;
        if (stdoutWrites === 1) {
          return original(descriptor, buffer, offset, 10, ...rest);
        }
        const error = new Error("injected EPIPE");
        error.code = "EPIPE";
        throw error;
      };
      syncBuiltinESMExports();
    `);
    const launched = launchGenerator(["--print"], {
      NODE_OPTIONS: `--import=${preload}`,
    });

    await expect(launched.completion).resolves.toBe(1);
    expect(launched.stdout()).toHaveLength(10);
    expect(launched.stderr()).toBe("FICOS_SECRET_PRINT_DELIVERY_FAILED\n");
    expect(launched.output()).not.toContain("injected EPIPE");
    expect(await readdir(directory)).toHaveLength(0);
  });

  it("fails print mode quietly without filesystem effects when stdout is closed", async () => {
    const launched = launchGenerator(["--print"]);
    launched.child.stdout?.destroy();

    await expect(launched.completion).resolves.toBe(1);
    expect(launched.stdout()).toBe("");
    expect(launched.stderr()).toBe("FICOS_SECRET_PRINT_DELIVERY_FAILED\n");
    expect(launched.output()).not.toContain("EPIPE");
    expect(await readdir(directory)).toHaveLength(0);
  });

  it("atomically force-replaces only a regular owned destination", async () => {
    const output = path.join(directory, "webhook.secret");
    await writeFile(output, "old-value\n", { mode: 0o600 });
    const result = await execFile(process.execPath, [
      "--import",
      "tsx",
      "scripts/generate-webhook-secret.ts",
      "--force",
      "--out",
      output,
    ]);
    const encoded = (await readFile(output, "utf8")).trimEnd();
    expect(encoded).toHaveLength(43);
    expect(loadProductionWebhookSecretFile(output)).toHaveLength(32);
    expect(result.stdout).toBe("");
    expect(result.stderr).toBe("");
    expect((await stat(output)).mode & 0o777).toBe(0o600);
    expect(
      (await readdir(directory)).filter(
        (name) => name.endsWith(".tmp") || name.endsWith(".lock"),
      ),
    ).toHaveLength(0);
  });

  it("remains an unambiguous silent success when stdout closes before completion", async () => {
    const output = path.join(directory, "closed-stdout.secret");
    await writeFile(output, "approved-original\n", { mode: 0o600 });
    const launched = launchGenerator(["--out", output, "--force"]);
    launched.child.stdout?.destroy();

    await expect(launched.completion).resolves.toBe(0);
    expect(launched.output()).toBe("");
    expect(loadProductionWebhookSecretFile(output)).toHaveLength(32);
    expect(
      (await readdir(directory)).filter(
        (name) => name.endsWith(".tmp") || name.endsWith(".lock"),
      ),
    ).toHaveLength(0);
  });

  it("succeeds silently when stdout is redirected away", async () => {
    const output = path.join(directory, "ignored-stdout.secret");
    await writeFile(output, "approved-original\n", { mode: 0o600 });
    let stderr = "";
    const child = spawn(
      process.execPath,
      [
        "--import",
        "tsx",
        "scripts/generate-webhook-secret.ts",
        "--out",
        output,
        "--force",
      ],
      {
        cwd: process.cwd(),
        stdio: ["ignore", "ignore", "pipe"],
      },
    );
    child.stderr?.on("data", (chunk) => {
      stderr += String(chunk);
    });

    await expect(
      new Promise<number | null>((resolve) => child.once("exit", resolve)),
    ).resolves.toBe(0);
    expect(stderr).toBe("");
    expect(loadProductionWebhookSecretFile(output)).toHaveLength(32);
    expect(
      (await readdir(directory)).filter(
        (name) => name.endsWith(".tmp") || name.endsWith(".lock"),
      ),
    ).toHaveLength(0);
  });

  it("classifies a post-rename verification failure and retains the lock", async () => {
    const output = path.join(directory, "verification-failure.secret");
    const lock = path.join(directory, ".verification-failure.secret.lock");
    await writeFile(output, "approved-original\n", { mode: 0o600 });
    const preload = testPreload(`
      import fs from "node:fs";
      import { syncBuiltinESMExports } from "node:module";
      const originalLstat = fs.lstatSync;
      const originalRename = fs.renameSync;
      let committed = false;
      fs.renameSync = (source, destination) => {
        const result = originalRename(source, destination);
        if (destination === process.env.FICOS_GENERATOR_DESTINATION) {
          committed = true;
        }
        return result;
      };
      fs.lstatSync = (candidate, ...args) => {
        if (
          committed &&
          candidate === process.env.FICOS_GENERATOR_DESTINATION
        ) {
          const error = new Error("injected post-rename verification failure");
          error.code = "EIO";
          throw error;
        }
        return originalLstat(candidate, ...args);
      };
      syncBuiltinESMExports();
    `);
    const launched = launchGenerator(["--out", output, "--force"], {
      NODE_OPTIONS: `--import=${preload}`,
      FICOS_GENERATOR_DESTINATION: output,
    });

    await expect(launched.completion).resolves.toBe(1);
    const committed = await readFile(output, "utf8");
    expect(loadProductionWebhookSecretFile(output)).toHaveLength(32);
    expect(launched.output()).toBe(
      "FICOS_SECRET_REPLACEMENT_COMMITTED_VERIFICATION_REQUIRED\n",
    );
    expect(launched.output()).not.toContain(committed.trimEnd());
    expect((await stat(lock)).mode & 0o777).toBe(0o600);

    const retry = launchGenerator(["--out", output, "--force"]);
    await expect(retry.completion).resolves.toBe(1);
    expect(await readFile(output, "utf8")).toBe(committed);
    expect(retry.output()).toBe("FICOS_SECRET_GENERATION_FAILED_PRE_COMMIT\n");
    expect((await stat(lock)).mode & 0o777).toBe(0o600);

    await unlink(lock);
    await expect(
      launchGenerator(["--out", output, "--force"]).completion,
    ).resolves.toBe(0);
  });

  it("classifies post-rename directory fsync failure and blocks a blind retry", async () => {
    const output = path.join(directory, "durability-failure.secret");
    const lock = path.join(directory, ".durability-failure.secret.lock");
    await writeFile(output, "approved-original\n", { mode: 0o600 });
    const preload = testPreload(`
      import fs from "node:fs";
      import { syncBuiltinESMExports } from "node:module";
      const originalFsync = fs.fsyncSync;
      const originalRename = fs.renameSync;
      let committed = false;
      fs.renameSync = (source, destination) => {
        const result = originalRename(source, destination);
        if (destination === process.env.FICOS_GENERATOR_DESTINATION) {
          committed = true;
        }
        return result;
      };
      fs.fsyncSync = (descriptor) => {
        if (committed && fs.fstatSync(descriptor).isDirectory()) {
          const error = new Error("injected committed directory fsync failure");
          error.code = "EIO";
          throw error;
        }
        return originalFsync(descriptor);
      };
      syncBuiltinESMExports();
    `);
    const launched = launchGenerator(["--out", output, "--force"], {
      NODE_OPTIONS: `--import=${preload}`,
      FICOS_GENERATOR_DESTINATION: output,
    });

    await expect(launched.completion).resolves.toBe(1);
    const committed = await readFile(output, "utf8");
    expect(loadProductionWebhookSecretFile(output)).toHaveLength(32);
    expect(launched.output()).toBe(
      "FICOS_SECRET_REPLACEMENT_COMMITTED_DURABILITY_UNCERTAIN\n",
    );
    expect(launched.output()).not.toContain(committed.trimEnd());
    expect((await stat(lock)).mode & 0o777).toBe(0o600);

    const retry = launchGenerator(["--out", output, "--force"]);
    await expect(retry.completion).resolves.toBe(1);
    expect(await readFile(output, "utf8")).toBe(committed);
    expect(retry.output()).toBe("FICOS_SECRET_GENERATION_FAILED_PRE_COMMIT\n");
    expect((await stat(lock)).mode & 0o777).toBe(0o600);

    await unlink(lock);
    await expect(
      launchGenerator(["--out", output, "--force"]).completion,
    ).resolves.toBe(0);
  });

  it("preserves committed durability recovery when stderr is closed", async () => {
    const output = path.join(directory, "closed-stderr.secret");
    const lock = path.join(directory, ".closed-stderr.secret.lock");
    await writeFile(output, "approved-original\n", { mode: 0o600 });
    const preload = testPreload(`
      import fs from "node:fs";
      import { syncBuiltinESMExports } from "node:module";
      const originalFsync = fs.fsyncSync;
      const originalRename = fs.renameSync;
      let committed = false;
      fs.renameSync = (source, destination) => {
        const result = originalRename(source, destination);
        if (destination === process.env.FICOS_GENERATOR_DESTINATION) {
          committed = true;
        }
        return result;
      };
      fs.fsyncSync = (descriptor) => {
        if (committed && fs.fstatSync(descriptor).isDirectory()) {
          const error = new Error("injected committed directory fsync failure");
          error.code = "EIO";
          throw error;
        }
        return originalFsync(descriptor);
      };
      syncBuiltinESMExports();
    `);
    const launched = launchGenerator(["--out", output, "--force"], {
      NODE_OPTIONS: `--import=${preload}`,
      FICOS_GENERATOR_DESTINATION: output,
    });
    launched.child.stderr?.destroy();

    await expect(launched.completion).resolves.toBe(1);
    const committed = await readFile(output, "utf8");
    expect(launched.output()).toBe("");
    expect(loadProductionWebhookSecretFile(output)).toHaveLength(32);
    expect((await stat(lock)).mode & 0o777).toBe(0o600);

    const retry = launchGenerator(["--out", output, "--force"]);
    await expect(retry.completion).resolves.toBe(1);
    expect(await readFile(output, "utf8")).toBe(committed);
    expect((await stat(lock)).mode & 0o777).toBe(0o600);
  });

  it("classifies lock cleanup failure after a durable commit and blocks retry", async () => {
    const output = path.join(directory, "lock-cleanup-failure.secret");
    const lock = path.join(directory, ".lock-cleanup-failure.secret.lock");
    await writeFile(output, "approved-original\n", { mode: 0o600 });
    const preload = testPreload(`
      import fs from "node:fs";
      import { syncBuiltinESMExports } from "node:module";
      const originalRename = fs.renameSync;
      const originalUnlink = fs.unlinkSync;
      let committed = false;
      fs.renameSync = (source, destination) => {
        const result = originalRename(source, destination);
        if (destination === process.env.FICOS_GENERATOR_DESTINATION) {
          committed = true;
        }
        return result;
      };
      fs.unlinkSync = (candidate) => {
        if (committed && candidate === process.env.FICOS_GENERATOR_LOCK) {
          const error = new Error("injected owned-lock cleanup failure");
          error.code = "EIO";
          throw error;
        }
        return originalUnlink(candidate);
      };
      syncBuiltinESMExports();
    `);
    const launched = launchGenerator(["--out", output, "--force"], {
      NODE_OPTIONS: `--import=${preload}`,
      FICOS_GENERATOR_DESTINATION: output,
      FICOS_GENERATOR_LOCK: lock,
    });

    await expect(launched.completion).resolves.toBe(1);
    const committed = await readFile(output, "utf8");
    expect(loadProductionWebhookSecretFile(output)).toHaveLength(32);
    expect(launched.output()).toBe(
      "FICOS_SECRET_REPLACEMENT_COMMITTED_LOCK_RECOVERY_REQUIRED\n",
    );
    expect(launched.output()).not.toContain(committed.trimEnd());
    expect((await stat(lock)).mode & 0o777).toBe(0o600);

    const retry = launchGenerator(["--out", output, "--force"]);
    await expect(retry.completion).resolves.toBe(1);
    expect(await readFile(output, "utf8")).toBe(committed);
    expect(retry.output()).toBe("FICOS_SECRET_GENERATION_FAILED_PRE_COMMIT\n");
    expect((await stat(lock)).mode & 0o777).toBe(0o600);

    await unlink(lock);
    await expect(
      launchGenerator(["--out", output, "--force"]).completion,
    ).resolves.toBe(0);
  });

  it("classifies verification failure after a non-force link commit", async () => {
    const output = path.join(directory, "creation-verification.secret");
    const preload = testPreload(`
      import fs from "node:fs";
      import { syncBuiltinESMExports } from "node:module";
      const originalLink = fs.linkSync;
      const originalLstat = fs.lstatSync;
      let committed = false;
      fs.linkSync = (source, destination) => {
        const result = originalLink(source, destination);
        if (destination === process.env.FICOS_GENERATOR_DESTINATION) {
          committed = true;
        }
        return result;
      };
      fs.lstatSync = (candidate, ...args) => {
        if (
          committed &&
          candidate === process.env.FICOS_GENERATOR_DESTINATION
        ) {
          throw Object.assign(new Error("injected verification failure"), {
            code: "EIO"
          });
        }
        return originalLstat(candidate, ...args);
      };
      syncBuiltinESMExports();
    `);
    const launched = launchGenerator(["--out", output], {
      NODE_OPTIONS: `--import=${preload}`,
      FICOS_GENERATOR_DESTINATION: output,
    });

    await expect(launched.completion).resolves.toBe(1);
    const committed = await readFile(output, "utf8");
    expect(loadProductionWebhookSecretFile(output)).toHaveLength(32);
    expect(launched.output()).toBe(
      "FICOS_SECRET_CREATION_COMMITTED_VERIFICATION_REQUIRED\n",
    );
    expect(launched.output()).not.toContain(committed.trimEnd());

    const retry = launchGenerator(["--out", output]);
    await expect(retry.completion).resolves.toBe(1);
    expect(await readFile(output, "utf8")).toBe(committed);
    expect(retry.output()).toBe("FICOS_SECRET_GENERATION_FAILED_PRE_COMMIT\n");
  });

  it("classifies temporary-name cleanup failure after a non-force link commit", async () => {
    const output = path.join(directory, "creation-cleanup.secret");
    const preload = testPreload(`
      import fs from "node:fs";
      import { syncBuiltinESMExports } from "node:module";
      const originalLink = fs.linkSync;
      const originalUnlink = fs.unlinkSync;
      let temporary;
      fs.linkSync = (source, destination) => {
        const result = originalLink(source, destination);
        if (destination === process.env.FICOS_GENERATOR_DESTINATION) {
          temporary = source;
        }
        return result;
      };
      fs.unlinkSync = (candidate) => {
        if (temporary && candidate === temporary) {
          throw Object.assign(new Error("injected cleanup failure"), {
            code: "EIO"
          });
        }
        return originalUnlink(candidate);
      };
      syncBuiltinESMExports();
    `);
    const launched = launchGenerator(["--out", output], {
      NODE_OPTIONS: `--import=${preload}`,
      FICOS_GENERATOR_DESTINATION: output,
    });

    await expect(launched.completion).resolves.toBe(1);
    const committed = await readFile(output, "utf8");
    expect(loadProductionWebhookSecretFile(output)).toHaveLength(32);
    expect(launched.output()).toBe(
      "FICOS_SECRET_CREATION_COMMITTED_CLEANUP_REQUIRED\n",
    );
    expect(launched.output()).not.toContain(committed.trimEnd());
    expect(
      (await readdir(directory)).filter((name) => name.endsWith(".tmp")),
    ).toHaveLength(1);

    const retry = launchGenerator(["--out", output]);
    await expect(retry.completion).resolves.toBe(1);
    expect(await readFile(output, "utf8")).toBe(committed);
    expect(retry.output()).toBe("FICOS_SECRET_GENERATION_FAILED_PRE_COMMIT\n");
  });

  it("classifies directory durability uncertainty after a non-force link commit", async () => {
    const output = path.join(directory, "creation-durability.secret");
    const preload = testPreload(`
      import fs from "node:fs";
      import { syncBuiltinESMExports } from "node:module";
      const originalLink = fs.linkSync;
      const originalFsync = fs.fsyncSync;
      let committed = false;
      fs.linkSync = (source, destination) => {
        const result = originalLink(source, destination);
        if (destination === process.env.FICOS_GENERATOR_DESTINATION) {
          committed = true;
        }
        return result;
      };
      fs.fsyncSync = (descriptor) => {
        if (committed && fs.fstatSync(descriptor).isDirectory()) {
          throw Object.assign(new Error("injected directory fsync failure"), {
            code: "EIO"
          });
        }
        return originalFsync(descriptor);
      };
      syncBuiltinESMExports();
    `);
    const launched = launchGenerator(["--out", output], {
      NODE_OPTIONS: `--import=${preload}`,
      FICOS_GENERATOR_DESTINATION: output,
    });

    await expect(launched.completion).resolves.toBe(1);
    const committed = await readFile(output, "utf8");
    expect(loadProductionWebhookSecretFile(output)).toHaveLength(32);
    expect(launched.output()).toBe(
      "FICOS_SECRET_CREATION_COMMITTED_DURABILITY_UNCERTAIN\n",
    );
    expect(launched.output()).not.toContain(committed.trimEnd());
    expect(
      (await readdir(directory)).filter((name) => name.endsWith(".tmp")),
    ).toHaveLength(0);

    const retry = launchGenerator(["--out", output]);
    await expect(retry.completion).resolves.toBe(1);
    expect(await readFile(output, "utf8")).toBe(committed);
    expect(retry.output()).toBe("FICOS_SECRET_GENERATION_FAILED_PRE_COMMIT\n");
  });

  it("atomically allows exactly one concurrent non-force creation", async () => {
    for (let iteration = 0; iteration < 3; iteration += 1) {
      const output = path.join(directory, `concurrent-${iteration}.secret`);
      const barrier = path.join(directory, `barrier-${iteration}`);
      await mkdir(barrier, { mode: 0o700 });
      const preload = testPreload(`
        import fs from "node:fs";
        import path from "node:path";
        import { syncBuiltinESMExports } from "node:module";
        const original = fs.linkSync;
        fs.linkSync = (source, destination) => {
          fs.writeFileSync(
            path.join(process.env.FICOS_GENERATOR_BARRIER, String(process.pid)),
            "ready"
          );
          const deadline = Date.now() + 5000;
          while (
            fs.readdirSync(process.env.FICOS_GENERATOR_BARRIER).length < 2 &&
            Date.now() < deadline
          ) {
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
          }
          return original(source, destination);
        };
        syncBuiltinESMExports();
      `);
      const environment = {
        NODE_OPTIONS: `--import=${preload}`,
        FICOS_GENERATOR_BARRIER: barrier,
      };
      const first = launchGenerator(["--out", output], environment);
      const second = launchGenerator(["--out", output], environment);
      const results = await Promise.all([first.completion, second.completion]);
      expect(results.toSorted()).toEqual([0, 1]);
      expect(loadProductionWebhookSecretFile(output)).toHaveLength(32);
      expect(first.output()).not.toMatch(/[A-Za-z0-9_-]{43}/);
      expect(second.output()).not.toMatch(/[A-Za-z0-9_-]{43}/);
      expect(
        (await readdir(directory)).filter(
          (name) => name.endsWith(".tmp") || name.endsWith(".lock"),
        ),
      ).toHaveLength(0);
    }
  });

  it("serializes concurrent forced replacement with a canonical destination lock", async () => {
    const output = path.join(directory, "forced-concurrent.secret");
    const marker = path.join(directory, "force-rename-ready");
    const release = path.join(directory, "force-rename-release");
    await writeFile(output, "approved-original\n", { mode: 0o600 });
    const preload = testPreload(`
      import fs from "node:fs";
      import { syncBuiltinESMExports } from "node:module";
      const original = fs.renameSync;
      fs.renameSync = (source, destination) => {
        if (destination === process.env.FICOS_GENERATOR_DESTINATION) {
          fs.writeFileSync(process.env.FICOS_GENERATOR_MARKER, "ready");
          const deadline = Date.now() + 5000;
          while (
            !fs.existsSync(process.env.FICOS_GENERATOR_RELEASE) &&
            Date.now() < deadline
          ) {
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
          }
        }
        return original(source, destination);
      };
      syncBuiltinESMExports();
    `);
    const environment = {
      NODE_OPTIONS: `--import=${preload}`,
      FICOS_GENERATOR_DESTINATION: output,
      FICOS_GENERATOR_MARKER: marker,
      FICOS_GENERATOR_RELEASE: release,
    };
    const first = launchGenerator(["--out", output, "--force"], environment);
    await waitForFile(marker);
    const second = launchGenerator(["--out", output, "--force"], environment);
    const secondResult = await second.completion;
    await writeFile(release, "release", { mode: 0o600 });
    const firstResult = await first.completion;

    expect([firstResult, secondResult]).toEqual([0, 1]);
    expect(loadProductionWebhookSecretFile(output)).toHaveLength(32);
    expect(first.output()).not.toMatch(/[A-Za-z0-9_-]{43}/);
    expect(second.output()).not.toMatch(/[A-Za-z0-9_-]{43}/);
    expect(
      (await readdir(directory)).filter(
        (name) => name.endsWith(".tmp") || name.endsWith(".lock"),
      ),
    ).toHaveLength(0);
  });

  it("does not overwrite a destination created at the non-force commit point", async () => {
    const output = path.join(directory, "created-at-commit.secret");
    const competing = "competing-destination\n";
    const preload = testPreload(`
      import fs from "node:fs";
      import { syncBuiltinESMExports } from "node:module";
      const original = fs.linkSync;
      fs.linkSync = (source, destination) => {
        fs.writeFileSync(destination, ${JSON.stringify(competing)}, {
          mode: 0o600,
          flag: "wx"
        });
        return original(source, destination);
      };
      syncBuiltinESMExports();
    `);
    const launched = launchGenerator(["--out", output], {
      NODE_OPTIONS: `--import=${preload}`,
    });
    await expect(launched.completion).resolves.not.toBe(0);
    expect(await readFile(output, "utf8")).toBe(competing);
    expect(launched.output()).toBe(
      "FICOS_SECRET_GENERATION_FAILED_PRE_COMMIT\n",
    );
    expect(
      (await readdir(directory)).filter(
        (name) => name.endsWith(".tmp") || name.endsWith(".lock"),
      ),
    ).toHaveLength(0);
  });

  it("does not overwrite a regular destination substituted before force revalidation", async () => {
    const output = path.join(directory, "substituted-force.secret");
    const displaced = path.join(directory, "substituted-force.original");
    const competing = "competing-destination\n";
    await writeFile(output, "approved-original\n", { mode: 0o600 });
    const preload = testPreload(`
      import fs from "node:fs";
      import { syncBuiltinESMExports } from "node:module";
      const originalLstat = fs.lstatSync;
      const originalRename = fs.renameSync;
      let destinationChecks = 0;
      fs.lstatSync = (candidate, ...args) => {
        if (candidate === process.env.FICOS_GENERATOR_DESTINATION) {
          destinationChecks += 1;
          if (destinationChecks === 2) {
            originalRename(
              process.env.FICOS_GENERATOR_DESTINATION,
              process.env.FICOS_GENERATOR_DISPLACED
            );
            fs.writeFileSync(
              process.env.FICOS_GENERATOR_DESTINATION,
              ${JSON.stringify(competing)},
              { mode: 0o600 }
            );
          }
        }
        return originalLstat(candidate, ...args);
      };
      syncBuiltinESMExports();
    `);
    const launched = launchGenerator(["--out", output, "--force"], {
      NODE_OPTIONS: `--import=${preload}`,
      FICOS_GENERATOR_DESTINATION: output,
      FICOS_GENERATOR_DISPLACED: displaced,
    });
    await expect(launched.completion).resolves.not.toBe(0);
    expect(await readFile(output, "utf8")).toBe(competing);
    expect(launched.output()).toBe(
      "FICOS_SECRET_GENERATION_FAILED_PRE_COMMIT\n",
    );
    expect(
      (await readdir(directory)).filter(
        (name) => name.endsWith(".tmp") || name.endsWith(".lock"),
      ),
    ).toHaveLength(0);
  });

  it.each(["direct", "broken", "chain"] as const)(
    "rejects forced overwrite of a %s symlink without changing its target",
    async (kind) => {
      const target = path.join(directory, "target.txt");
      const intermediate = path.join(directory, "intermediate.link");
      const output = path.join(directory, "webhook.secret");
      await writeFile(target, "original-target", { mode: 0o600 });
      if (kind === "direct") {
        await symlink(target, output);
      } else if (kind === "broken") {
        await symlink(path.join(directory, "missing-target"), output);
      } else {
        await symlink(target, intermediate);
        await symlink(intermediate, output);
      }

      await expect(
        execFile(process.execPath, [
          "--import",
          "tsx",
          "scripts/generate-webhook-secret.ts",
          "--out",
          output,
          "--force",
        ]),
      ).rejects.toBeDefined();
      expect(await readFile(target, "utf8")).toBe("original-target");
      expect(
        (await readdir(directory)).filter((name) => name.endsWith(".tmp")),
      ).toHaveLength(0);
    },
  );

  it("rejects directories and unsafe containing directories", async () => {
    const destinationDirectory = path.join(directory, "destination");
    await mkdir(destinationDirectory, { mode: 0o700 });
    await expect(
      execFile(process.execPath, [
        "--import",
        "tsx",
        "scripts/generate-webhook-secret.ts",
        "--out",
        destinationDirectory,
        "--force",
      ]),
    ).rejects.toBeDefined();

    await chmod(directory, 0o770);
    await expect(
      execFile(process.execPath, [
        "--import",
        "tsx",
        "scripts/generate-webhook-secret.ts",
        "--out",
        path.join(directory, "unsafe.secret"),
      ]),
    ).rejects.toBeDefined();
    await chmod(directory, 0o700);
    expect(
      (await readdir(directory)).filter((name) => name.endsWith(".tmp")),
    ).toHaveLength(0);
  });
});
