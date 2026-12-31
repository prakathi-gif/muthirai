// Creates sample certificates that show all five results. Run it again to start
// over: it deletes and rebuilds only the two sample colleges below.
// Run:  pnpm seed
import { createDatabase, schema } from "@muthirai/db";
import type { FieldName } from "@muthirai/shared";
import { eq, inArray } from "drizzle-orm";
import { readEnv } from "../src/env.ts";
import type { Db, SessionUser } from "../src/http.ts";
import { issueCertificates } from "../src/issue.ts";
import { replaceActiveKey } from "../src/keys.ts";
import { createToken, DAY, fromNow } from "../src/tokens.ts";

const SAMPLE_COLLEGE = "Sample College of Engineering";
const SUSPENDED_COLLEGE = "Sample College (not approved)";

const env = readEnv(process.env);
const { db, close } = createDatabase(env.DATABASE_URL);
const { auditLogs, credentials, institutions, shareLinks, signingKeys, users } = schema;

async function removeOldSamples(tx: Db) {
  const old = await tx
    .select({ id: institutions.id })
    .from(institutions)
    .where(inArray(institutions.name, [SAMPLE_COLLEGE, SUSPENDED_COLLEGE]));
  const ids = old.map((college) => college.id);
  if (ids.length === 0) return;
  const certificates = tx
    .select({ id: credentials.id })
    .from(credentials)
    .where(inArray(credentials.institutionId, ids));
  await tx.delete(auditLogs).where(inArray(auditLogs.institutionId, ids));
  await tx.delete(shareLinks).where(inArray(shareLinks.credentialId, certificates));
  await tx.delete(credentials).where(inArray(credentials.institutionId, ids));
  await tx.delete(signingKeys).where(inArray(signingKeys.institutionId, ids));
  await tx.delete(users).where(inArray(users.institutionId, ids));
  await tx.delete(institutions).where(inArray(institutions.id, ids));
}

async function createCollege(tx: Db, name: string, slug: string) {
  const [college] = await tx
    .insert(institutions)
    .values({ name, status: "approved", approvedAt: new Date() })
    .returning();
  if (!college) throw new Error("College was not created");
  const [staff] = await tx
    .insert(users)
    .values({
      institutionId: college.id,
      role: "college_staff",
      name: "Sample Staff",
      email: `staff@${slug}.example.com`,
    })
    .returning();
  if (!staff) throw new Error("Staff was not created");
  await replaceActiveKey(tx, college.id, env.MASTER_KEY);
  const actor: SessionUser & { institutionId: string } = {
    ...staff,
    institutionId: college.id,
    collegeName: name,
  };
  return { id: college.id, slug, actor };
}

type College = Awaited<ReturnType<typeof createCollege>>;

async function issueAndShare(
  tx: Db,
  college: College,
  student: { name: string; number: string; marks: number },
  fields: FieldName[],
  expiresAt = fromNow(365 * DAY),
) {
  const [id = ""] = await issueCertificates(
    tx,
    college.actor,
    [
      {
        email: `${student.name.toLowerCase()}@${college.slug}.example.com`,
        studentName: student.name,
        registerNumber: student.number,
        degree: "B.E.",
        branch: "Computer Science",
        graduationYear: 2026,
        marks: student.marks,
      },
    ],
    env.MASTER_KEY,
  );
  const { token, tokenHash } = createToken();
  await tx
    .insert(shareLinks)
    .values({ credentialId: id, tokenHash, disclosedFields: fields, expiresAt });
  return { id, url: `${env.WEB_ORIGIN}/verify#${token}` };
}

try {
  const links = await db.transaction(async (tx) => {
    await removeOldSamples(tx);
    const college = await createCollege(tx, SAMPLE_COLLEGE, "sample-college");
    const unapproved = await createCollege(tx, SUSPENDED_COLLEGE, "not-approved");
    const shown: FieldName[] = ["studentName", "degree", "branch", "graduationYear"];

    const valid = await issueAndShare(tx, college, { name: "Priya", number: "S-001", marks: 72 }, shown);

    const tampered = await issueAndShare(
      tx,
      college,
      { name: "Arjun", number: "S-002", marks: 72 },
      [...shown, "marks"],
    );
    // Someone with database access changes 72 to 92.
    const [row] = await tx.select().from(credentials).where(eq(credentials.id, tampered.id));
    const sdJwt = row?.sdJwt
      .split("~")
      .map((part, index) => {
        if (index === 0 || !part) return part;
        const [salt, name, value] = JSON.parse(Buffer.from(part, "base64url").toString());
        const edited = [salt, name, name === "marks" ? 92 : value];
        return Buffer.from(JSON.stringify(edited)).toString("base64url");
      })
      .join("~");
    await tx.update(credentials).set({ sdJwt }).where(eq(credentials.id, tampered.id));

    const revoked = await issueAndShare(tx, college, { name: "Meena", number: "S-003", marks: 64 }, shown);
    await tx
      .update(credentials)
      .set({ revokedAt: new Date(), revocationReason: "Sample: issued by mistake" })
      .where(eq(credentials.id, revoked.id));

    const expired = await issueAndShare(
      tx,
      college,
      { name: "Karthik", number: "S-004", marks: 81 },
      shown,
      fromNow(-DAY),
    );

    const unknown = await issueAndShare(
      tx,
      unapproved,
      { name: "Divya", number: "S-005", marks: 77 },
      shown,
    );
    await tx
      .update(institutions)
      .set({ status: "suspended" })
      .where(eq(institutions.id, unapproved.id));

    return {
      VALID: valid.url,
      TAMPERED: tampered.url,
      REVOKED: revoked.url,
      "EXPIRED LINK": expired.url,
      "UNKNOWN ISSUER": unknown.url,
    };
  });
  for (const [result, url] of Object.entries(links)) console.log(`${result.padEnd(16)}${url}`);
} catch (error) {
  // Drizzle's own message can contain query values, so show only the cause.
  const cause = error instanceof Error ? (error.cause ?? error) : error;
  console.error("Seeding failed:", cause instanceof Error ? cause.message : cause);
  process.exitCode = 1;
} finally {
  await close();
}
