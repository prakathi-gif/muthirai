import { schema } from "@muthirai/db";
import type { AdminCollege } from "@muthirai/shared";
import { and, asc, count, eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { audit, readActivity } from "./audit.ts";
import { createSetupLink } from "./auth.ts";
import { fail, readId, readJson, requireUser, type AppEnv, type Db, type Dependencies } from "./http.ts";
import { replaceActiveKey } from "./keys.ts";

const { credentials, institutions, passkeys, signingKeys, users } = schema;

/** People with one role, and whether they have created a passkey yet. */
export async function listPeople(db: Db, role: "college_staff" | "student", institutionId?: string) {
  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      institutionId: users.institutionId,
      passkeys: count(passkeys.id),
    })
    .from(users)
    .leftJoin(passkeys, eq(passkeys.userId, users.id))
    .where(
      and(eq(users.role, role), institutionId ? eq(users.institutionId, institutionId) : undefined),
    )
    .groupBy(users.id)
    .orderBy(asc(users.name))
    .limit(2000);
  return rows.map(({ passkeys, ...person }) => ({ ...person, canLogIn: passkeys > 0 }));
}

/** For the platform admin, who decides which colleges are genuine. */
export function adminRoutes({ db, masterKey }: Dependencies) {
  const app = new Hono<AppEnv>();

  app.get("/colleges", async (c) => {
    requireUser(c, "platform_admin");
    const colleges = await db
      .select({ college: institutions, certificates: count(credentials.id) })
      .from(institutions)
      .leftJoin(credentials, eq(credentials.institutionId, institutions.id))
      .groupBy(institutions.id)
      .orderBy(asc(institutions.createdAt));
    const staff = await listPeople(db, "college_staff");
    return c.json({
      colleges: colleges.map(({ college, certificates }): AdminCollege => ({
        id: college.id,
        name: college.name,
        status: college.status,
        createdAt: college.createdAt.toISOString(),
        certificates,
        staff: staff
          .filter((person) => person.institutionId === college.id)
          .map(({ id, name, email, canLogIn }) => ({ id, name, email, canLogIn })),
      })),
    });
  });

  app.post("/colleges/:id/status", async (c) => {
    const user = requireUser(c, "platform_admin");
    const institutionId = readId(c);
    const { status } = await readJson(c, z.object({ status: z.enum(["approved", "suspended"]) }));

    await db.transaction(async (tx) => {
      const [college] = await tx
        .update(institutions)
        .set({ status, ...(status === "approved" && { approvedAt: new Date() }) })
        .where(eq(institutions.id, institutionId))
        .returning();
      if (!college) throw fail(404, "College not found.");

      if (status === "approved") {
        const [active] = await tx
          .select({ id: signingKeys.id })
          .from(signingKeys)
          .where(and(eq(signingKeys.institutionId, college.id), eq(signingKeys.status, "active")));
        if (!active) await replaceActiveKey(tx, college.id, masterKey);
      }
      await audit(tx, { action: `college.${status}`, actorUserId: user.id, institutionId });
    });
    return c.json({ ok: true });
  });

  // For staff who lost their device. The admin checks who they are first.
  app.post("/staff/:id/login-link", async (c) => {
    const user = requireUser(c, "platform_admin");
    const [person] = await db
      .select()
      .from(users)
      .where(and(eq(users.id, readId(c)), eq(users.role, "college_staff")));
    if (!person) throw fail(404, "Staff member not found.");
    const link = await createSetupLink(db, person.id);
    await audit(db, {
      action: "login.link_created",
      actorUserId: user.id,
      institutionId: person.institutionId,
    });
    return c.json(link);
  });

  app.get("/activity", async (c) => {
    requireUser(c, "platform_admin");
    return c.json({ activity: await readActivity(db) });
  });

  return app;
}
