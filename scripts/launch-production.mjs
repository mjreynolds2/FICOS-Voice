import { spawn } from "node:child_process";
import { writeSync } from "node:fs";
import { fileURLToPath } from "node:url";

const LAUNCH_FAILURE = "FICOS_PRODUCTION_LAUNCH_FAILED\n";
const projectRoot = fileURLToPath(new URL("..", import.meta.url));
const entryPoint = fileURLToPath(
  new URL("./start-production.ts", import.meta.url),
);
const childEnvironment = { ...process.env };

delete childEnvironment.NODE_OPTIONS;
delete childEnvironment.NODE_PATH;
delete childEnvironment.npm_config_node_options;

function ignoreStreamFailure() {
  // Output failures must never replace the production process result.
}

process.stdout.on("error", ignoreStreamFailure);
process.stderr.on("error", ignoreStreamFailure);

let launchFailed = false;

function failLaunch() {
  process.exitCode = 1;
  if (launchFailed) return;
  launchFailed = true;
  try {
    writeSync(2, LAUNCH_FAILURE);
  } catch {
    // Closed stderr terminates quietly with the already-applied failure status.
  }
}

let child;
let pendingSignal;
let settled = false;

function forwardSignal(signal) {
  if (settled) return;
  if (!child) {
    pendingSignal = signal;
    return;
  }
  try {
    if (!child.kill(signal)) failLaunch();
  } catch {
    failLaunch();
  }
}

const signalHandlers = {
  SIGINT: () => forwardSignal("SIGINT"),
  SIGTERM: () => forwardSignal("SIGTERM"),
};

process.on("SIGINT", signalHandlers.SIGINT);
process.on("SIGTERM", signalHandlers.SIGTERM);

try {
  child = spawn(process.execPath, ["--import", "tsx", entryPoint], {
    cwd: projectRoot,
    env: childEnvironment,
    shell: false,
    stdio: "inherit",
  });
} catch {
  settled = true;
  failLaunch();
}

if (child) {
  child.once("error", () => {
    settled = true;
    failLaunch();
  });
  child.once("exit", (code, signal) => {
    settled = true;
    process.off("SIGINT", signalHandlers.SIGINT);
    process.off("SIGTERM", signalHandlers.SIGTERM);
    if (launchFailed) {
      process.exitCode = 1;
      return;
    }
    if (code !== null) {
      process.exitCode = code;
      return;
    }
    if (signal) {
      try {
        process.kill(process.pid, signal);
      } catch {
        failLaunch();
      }
      return;
    }
    failLaunch();
  });
  if (pendingSignal) forwardSignal(pendingSignal);
}
