import {
  closeSync,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
  statSync,
} from "node:fs";
import path from "node:path";
import {
  ConfigurationError,
  DatabaseOwnershipUnverifiableError,
} from "@/lib/commands/errors";
import { decodeProductionWebhookSecret } from "@/lib/config/runtime-config";

const UNSAFE_WRITE_BITS = 0o022;

function invalidSecretFile(): never {
  throw new ConfigurationError(
    "Production webhook secret-file validation failed.",
  );
}

function assertNoSymlinkComponents(resolvedPath: string): void {
  const parsed = path.parse(resolvedPath);
  let current = parsed.root;
  for (const component of resolvedPath
    .slice(parsed.root.length)
    .split(path.sep)
    .filter(Boolean)) {
    current = path.join(current, component);
    let entry;
    try {
      entry = lstatSync(current);
    } catch {
      invalidSecretFile();
    }
    if (entry.isSymbolicLink()) invalidSecretFile();
    if (current !== resolvedPath && !entry.isDirectory()) invalidSecretFile();
  }
}

function effectiveServiceUid(): number {
  if (typeof process.getuid !== "function") {
    throw new DatabaseOwnershipUnverifiableError();
  }
  let uid: unknown;
  try {
    uid = process.getuid();
  } catch {
    throw new DatabaseOwnershipUnverifiableError();
  }
  if (!Number.isSafeInteger(uid) || (uid as number) < 0) {
    throw new DatabaseOwnershipUnverifiableError();
  }
  return uid as number;
}

export function loadProductionWebhookSecretFile(filePath: string): Buffer {
  const resolvedPath = path.resolve(filePath);
  let encodedBytes: Buffer | undefined;
  let descriptor: number | undefined;
  try {
    assertNoSymlinkComponents(resolvedPath);
    const canonicalPath = realpathSync(resolvedPath);
    if (canonicalPath !== resolvedPath) invalidSecretFile();
    const file = statSync(canonicalPath, { bigint: true });
    const directory = statSync(path.dirname(canonicalPath), { bigint: true });
    const finalEntry = lstatSync(resolvedPath, { bigint: true });
    const uid = BigInt(effectiveServiceUid());
    if (
      !file.isFile() ||
      finalEntry.isSymbolicLink() ||
      file.uid !== uid ||
      directory.uid !== uid ||
      (file.mode & BigInt(UNSAFE_WRITE_BITS)) !== 0n ||
      (directory.mode & BigInt(UNSAFE_WRITE_BITS)) !== 0n
    ) {
      invalidSecretFile();
    }

    descriptor = openSync(canonicalPath, "r");
    const opened = fstatSync(descriptor, { bigint: true });
    if (
      opened.dev !== file.dev ||
      opened.ino !== file.ino ||
      !opened.isFile()
    ) {
      invalidSecretFile();
    }
    encodedBytes = readFileSync(descriptor);
    const length =
      encodedBytes.at(-1) === 0x0a
        ? encodedBytes.length - 1
        : encodedBytes.length;
    if (
      length !== 43 ||
      encodedBytes.length > 44 ||
      encodedBytes.subarray(0, length).includes(0x0a) ||
      encodedBytes.subarray(0, length).includes(0x0d)
    ) {
      invalidSecretFile();
    }
    return decodeProductionWebhookSecret(
      encodedBytes.subarray(0, length).toString("ascii"),
    );
  } catch (error) {
    if (
      error instanceof ConfigurationError &&
      error.message === "Production webhook secret material is invalid."
    ) {
      invalidSecretFile();
    }
    if (
      error instanceof ConfigurationError ||
      error instanceof DatabaseOwnershipUnverifiableError
    ) {
      throw error;
    }
    return invalidSecretFile();
  } finally {
    encodedBytes?.fill(0);
    if (descriptor !== undefined) {
      try {
        closeSync(descriptor);
      } catch {
        // Descriptor cleanup must not replace the validated result or expose data.
      }
    }
  }
}
