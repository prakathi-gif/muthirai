import { parseMasterKey } from "@muthirai/crypto";
import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.url({
    protocol: /^postgres(ql)?$/,
    error: "must be a postgresql:// connection string",
  }),
  MASTER_KEY: z
    .string("is missing")
    .refine((value) => Buffer.from(value, "base64").length === 32, "must be 32 bytes in base64")
    .transform(parseMasterKey),
  // The website's address. Passkeys only work on this exact address.
  WEB_ORIGIN: z
    .url("must be an address like https://example.com")
    .default("http://localhost:3000")
    .transform((value) => new URL(value).origin),
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  // How many proxies we run in front of the API. Zero means none.
  TRUSTED_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
});

/** Checks the settings. The error names each bad setting but never its value. */
export function readEnv(source: Record<string, string | undefined>) {
  const result = envSchema.safeParse(source);
  if (result.success) return result.data;

  const problems = result.error.issues.map((i) => `- ${i.path.join(".")}: ${i.message}`);
  throw new Error(`Check your .env file (see .env.example):\n${problems.join("\n")}`);
}
