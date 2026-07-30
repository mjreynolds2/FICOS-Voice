import {
  getRuntimeConfig,
  validateRuntimeConfig,
  type RuntimeConfig,
} from "@/lib/config/runtime-config";

export type ServerEnv = Pick<
  RuntimeConfig,
  | "DATABASE_URL"
  | "ENABLE_DEV_ACCESS_GATE"
  | "DEV_ACCESS_CODE"
  | "DEV_SESSION_SECRET"
  | "DEV_USER_EMAIL"
>;

function serverFields(config: RuntimeConfig): ServerEnv {
  return {
    DATABASE_URL: config.DATABASE_URL,
    ENABLE_DEV_ACCESS_GATE: config.ENABLE_DEV_ACCESS_GATE,
    DEV_ACCESS_CODE: config.DEV_ACCESS_CODE,
    DEV_SESSION_SECRET: config.DEV_SESSION_SECRET,
    DEV_USER_EMAIL: config.DEV_USER_EMAIL,
  };
}

export function getServerEnv(): ServerEnv {
  return serverFields(getRuntimeConfig());
}

export function validateServerEnv(
  input: Record<string, string | undefined>,
): ServerEnv {
  return serverFields(validateRuntimeConfig(input));
}
