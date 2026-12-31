import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { closeDatabase, databaseUrl, inUndoneWorld, sampleFields } from "./helpers.ts";

describe.skipIf(!databaseUrl)("who can see what", { timeout: 45_000 }, () => {
  afterAll(closeDatabase);

  it("keeps one college away from another college's data", () =>
    inUndoneWorld(async ({ college }) => {
      const a = await college();
      const b = await college();
      const email = `${randomUUID()}@example.test`;
      const { body } = await a.staff.post("/college/certificates", { email, ...sampleFields });
      const student = (await a.staff.get("/college/students")).body.students[0];
      const key = (await a.staff.get("/college/keys")).body.keys[0];

      expect((await b.staff.get("/college/certificates")).body.certificates).toEqual([]);
      expect((await b.staff.get("/college/students")).body.students).toEqual([]);
      expect((await b.staff.get("/college/activity")).body.activity).toEqual([]);
      expect((await b.staff.get("/college")).body.certificates).toBe(0);

      const attempts = [
        [`/college/certificates/${body.id}/revoke`, { reason: "not mine" }],
        [`/college/students/${student.id}/login-link`, {}],
        [`/college/keys/${key.id}/compromised`, {}],
      ] as const;
      for (const [path, data] of attempts) {
        expect((await b.staff.post(path, data)).status, path).toBe(404);
      }
      // College B also cannot take over college A's student.
      const steal = await b.staff.post("/college/certificates", { email, ...sampleFields });
      expect(steal.status).toBe(409);

      const mine = (await a.staff.get("/college/certificates")).body.certificates;
      expect(mine).toMatchObject([{ id: body.id, revokedAt: null, fields: sampleFields }]);
    }));

  it("lets each role reach only its own pages", () =>
    inUndoneWorld(async ({ college, logInAs, browser }) => {
      const { id, staff } = await college();
      const visitors = {
        nobody: browser(),
        staff,
        student: await logInAs("student", id),
        admin: await logInAs("platform_admin"),
      };
      const statuses = async (path: string) => ({
        nobody: (await visitors.nobody.get(path)).status,
        staff: (await visitors.staff.get(path)).status,
        student: (await visitors.student.get(path)).status,
        admin: (await visitors.admin.get(path)).status,
      });
      expect(await statuses("/admin/colleges")).toEqual({ nobody: 401, staff: 403, student: 403, admin: 200 });
      expect(await statuses("/college/certificates")).toEqual({ nobody: 401, staff: 200, student: 403, admin: 403 });
      expect(await statuses("/student/certificates")).toEqual({ nobody: 401, staff: 403, student: 200, admin: 403 });
    }));

  it("lets a college issue only after the admin approves it", () =>
    inUndoneWorld(async ({ browser, logInAs, db }) => {
      const { schema } = await import("@muthirai/db");
      const institutionId = randomUUID();
      await db.insert(schema.institutions).values({ id: institutionId, name: institutionId });
      const staff = await logInAs("college_staff", institutionId);
      const admin = await logInAs("platform_admin");
      const issue = () =>
        staff.post("/college/certificates", {
          email: `${randomUUID()}@example.test`,
          ...sampleFields,
        });

      expect((await issue()).status).toBe(403);
      const path = `/admin/colleges/${institutionId}/status`;
      expect((await staff.post(path, { status: "approved" })).status).toBe(403);
      expect((await browser().post(path, { status: "approved" })).status).toBe(401);
      expect((await admin.post(path, { status: "approved" })).status).toBe(200);
      expect((await issue()).status).toBe(201);
    }));
});
