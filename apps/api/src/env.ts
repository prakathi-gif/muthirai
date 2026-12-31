import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.url({
    protocol: /^postgres(ql)?$/,
    error: "must be a postgresql:// connection string",
  }),
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
});

/** Checks the settings. The error names each bad setting but never its value. */
export function readEnv(source: Record<string, string | undefined>) {
  const result = envSchema.safeParse(source);
  if (result.success) return result.data;

  const problems = result.error.issues.map((i) => `- ${i.path.join(".")}: ${i.message}`);
  throw new Error(`Check your .env file (see .env.example):\n${problems.join("\n")}`);
}
