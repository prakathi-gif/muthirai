import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { defineConfig } from "drizzle-kit";

const envFile = "../../.env";
if (existsSync(envFile)) loadEnvFile(envFile);

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema.ts",
  out: "./drizzle",
  casing: "snake_case", // institutionId in code, institution_id in the database
  // Neon recommends a direct (not pooled) connection for migrations.
  // "generate" does not need a database, so an empty value is fine there.
  dbCredentials: { url: process.env.DATABASE_URL_UNPOOLED ?? "" },
});
