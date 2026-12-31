import { randomUUID } from "node:crypto";
import { openSigningKeys, readFields, sealCertificate } from "@muthirai/crypto";
import { schema } from "@muthirai/db";
import {
  certificateFieldsSchema,
  fieldLabels,
  fieldNames,
  type CertificateFields,
  type CsvRow,
  type FieldName,
} from "@muthirai/shared";
import { parse } from "csv-parse/sync";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { fail, type Db, type SessionUser } from "./http.ts";

const { auditLogs, credentials, institutions, signingKeys, users } = schema;

export const MAX_ROWS = 1000;
const columns = ["email", ...fieldNames] as const;

export const newCertificateSchema = certificateFieldsSchema.extend({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email("is not a valid email address").max(200)),
});
export type NewCertificate = z.output<typeof newCertificateSchema>;

/** Turns CSV text into rows. The first line must hold the column names. */
export function parseCsv(csv: string): { line: number; values: Record<string, string> }[] {
  let records: { info: { lines: number }; record: Record<string, string> }[];
  try {
    records = parse(csv, { columns: true, info: true, bom: true, trim: true, skip_empty_lines: true });
  } catch {
    throw fail(400, "This is not a valid CSV file. Check for a missing comma or quote mark.");
  }
  if (records.length === 0) throw fail(400, "The file has no certificates in it.");
  if (records.length > MAX_ROWS) throw fail(400, `Use at most ${MAX_ROWS} rows in one file.`);
  const missing = columns.filter((name) => !(name in (records[0]?.record ?? {})));
  if (missing.length > 0) throw fail(400, `Missing columns: ${missing.join(", ")}.`);
  return records.map(({ info, record }) => ({ line: info.lines, values: record }));
}

type CheckedRow = CsvRow & { certificate?: NewCertificate };

/** Checks every row and explains each problem. Nothing is saved. */
export async function checkRows(
  db: Db,
  institutionId: string,
  rows: { line: number; values: Record<string, unknown> }[],
): Promise<CheckedRow[]> {
  const checked = rows.map(({ line, values }): CheckedRow => {
    const result = newCertificateSchema.safeParse(values);
    const row = {
      line,
      email: String(values.email ?? ""),
      fields: Object.fromEntries(fieldNames.map((name) => [name, String(values[name] ?? "")])),
    };
    if (result.success) return { ...row, errors: [], certificate: result.data };
    const errors = result.error.issues.map(({ path, message }) => {
      const name = path[0] as FieldName | "email";
      return `${name === "email" ? "Email" : fieldLabels[name]} ${message}`;
    });
    return { ...row, errors };
  });

  const emails = [...new Set(checked.flatMap((row) => row.certificate?.email ?? []))];
  if (emails.length === 0) return checked;
  const people = await db
    .select()
    .from(users)
    .where(inArray(sql`lower(${users.email})`, emails));
  const notOurStudent = new Set(
    people
      .filter((p) => p.role !== "student" || p.institutionId !== institutionId)
      .map((p) => p.email.toLowerCase()),
  );

  // The same degree twice for one student is almost always a mistake.
  const degreeKey = (email: string, degree: string) => `${email}\n${degree.toLowerCase()}`;
  const seen = new Set<string>();
  const existing = await db
    .select({ email: users.email, sdJwt: credentials.sdJwt })
    .from(credentials)
    .innerJoin(users, eq(users.id, credentials.studentId))
    .where(
      and(
        eq(credentials.institutionId, institutionId),
        isNull(credentials.revokedAt),
        inArray(sql`lower(${users.email})`, emails),
      ),
    );
  for (const { email, sdJwt } of existing) {
    seen.add(degreeKey(email.toLowerCase(), (await readFields(sdJwt)).degree));
  }

  for (const row of checked) {
    if (!row.certificate) continue;
    const { email, degree } = row.certificate;
    if (notOurStudent.has(email)) {
      row.errors.push("Email cannot be used here. It belongs to another account");
    }
    const key = degreeKey(email, degree);
    if (seen.has(key)) row.errors.push("Student already has a certificate for this degree");
    seen.add(key);
  }
  return checked;
}

/** Seals and saves certificates. Either all of them are saved, or none. */
export async function issueCertificates(
  db: Db,
  staff: SessionUser & { institutionId: string },
  certificates: NewCertificate[],
  masterKey: Buffer,
): Promise<string[]> {
  const { institutionId } = staff;
  return db.transaction(async (tx) => {
    // "share" holds the key row, so it cannot be reported stolen halfway through.
    const [issuer] = await tx
      .select({ key: signingKeys })
      .from(signingKeys)
      .innerJoin(institutions, eq(institutions.id, signingKeys.institutionId))
      .where(
        and(
          eq(institutions.id, institutionId),
          eq(institutions.status, "approved"),
          eq(signingKeys.status, "active"),
        ),
      )
      .for("share");
    if (!issuer) throw fail(403, "Your college must be approved before it can issue certificates.");

    const emails = [...new Set(certificates.map((item) => item.email))];
    const findStudents = () =>
      tx
        .select({ id: users.id, email: users.email })
        .from(users)
        .where(
          and(
            eq(users.institutionId, institutionId),
            eq(users.role, "student"),
            inArray(sql`lower(${users.email})`, emails),
          ),
        );
    const known = new Set((await findStudents()).map((s) => s.email.toLowerCase()));
    const newStudents = new Map(
      certificates
        .filter((item) => !known.has(item.email))
        .map(({ email, studentName }) => [
          email,
          { email, name: studentName, role: "student" as const, institutionId },
        ]),
    );
    if (newStudents.size > 0) await tx.insert(users).values([...newStudents.values()]);
    const studentIds = new Map((await findStudents()).map((s) => [s.email.toLowerCase(), s.id]));

    const signing = openSigningKeys(issuer.key.id, issuer.key, masterKey);
    const rows = await Promise.all(
      certificates.map(async ({ email, ...fields }) => {
        const id = randomUUID();
        const studentId = studentIds.get(email);
        if (!studentId) throw fail(409, `Could not create an account for ${email}.`);
        const sealed = await sealCertificate(
          { certificateId: id, issuerId: institutionId, fields: fields satisfies CertificateFields },
          signing,
        );
        return { id, institutionId, studentId, signingKeyId: issuer.key.id, ...sealed };
      }),
    );
    for (let start = 0; start < rows.length; start += 250) {
      const part = rows.slice(start, start + 250);
      await tx.insert(credentials).values(part);
      await tx.insert(auditLogs).values(
        part.map((row) => ({
          action: "certificate.issued",
          actorUserId: staff.id,
          institutionId,
          credentialId: row.id,
        })),
      );
    }
    return rows.map((row) => row.id);
  });
}
