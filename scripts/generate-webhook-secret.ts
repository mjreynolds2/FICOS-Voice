import { randomBytes } from "node:crypto";
import {
  closeSync,
  constants,
  fchmodSync,
  fstatSync,
  fsyncSync,
  linkSync,
  lstatSync,
  openSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeSync,
  type Stats,
} from "node:fs";
import path from "node:path";
import { isStrongProductionWebhookSecret } from "../src/lib/config/runtime-config";
import { loadProductionWebhookSecretFile } from "../src/lib/security/production-secret-file";

const UNSAFE_WRITE_BITS = 0o022;
const GENERATOR_OUTCOME_OUTPUT = Object.freeze({
  ARGUMENTS_INVALID: "FICOS_SECRET_ARGUMENTS_INVALID\n",
  PRINT_DELIVERY_FAILED: "FICOS_SECRET_PRINT_DELIVERY_FAILED\n",
  PRE_COMMIT_FAILURE: "FICOS_SECRET_GENERATION_FAILED_PRE_COMMIT\n",
  COMMITTED_POSTCHECK_FAILURE:
    "FICOS_SECRET_REPLACEMENT_COMMITTED_VERIFICATION_REQUIRED\n",
  COMMITTED_DURABILITY_UNCERTAIN:
    "FICOS_SECRET_REPLACEMENT_COMMITTED_DURABILITY_UNCERTAIN\n",
  COMMITTED_LOCK_CLEANUP_FAILURE:
    "FICOS_SECRET_REPLACEMENT_COMMITTED_LOCK_RECOVERY_REQUIRED\n",
  CREATION_COMMITTED_POSTCHECK_FAILURE:
    "FICOS_SECRET_CREATION_COMMITTED_VERIFICATION_REQUIRED\n",
  CREATION_COMMITTED_DURABILITY_UNCERTAIN:
    "FICOS_SECRET_CREATION_COMMITTED_DURABILITY_UNCERTAIN\n",
  CREATION_COMMITTED_CLEANUP_FAILURE:
    "FICOS_SECRET_CREATION_COMMITTED_CLEANUP_REQUIRED\n",
});
const CANONICAL_SECRET_PATTERN = /^[A-Za-z0-9_-]{43}$/;

type CommitState =
  "NOT_COMMITTED" | "COMMITTED_UNVERIFIED" | "COMMITTED_VERIFIED";

type GeneratorOutcomeCode = keyof typeof GENERATOR_OUTCOME_OUTPUT;

type GeneratorCommand =
  | Readonly<{ mode: "print" }>
  | Readonly<{ mode: "protected-file"; outputPath: string; force: boolean }>;

type GeneratorResult = Readonly<{
  ok: boolean;
  commitState: CommitState;
  verificationSucceeded: boolean;
  durabilityConfirmed: boolean;
  lockCleanupSucceeded: boolean;
  temporaryCleanupSucceeded: boolean;
  outcomeCode?: GeneratorOutcomeCode;
}>;

type HeldDestinationLock = Readonly<{
  descriptor: number;
  identity: Stats;
  path: string;
}>;

function generatorFailure(): never {
  throw new Error("Webhook secret generation failed safely.");
}

function writeFixedFailure(
  outcomeCode: GeneratorOutcomeCode,
  exitCode: 1 | 2 = 1,
): void {
  // Exit status is authoritative and does not depend on the availability of
  // stderr. Synchronous descriptor I/O cannot leave an unhandled stream error.
  process.exitCode = exitCode;
  try {
    writeSync(2, GENERATOR_OUTCOME_OUTPUT[outcomeCode]);
  } catch {
    // A closed or unavailable stderr terminates quietly with the intended code.
  }
}

function effectiveUid(): number {
  if (typeof process.getuid !== "function") generatorFailure();
  const uid = process.getuid();
  if (!Number.isSafeInteger(uid) || uid < 0) generatorFailure();
  return uid;
}

function inspectDestination(destination: string): Stats | undefined {
  try {
    return lstatSync(destination);
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return undefined;
    }
    return generatorFailure();
  }
}

function assertSafeExistingDestination(destination: Stats, uid: number): void {
  if (
    destination.isSymbolicLink() ||
    !destination.isFile() ||
    destination.uid !== uid ||
    (destination.mode & UNSAFE_WRITE_BITS) !== 0
  ) {
    generatorFailure();
  }
}

function assertSameDestination(
  expected: Stats | undefined,
  current: Stats | undefined,
  uid: number,
): void {
  if (!expected) {
    if (current) generatorFailure();
    return;
  }
  if (!current) generatorFailure();
  assertSafeExistingDestination(current, uid);
  if (current.dev !== expected.dev || current.ino !== expected.ino) {
    generatorFailure();
  }
}

function generateEncodedSecret(): string {
  let encoded: string;
  do {
    encoded = randomBytes(32).toString("base64url");
  } while (!isStrongProductionWebhookSecret(encoded));
  return encoded;
}

function parseGeneratorArguments(args: readonly string[]): GeneratorCommand {
  let printRequested = false;
  let force = false;
  let outputPath: string | undefined;

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--print") {
      if (printRequested) generatorFailure();
      printRequested = true;
      continue;
    }
    if (argument === "--force") {
      if (force) generatorFailure();
      force = true;
      continue;
    }
    if (argument === "--out") {
      if (outputPath !== undefined) generatorFailure();
      const value = args[index + 1];
      if (!value || value.startsWith("--")) generatorFailure();
      outputPath = value;
      index += 1;
      continue;
    }
    generatorFailure();
  }

  if (printRequested) {
    if (force || outputPath !== undefined) generatorFailure();
    return Object.freeze({ mode: "print" });
  }
  if (outputPath === undefined) generatorFailure();
  return Object.freeze({ mode: "protected-file", outputPath, force });
}

function writeCompletePrintPayload(): void {
  const encoded = generateEncodedSecret();
  if (encoded.length !== 43 || !CANONICAL_SECRET_PATTERN.test(encoded)) {
    generatorFailure();
  }
  const decoded = Buffer.from(encoded, "base64url");
  const payload = Buffer.from(`${encoded}\n`, "ascii");
  try {
    if (
      decoded.length !== 32 ||
      decoded.toString("base64url") !== encoded ||
      payload.length !== 44 ||
      payload[43] !== 0x0a
    ) {
      generatorFailure();
    }
    let offset = 0;
    while (offset < payload.length) {
      const bytesWritten = writeSync(
        1,
        payload,
        offset,
        payload.length - offset,
      );
      if (
        !Number.isSafeInteger(bytesWritten) ||
        bytesWritten <= 0 ||
        bytesWritten > payload.length - offset
      ) {
        generatorFailure();
      }
      offset += bytesWritten;
    }
  } finally {
    decoded.fill(0);
    payload.fill(0);
  }
}

function fsyncDirectory(directoryPath: string): void {
  let descriptor: number | undefined;
  try {
    descriptor = openSync(
      directoryPath,
      constants.O_RDONLY | (constants.O_DIRECTORY ?? 0),
    );
    fsyncSync(descriptor);
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      (error.code === "EINVAL" ||
        error.code === "ENOTSUP" ||
        error.code === "EOPNOTSUPP")
    ) {
      return;
    }
    generatorFailure();
  } finally {
    if (descriptor !== undefined) {
      try {
        closeSync(descriptor);
      } catch {
        generatorFailure();
      }
    }
  }
}

function acquireDestinationLock(
  canonicalDirectory: string,
  basename: string,
  uid: number,
): HeldDestinationLock {
  const lockPath = path.join(canonicalDirectory, `.${basename}.lock`);
  let descriptor: number | undefined;
  let created = false;
  try {
    descriptor = openSync(
      lockPath,
      constants.O_WRONLY |
        constants.O_CREAT |
        constants.O_EXCL |
        constants.O_NOFOLLOW,
      0o600,
    );
    created = true;
    fchmodSync(descriptor, 0o600);
    const identity = fstatSync(descriptor);
    if (
      !identity.isFile() ||
      identity.uid !== uid ||
      (identity.mode & 0o777) !== 0o600
    ) {
      generatorFailure();
    }
    return Object.freeze({ descriptor, identity, path: lockPath });
  } catch {
    if (descriptor !== undefined) {
      try {
        closeSync(descriptor);
      } catch {
        // The fixed generator failure remains authoritative.
      }
    }
    if (created) {
      try {
        unlinkSync(lockPath);
      } catch {
        // The fixed generator failure remains authoritative.
      }
    }
    generatorFailure();
  }
}

function releaseDestinationLock(lock: HeldDestinationLock): void {
  closeSync(lock.descriptor);
  const current = lstatSync(lock.path);
  if (
    !current.isFile() ||
    current.isSymbolicLink() ||
    current.dev !== lock.identity.dev ||
    current.ino !== lock.identity.ino
  ) {
    generatorFailure();
  }
  unlinkSync(lock.path);
}

function closeRetainedDestinationLock(lock: HeldDestinationLock): void {
  try {
    closeSync(lock.descriptor);
  } catch {
    // The directory entry intentionally remains as recovery evidence. Process
    // teardown also closes the descriptor if close(2) itself could not do so.
  }
}

function resultForFailure(options: {
  force: boolean;
  commitState: CommitState;
  verificationSucceeded: boolean;
  durabilityConfirmed: boolean;
  lockCleanupSucceeded: boolean;
  temporaryCleanupSucceeded: boolean;
}): GeneratorResult {
  const {
    force,
    commitState,
    verificationSucceeded,
    durabilityConfirmed,
    lockCleanupSucceeded,
    temporaryCleanupSucceeded,
  } = options;
  let outcomeCode: GeneratorOutcomeCode = "PRE_COMMIT_FAILURE";
  if (!force && commitState === "COMMITTED_UNVERIFIED") {
    outcomeCode = "CREATION_COMMITTED_POSTCHECK_FAILURE";
  } else if (
    !force &&
    commitState === "COMMITTED_VERIFIED" &&
    !temporaryCleanupSucceeded
  ) {
    outcomeCode = "CREATION_COMMITTED_CLEANUP_FAILURE";
  } else if (
    !force &&
    commitState === "COMMITTED_VERIFIED" &&
    !durabilityConfirmed
  ) {
    outcomeCode = "CREATION_COMMITTED_DURABILITY_UNCERTAIN";
  } else if (force && commitState === "COMMITTED_UNVERIFIED") {
    outcomeCode = "COMMITTED_POSTCHECK_FAILURE";
  } else if (
    force &&
    commitState === "COMMITTED_VERIFIED" &&
    !durabilityConfirmed
  ) {
    outcomeCode = "COMMITTED_DURABILITY_UNCERTAIN";
  } else if (
    force &&
    commitState === "COMMITTED_VERIFIED" &&
    durabilityConfirmed &&
    !lockCleanupSucceeded
  ) {
    outcomeCode = "COMMITTED_LOCK_CLEANUP_FAILURE";
  }
  return Object.freeze({
    ok: false,
    commitState,
    verificationSucceeded,
    durabilityConfirmed,
    lockCleanupSucceeded,
    temporaryCleanupSucceeded,
    outcomeCode,
  });
}

function writeProtectedSecret(
  requestedPath: string,
  force: boolean,
): GeneratorResult {
  const outputPath = path.resolve(requestedPath);
  const requestedDirectory = path.dirname(outputPath);
  const canonicalDirectory = realpathSync(requestedDirectory);
  const basename = path.basename(outputPath);
  const uid = effectiveUid();
  const directory = lstatSync(canonicalDirectory);
  if (
    canonicalDirectory !== requestedDirectory ||
    basename.length === 0 ||
    basename === "." ||
    basename === ".." ||
    basename.includes("\0") ||
    path.join(canonicalDirectory, basename) !== outputPath ||
    directory.isSymbolicLink() ||
    !directory.isDirectory() ||
    directory.uid !== uid ||
    (directory.mode & UNSAFE_WRITE_BITS) !== 0
  ) {
    generatorFailure();
  }

  const temporaryPath = path.join(
    canonicalDirectory,
    `.${basename}.${randomBytes(16).toString("hex")}.tmp`,
  );
  let lock: HeldDestinationLock | undefined;
  let descriptor: number | undefined;
  let temporaryExists = false;
  let commitState: CommitState = "NOT_COMMITTED";
  let verificationSucceeded = false;
  let durabilityConfirmed = false;
  let lockCleanupSucceeded = !force;
  let temporaryCleanupSucceeded = force;
  try {
    const originalDestination = force
      ? (() => {
          lock = acquireDestinationLock(canonicalDirectory, basename, uid);
          const destination = inspectDestination(outputPath);
          if (!destination) generatorFailure();
          assertSafeExistingDestination(destination, uid);
          return destination;
        })()
      : undefined;

    descriptor = openSync(
      temporaryPath,
      constants.O_WRONLY |
        constants.O_CREAT |
        constants.O_EXCL |
        constants.O_NOFOLLOW,
      0o600,
    );
    temporaryExists = true;
    fchmodSync(descriptor, 0o600);

    const encoded = Buffer.from(`${generateEncodedSecret()}\n`, "ascii");
    try {
      let offset = 0;
      while (offset < encoded.length) {
        offset += writeSync(
          descriptor,
          encoded,
          offset,
          encoded.length - offset,
        );
      }
      fsyncSync(descriptor);
    } finally {
      encoded.fill(0);
    }

    const written = fstatSync(descriptor);
    if (
      !written.isFile() ||
      written.uid !== uid ||
      (written.mode & 0o777) !== 0o600 ||
      written.size !== 44
    ) {
      generatorFailure();
    }
    closeSync(descriptor);
    descriptor = undefined;
    const loadedSecret = loadProductionWebhookSecretFile(temporaryPath);
    loadedSecret.fill(0);

    if (force) {
      const currentDestination = inspectDestination(outputPath);
      assertSameDestination(originalDestination, currentDestination, uid);
      renameSync(temporaryPath, outputPath);
      // rename(2) returning successfully is the irreversible namespace commit
      // boundary. No later stat, fsync, or cleanup result may erase this state.
      commitState = "COMMITTED_UNVERIFIED";
      temporaryExists = false;
      const committed = lstatSync(outputPath);
      if (
        !committed.isFile() ||
        committed.isSymbolicLink() ||
        committed.dev !== written.dev ||
        committed.ino !== written.ino ||
        committed.uid !== uid ||
        (committed.mode & 0o777) !== 0o600 ||
        committed.size !== 44
      ) {
        generatorFailure();
      }
      const committedSecret = loadProductionWebhookSecretFile(outputPath);
      committedSecret.fill(0);
      verificationSucceeded = true;
      commitState = "COMMITTED_VERIFIED";
      fsyncDirectory(canonicalDirectory);
      durabilityConfirmed = true;
      // Construct the complete success result before removing retry protection.
      // After unlink succeeds, only local assignments and immediate return run.
      const successResult: GeneratorResult = Object.freeze({
        ok: true,
        commitState,
        verificationSucceeded,
        durabilityConfirmed,
        lockCleanupSucceeded: true,
        temporaryCleanupSucceeded,
      });
      releaseDestinationLock(lock!);
      lock = undefined;
      lockCleanupSucceeded = true;
      return successResult;
    } else {
      // link(2) is the atomic create-if-absent commit. It fails with EEXIST
      // instead of replacing a destination created by a competing process.
      linkSync(temporaryPath, outputPath);
      // link(2) returning successfully is the irreversible create-if-absent
      // commit boundary. Every later failure is a committed recovery outcome.
      commitState = "COMMITTED_UNVERIFIED";
      const committed = lstatSync(outputPath);
      if (
        !committed.isFile() ||
        committed.isSymbolicLink() ||
        committed.dev !== written.dev ||
        committed.ino !== written.ino ||
        (committed.mode & 0o777) !== 0o600
      ) {
        generatorFailure();
      }
      const committedSecret = loadProductionWebhookSecretFile(outputPath);
      committedSecret.fill(0);
      verificationSucceeded = true;
      commitState = "COMMITTED_VERIFIED";
      unlinkSync(temporaryPath);
      temporaryExists = false;
      temporaryCleanupSucceeded = true;
      fsyncDirectory(canonicalDirectory);
      durabilityConfirmed = true;
      return Object.freeze({
        ok: true,
        commitState,
        verificationSucceeded,
        durabilityConfirmed,
        lockCleanupSucceeded,
        temporaryCleanupSucceeded,
      });
    }
  } catch {
    return resultForFailure({
      force,
      commitState,
      verificationSucceeded,
      durabilityConfirmed,
      lockCleanupSucceeded,
      temporaryCleanupSucceeded,
    });
  } finally {
    if (descriptor !== undefined) {
      try {
        closeSync(descriptor);
      } catch {
        // Cleanup must not replace the fixed safe failure.
      }
    }
    if (temporaryExists) {
      try {
        unlinkSync(temporaryPath);
      } catch {
        // Best effort cleanup of the exclusively created temporary file.
      }
    }
    if (lock) {
      if (commitState === "NOT_COMMITTED") {
        try {
          releaseDestinationLock(lock);
        } catch {
          // A failed pre-commit cleanup remains a fixed pre-commit failure.
        }
      } else {
        // Once rename has committed, the canonical lock becomes recovery
        // evidence and blocks blind retries until reviewed operator recovery.
        closeRetainedDestinationLock(lock);
      }
    }
  }
}

function main(): void {
  let command: GeneratorCommand;
  try {
    command = parseGeneratorArguments(process.argv.slice(2));
  } catch {
    writeFixedFailure("ARGUMENTS_INVALID", 2);
    return;
  }

  if (command.mode === "print") {
    try {
      writeCompletePrintPayload();
    } catch {
      writeFixedFailure("PRINT_DELIVERY_FAILED");
    }
    return;
  }

  const result = writeProtectedSecret(command.outputPath, command.force);
  if (!result.ok) {
    writeFixedFailure(result.outcomeCode ?? "PRE_COMMIT_FAILURE");
  }
}

try {
  main();
} catch {
  writeFixedFailure("PRE_COMMIT_FAILURE");
}
