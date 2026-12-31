// Measures speed and accuracy on the real database, then undoes everything.
// Run:  pnpm measure
import { randomBytes, randomUUID } from "node:crypto";
import { checkSeal } from "@muthirai/crypto";
import { createDatabase, schema } from "@muthirai/db";
import type { FieldName } from "@muthirai/shared";
import { eq } from "drizzle-orm";
import { readEnv } from "../src/env.ts";
import type { Db, SessionUser } from "../src/http.ts";
import { issueCertificates } from "../src/issue.ts";
import { replaceActiveKey } from "../src/keys.ts";
import { createToken, DAY, fromNow } from "../src/tokens.ts";
import { verifyShareLink } from "../src/verify.ts";

const SAMPLES = 100;
const { credentials, institutions, shareLinks, signingKeys, users } = schema;
const env = readEnv(process.env);
const { db, close } = createDatabase(env.DATABASE_URL);

const percentile = (times: number[], p: number) =>
  times.toSorted((a, b) => a - b)[Math.ceil(times.length * p) - 1] ?? 0;
const summary = (times: number[]) =>
  `median ${percentile(times, 0.5).toFixed(1)} ms, p95 ${percentile(times, 0.95).toFixed(1)} ms`;

async function timed<T>(work: () => Promise<T>) {
  const start = performance.now();
  const value = await work();
  return { value, ms: performance.now() - start };
}

/** Changes the marks by one, as a forger would. */
const changeMarks = (sdJwt: string) =>
  sdJwt
    .split("~")
    .map((part, index) => {
      if (index === 0 || !part) return part;
      const [salt, name, value] = JSON.parse(Buffer.from(part, "base64url").toString());
      const edited = [salt, name, name === "marks" ? value + 1 : value];
      return Buffer.from(JSON.stringify(edited)).toString("base64url");
    })
    .join("~");

async function measure(tx: Db) {
  const masterKey = randomBytes(32);
  const institutionId = randomUUID();
  await tx
    .insert(institutions)
    .values({ id: institutionId, name: `Measure ${institutionId}`, status: "approved" });
  const [staff] = await tx
    .insert(users)
    .values({
      institutionId,
      role: "college_staff",
      name: "Measure",
      email: `${institutionId}@example.test`,
    })
    .returning();
  if (!staff) throw new Error("Staff was not created");
  await replaceActiveKey(tx, institutionId, masterKey);
  const actor: SessionUser & { institutionId: string } = {
    ...staff,
    institutionId,
    collegeName: null,
  };

  const batch = Array.from({ length: 1000 }, (_, i) => ({
    email: `s${i}-${institutionId}@example.test`,
    studentName: `Student ${i}`,
    registerNumber: `M-${i}`,
    degree: "B.E.",
    branch: "Computer Science",
    graduationYear: 2026,
    marks: 40 + (i % 60),
  }));
  const issued = await timed(() => issueCertificates(tx, actor, batch, masterKey));
  console.log(`Issued 1,000 certificates in ${(issued.ms / 1000).toFixed(1)} seconds`);

  const shared: FieldName[] = ["studentName", "degree", "marks"];
  const links = issued.value
    .slice(0, SAMPLES)
    .map((credentialId) => ({ credentialId, ...createToken() }));
  await tx.insert(shareLinks).values(
    links.map(({ credentialId, tokenHash }) => ({
      credentialId,
      tokenHash,
      disclosedFields: shared,
      expiresAt: fromNow(DAY),
    })),
  );

  const full: number[] = [];
  let wronglyRejected = 0;
  for (const { token } of links) {
    const { value, ms } = await timed(() => verifyShareLink(tx, token));
    full.push(ms);
    if (value.result !== "valid") wronglyRejected += 1;
  }
  console.log(`Genuine certificates wrongly rejected: ${wronglyRejected} of ${SAMPLES}`);
  console.log(`Full check, with the cloud database: ${summary(full)}`);

  const rows = await tx
    .select({ certificate: credentials, key: signingKeys })
    .from(credentials)
    .innerJoin(signingKeys, eq(signingKeys.id, credentials.signingKeyId))
    .where(eq(credentials.institutionId, institutionId))
    .limit(SAMPLES);
  const sealOnly: number[] = [];
  let caught = 0;
  for (const { certificate, key } of rows) {
    const expected = {
      certificateId: certificate.id,
      issuerId: institutionId,
      keyId: key.id,
      publicKeys: key,
    };
    sealOnly.push((await timed(() => checkSeal(certificate, expected))).ms);
    const forged = { ...certificate, sdJwt: changeMarks(certificate.sdJwt) };
    if ((await checkSeal(forged, expected)).result !== "valid") caught += 1;
  }
  console.log(`Seal check only, without the database: ${summary(sealOnly)}`);
  console.log(`Tampered certificates caught: ${caught} of ${rows.length}`);
}

const undo = new Error("undo");
await db
  .transaction(async (tx) => {
    await measure(tx);
    throw undo;
  })
  .catch((error: unknown) => {
    if (error === undo) return;
    const cause = error instanceof Error ? (error.cause ?? error) : error;
    console.error("Measuring failed:", cause instanceof Error ? cause.message : cause);
    process.exitCode = 1;
  });
await close();
