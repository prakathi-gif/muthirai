import { randomBytes, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { createDatabase, schema } from "../src/index.ts";

const envFile = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(envFile)) loadEnvFile(envFile);
const url = process.env.DATABASE_URL;

const { institutions, users, signingKeys, credentials } = schema;

// These need the real database, so they are skipped until .env is set up.
// Everything happens in a transaction that is always undone.
// The long timeout gives a sleeping Neon database time to wake up.
describe.skipIf(!url)("database rules", { timeout: 20_000 }, () => {
  const database = createDatabase(url ?? "");
  afterAll(() => database.close());

  type Transaction = Parameters<Parameters<typeof database.db.transaction>[0]>[0];
  const undo = new Error("undo");
  const inUndoneTransaction = (work: (tx: Transaction) => Promise<void>) =>
    database.db
      .transaction(async (tx) => {
        await work(tx);
        throw undo;
      })
      .catch((error: unknown) => {
        if (error !== undo) throw error;
      });

  const addCollege = async (tx: Transaction) => {
    const institutionId = randomUUID();
    const studentId = randomUUID();
    const signingKeyId = randomUUID();
    await tx.insert(institutions).values({ id: institutionId, name: `Test ${institutionId}` });
    await tx.insert(users).values({
      id: studentId,
      institutionId,
      role: "student",
      email: `${studentId}@example.test`,
      name: "Test Student",
    });
    const fake = randomBytes(8);
    await tx.insert(signingKeys).values({
      id: signingKeyId,
      institutionId,
      ed25519PublicKey: fake,
      ed25519PrivateKeyEncrypted: fake,
      mlDsaPublicKey: fake,
      mlDsaPrivateKeyEncrypted: fake,
    });
    return { institutionId, studentId, signingKeyId };
  };

  const certificate = { sdJwt: "test", mlDsaSignature: randomBytes(8) };
  const brokenRule = (constraint: string) => ({ cause: { constraint } });

  it("accepts a certificate when college, student and key match", () =>
    inUndoneTransaction(async (tx) => {
      const college = await addCollege(tx);
      const rows = await tx.insert(credentials).values({ ...college, ...certificate }).returning();
      expect(rows).toHaveLength(1);
      expect(rows[0]?.mlDsaSignature).toEqual(certificate.mlDsaSignature);
    }));

  it("rejects a certificate for another college's student", () =>
    inUndoneTransaction(async (tx) => {
      const a = await addCollege(tx);
      const b = await addCollege(tx);
      await expect(
        tx.transaction((inner) =>
          inner.insert(credentials).values({ ...a, studentId: b.studentId, ...certificate }),
        ),
      ).rejects.toMatchObject(brokenRule("credentials_student_same_institution_fk"));
    }));

  it("rejects a certificate signed with another college's key", () =>
    inUndoneTransaction(async (tx) => {
      const a = await addCollege(tx);
      const b = await addCollege(tx);
      await expect(
        tx.transaction((inner) =>
          inner.insert(credentials).values({ ...a, signingKeyId: b.signingKeyId, ...certificate }),
        ),
      ).rejects.toMatchObject(brokenRule("credentials_key_same_institution_fk"));
    }));

  it("rejects a student without a college", () =>
    inUndoneTransaction(async (tx) => {
      await expect(
        tx.transaction((inner) =>
          inner.insert(users).values({
            role: "student",
            email: `${randomUUID()}@example.test`,
            name: "Test Student",
          }),
        ),
      ).rejects.toMatchObject(brokenRule("users_role_institution_check"));
    }));
});
