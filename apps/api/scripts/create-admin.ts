// Creates the platform admin, or a new login link if the admin lost their device.
// Run:  pnpm create-admin you@example.com "Your Name"
import { createDatabase, schema } from "@muthirai/db";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { createSetupLink } from "../src/auth.ts";
import { readEnv } from "../src/env.ts";

const input = z.tuple([z.email(), z.string().min(2)]).safeParse(process.argv.slice(2));
if (!input.success) {
  console.error('Use it like this:  pnpm create-admin you@example.com "Your Name"');
  process.exit(1);
}
const [email, name] = input.data;
const env = readEnv(process.env);
const { db, close } = createDatabase(env.DATABASE_URL);
const { users } = schema;

try {
  const [existing] = await db
    .select()
    .from(users)
    .where(sql`lower(${users.email}) = ${email.toLowerCase()}`);
  if (existing && existing.role !== "platform_admin") {
    throw new Error("This email already belongs to a college account.");
  }
  const [admin] = existing
    ? [existing]
    : await db.insert(users).values({ email, name, role: "platform_admin" }).returning();
  if (!admin) throw new Error("The admin was not created.");

  const link = await createSetupLink(db, admin.id);
  console.log(`Open this once, within 7 days, to create the passkey:\n${env.WEB_ORIGIN}${link.path}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await close();
}
