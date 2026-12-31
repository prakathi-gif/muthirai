import { readFields } from "@muthirai/crypto";
import { schema } from "@muthirai/db";
import {
  fieldNameSchema,
  type FieldName,
  type SecretLink,
  type StudentCertificate,
} from "@muthirai/shared";
import { and, desc, eq, gt, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { audit } from "./audit.ts";
import { fail, readId, readJson, requireUser, type AppEnv, type Dependencies } from "./http.ts";
import { createToken, DAY, fromNow } from "./tokens.ts";

const { credentials, institutions, shareLinks } = schema;

/** For students. Every query is limited to their own certificates. */
export function studentRoutes({ db }: Dependencies) {
  const app = new Hono<AppEnv>();

  app.get("/certificates", async (c) => {
    const user = requireUser(c, "student");
    const rows = await db
      .select({ certificate: credentials, collegeName: institutions.name })
      .from(credentials)
      .innerJoin(institutions, eq(institutions.id, credentials.institutionId))
      .where(eq(credentials.studentId, user.id))
      .orderBy(desc(credentials.issuedAt));
    const ids = rows.map((row) => row.certificate.id);
    const links = ids.length
      ? await db
          .select()
          .from(shareLinks)
          .where(and(inArray(shareLinks.credentialId, ids), gt(shareLinks.expiresAt, new Date())))
          .orderBy(desc(shareLinks.createdAt))
      : [];
    const certificates = await Promise.all(
      rows.map(async ({ certificate, collegeName }): Promise<StudentCertificate> => ({
        id: certificate.id,
        collegeName,
        fields: await readFields(certificate.sdJwt),
        issuedAt: certificate.issuedAt.toISOString(),
        revokedAt: certificate.revokedAt?.toISOString() ?? null,
        links: links
          .filter((link) => link.credentialId === certificate.id)
          .map((link) => ({
            id: link.id,
            fields: link.disclosedFields as FieldName[],
            expiresAt: link.expiresAt.toISOString(),
          })),
      })),
    );
    return c.json({ certificates });
  });

  app.post("/certificates/:id/links", async (c) => {
    const user = requireUser(c, "student");
    const { fields, days } = await readJson(
      c,
      z.object({
        fields: z.array(fieldNameSchema).min(1, "Choose at least one detail to share"),
        days: z.number().int().min(1).max(365),
      }),
    );
    const [certificate] = await db
      .select()
      .from(credentials)
      .where(and(eq(credentials.id, readId(c)), eq(credentials.studentId, user.id)));
    if (!certificate) throw fail(404, "Certificate not found.");

    const { token, tokenHash } = createToken();
    const expiresAt = fromNow(days * DAY);
    await db.insert(shareLinks).values({
      credentialId: certificate.id,
      tokenHash,
      disclosedFields: [...new Set(fields)],
      expiresAt,
    });
    await audit(db, {
      action: "share_link.created",
      actorUserId: user.id,
      institutionId: certificate.institutionId,
      credentialId: certificate.id,
    });
    return c.json(
      { path: `/verify#${token}`, expiresAt: expiresAt.toISOString() } satisfies SecretLink,
      201,
    );
  });

  app.post("/links/:id/cancel", async (c) => {
    const user = requireUser(c, "student");
    const [link] = await db
      .select({ id: shareLinks.id, certificate: credentials })
      .from(shareLinks)
      .innerJoin(credentials, eq(credentials.id, shareLinks.credentialId))
      .where(and(eq(shareLinks.id, readId(c)), eq(credentials.studentId, user.id)));
    if (!link) throw fail(404, "Link not found.");
    await db.update(shareLinks).set({ expiresAt: new Date() }).where(eq(shareLinks.id, link.id));
    await audit(db, {
      action: "share_link.cancelled",
      actorUserId: user.id,
      institutionId: link.certificate.institutionId,
      credentialId: link.certificate.id,
    });
    return c.json({ ok: true });
  });

  return app;
}
