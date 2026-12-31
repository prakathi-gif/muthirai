import { readFields } from "@muthirai/crypto";
import { schema } from "@muthirai/db";
import type { CollegeCertificate, CollegeKey, CollegeOverview, CsvRow } from "@muthirai/shared";
import { and, count, desc, eq, ilike, isNull, ne, or } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { listPeople } from "./admin.ts";
import { audit, readActivity } from "./audit.ts";
import { createSetupLink } from "./auth.ts";
import { fail, readId, readJson, requireStaff, type AppEnv, type Dependencies } from "./http.ts";
import { checkRows, issueCertificates, newCertificateSchema, parseCsv } from "./issue.ts";
import { replaceActiveKey } from "./keys.ts";

const { credentials, institutions, signingKeys, users } = schema;
const PAGE_SIZE = 50;

/**
 * For college staff. Every query is limited to the college from the login
 * session. The college is never taken from the request.
 */
export function collegeRoutes({ db, masterKey }: Dependencies) {
  const app = new Hono<AppEnv>();

  app.get("/", async (c) => {
    const { institutionId } = requireStaff(c);
    const [college] = await db.select().from(institutions).where(eq(institutions.id, institutionId));
    if (!college) throw fail(404, "College not found.");
    const [totals] = await db
      .select({ certificates: count(), revoked: count(credentials.revokedAt) })
      .from(credentials)
      .where(eq(credentials.institutionId, institutionId));
    const [people] = await db
      .select({ students: count() })
      .from(users)
      .where(and(eq(users.institutionId, institutionId), eq(users.role, "student")));
    return c.json({
      name: college.name,
      status: college.status,
      certificates: totals?.certificates ?? 0,
      revoked: totals?.revoked ?? 0,
      students: people?.students ?? 0,
    } satisfies CollegeOverview);
  });

  app.get("/certificates", async (c) => {
    const { institutionId } = requireStaff(c);
    const page = z.coerce.number().int().min(1).max(10_000).catch(1).parse(c.req.query("page"));
    const search = (c.req.query("search") ?? "").trim().slice(0, 100);
    const pattern = `%${search.replace(/[\\%_]/g, "\\$&")}%`;
    const rows = await db
      .select({ certificate: credentials, email: users.email })
      .from(credentials)
      .innerJoin(users, eq(users.id, credentials.studentId))
      .where(
        and(
          eq(credentials.institutionId, institutionId),
          search ? or(ilike(users.name, pattern), ilike(users.email, pattern)) : undefined,
        ),
      )
      .orderBy(desc(credentials.issuedAt), desc(credentials.id))
      .limit(PAGE_SIZE + 1)
      .offset((page - 1) * PAGE_SIZE);
    const certificates = await Promise.all(
      rows.slice(0, PAGE_SIZE).map(async ({ certificate, email }): Promise<CollegeCertificate> => ({
        id: certificate.id,
        email,
        fields: await readFields(certificate.sdJwt),
        issuedAt: certificate.issuedAt.toISOString(),
        revokedAt: certificate.revokedAt?.toISOString() ?? null,
        revocationReason: certificate.revocationReason,
      })),
    );
    return c.json({ certificates, hasMore: rows.length > PAGE_SIZE });
  });

  app.post("/certificates", async (c) => {
    const { user, institutionId } = requireStaff(c);
    const certificate = await readJson(c, newCertificateSchema);
    const [row] = await checkRows(db, institutionId, [{ line: 1, values: certificate }]);
    if (row?.errors.length) throw fail(409, `${row.errors.join(". ")}.`);
    const [id] = await issueCertificates(db, { ...user, institutionId }, [certificate], masterKey);
    return c.json({ id }, 201);
  });

  const csvSchema = z.object({ csv: z.string().max(1_000_000) });

  app.post("/certificates/check-csv", async (c) => {
    const { institutionId } = requireStaff(c);
    const { csv } = await readJson(c, csvSchema);
    const rows = await checkRows(db, institutionId, parseCsv(csv));
    return c.json({
      rows: rows.map(({ line, email, fields, errors }): CsvRow => ({ line, email, fields, errors })),
    });
  });

  app.post("/certificates/import-csv", async (c) => {
    const { user, institutionId } = requireStaff(c);
    const { csv } = await readJson(c, csvSchema);
    // Checked again, because the preview could be old or changed.
    const rows = await checkRows(db, institutionId, parseCsv(csv));
    const wrong = rows.filter((row) => row.errors.length > 0);
    if (wrong.length > 0) {
      throw fail(409, `Nothing was issued. Fix these lines first: ${wrong.map((r) => r.line).join(", ")}.`);
    }
    const ids = await issueCertificates(
      db,
      { ...user, institutionId },
      rows.flatMap((row) => row.certificate ?? []),
      masterKey,
    );
    return c.json({ issued: ids.length }, 201);
  });

  app.post("/certificates/:id/revoke", async (c) => {
    const { user, institutionId } = requireStaff(c);
    const { reason } = await readJson(c, z.object({ reason: z.string().trim().min(3).max(300) }));
    const [revoked] = await db
      .update(credentials)
      .set({ revokedAt: new Date(), revocationReason: reason })
      .where(
        and(
          eq(credentials.id, readId(c)),
          eq(credentials.institutionId, institutionId),
          isNull(credentials.revokedAt),
        ),
      )
      .returning({ id: credentials.id });
    if (!revoked) throw fail(404, "Certificate not found, or already revoked.");
    await audit(db, {
      action: "certificate.revoked",
      actorUserId: user.id,
      institutionId,
      credentialId: revoked.id,
    });
    return c.json({ ok: true });
  });

  app.get("/students", async (c) => {
    const { institutionId } = requireStaff(c);
    const people = await listPeople(db, "student", institutionId);
    return c.json({
      students: people.map(({ id, name, email, canLogIn }) => ({ id, name, email, canLogIn })),
    });
  });

  app.post("/students/:id/login-link", async (c) => {
    const { user, institutionId } = requireStaff(c);
    const [student] = await db
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          eq(users.id, readId(c)),
          eq(users.institutionId, institutionId),
          eq(users.role, "student"),
        ),
      );
    if (!student) throw fail(404, "Student not found.");
    const link = await createSetupLink(db, student.id);
    await audit(db, { action: "login.link_created", actorUserId: user.id, institutionId });
    return c.json(link);
  });

  app.get("/keys", async (c) => {
    const { institutionId } = requireStaff(c);
    const rows = await db
      .select({ key: signingKeys, certificates: count(credentials.id) })
      .from(signingKeys)
      .leftJoin(credentials, eq(credentials.signingKeyId, signingKeys.id))
      .where(eq(signingKeys.institutionId, institutionId))
      .groupBy(signingKeys.id)
      .orderBy(desc(signingKeys.createdAt));
    return c.json({
      keys: rows.map(({ key, certificates }): CollegeKey => ({
        id: key.id,
        status: key.status,
        createdAt: key.createdAt.toISOString(),
        certificates,
      })),
    });
  });

  app.post("/keys/replace", async (c) => {
    const { user, institutionId } = requireStaff(c);
    await db.transaction(async (tx) => {
      const [active] = await tx
        .select({ id: signingKeys.id })
        .from(signingKeys)
        .where(and(eq(signingKeys.institutionId, institutionId), eq(signingKeys.status, "active")))
        .for("update");
      if (!active) throw fail(409, "Your college has no active key yet.");
      await replaceActiveKey(tx, institutionId, masterKey);
      await audit(tx, { action: "key.replaced", actorUserId: user.id, institutionId });
    });
    return c.json({ ok: true });
  });

  app.post("/keys/:id/compromised", async (c) => {
    const { user, institutionId } = requireStaff(c);
    const keyId = readId(c);
    await db.transaction(async (tx) => {
      const [key] = await tx
        .select()
        .from(signingKeys)
        .where(
          and(
            eq(signingKeys.id, keyId),
            eq(signingKeys.institutionId, institutionId),
            ne(signingKeys.status, "compromised"),
          ),
        )
        .for("update");
      if (!key) throw fail(404, "Key not found, or already reported.");
      if (key.status === "active") await replaceActiveKey(tx, institutionId, masterKey);
      await tx
        .update(signingKeys)
        .set({ status: "compromised", compromisedAt: new Date() })
        .where(eq(signingKeys.id, key.id));
      await audit(tx, { action: "key.compromised", actorUserId: user.id, institutionId });
    });
    return c.json({ ok: true });
  });

  app.get("/activity", async (c) => {
    const { institutionId } = requireStaff(c);
    return c.json({ activity: await readActivity(db, institutionId) });
  });

  return app;
}
