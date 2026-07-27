import { z } from "zod";

const serverEnvSchema = z.object({
  DATABASE_URL: z.string().min(1),
  ENABLE_DEV_ACCESS_GATE: z
    .enum(["true", "false"])
    .transform((value) => value === "true"),
  DEV_ACCESS_CODE: z.string().min(8),
  DEV_SESSION_SECRET: z.string().min(32),
  DEV_USER_EMAIL: z.email(),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cachedEnv: ServerEnv | undefined;

export function getServerEnv(): ServerEnv {
  cachedEnv ??= serverEnvSchema.parse(process.env);
  return cachedEnv;
}

export function validateServerEnv(
  input: Record<string, string | undefined>,
): ServerEnv {
  return serverEnvSchema.parse(input);
}
