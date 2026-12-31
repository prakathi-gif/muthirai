import { randomUUID } from "node:crypto";
import { schema } from "@muthirai/db";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { closeDatabase, databaseUrl, fakeDevice, inUndoneWorld, type World } from "./helpers.ts";

type Browser = ReturnType<World["browser"]>;

async function createPasskey(browser: Browser, path: string, device = fakeDevice()) {
  const token = path.split("#")[1];
  const { body } = await browser.post("/auth/setup/options", { token });
  if (!body.options) return { status: 0, body };
  return browser.post("/auth/setup/verify", { token, response: device.create(body.options) });
}
async function logIn(browser: Browser, device: ReturnType<typeof fakeDevice>) {
  const { body } = await browser.post("/auth/login/options");
  return browser.post("/auth/login/verify", { response: device.use(body.options) });
}
const newCollege = () => ({
  collegeName: `Test College ${randomUUID()}`,
  staffName: "Test Staff",
  email: `${randomUUID()}@example.test`,
});

describe.skipIf(!databaseUrl)("login with passkeys", { timeout: 45_000 }, () => {
  afterAll(closeDatabase);

  it("registers a college, creates a passkey, logs out and logs in again", () =>
    inUndoneWorld(async ({ browser }) => {
      const staff = browser();
      const device = fakeDevice();
      const college = newCollege();
      const { status, body } = await staff.post("/colleges", college);
      expect(status).toBe(201);
      expect(await createPasskey(staff, body.path, device)).toMatchObject({ status: 200 });

      const me = { name: "Test Staff", role: "college_staff", collegeName: college.collegeName };
      expect((await staff.get("/auth/me")).body.user).toMatchObject(me);
      expect((await staff.get("/college")).body.status).toBe("pending");

      await staff.post("/auth/logout");
      expect((await staff.get("/auth/me")).body.user).toBeNull();
      expect((await logIn(staff, device)).status).toBe(200);
      expect((await staff.get("/auth/me")).body.user).toMatchObject(me);

      // The same college or email cannot register twice.
      expect((await staff.post("/colleges", college)).status).toBe(409);
    }));

  it("uses each setup link once, and recovery removes the lost device", () =>
    inUndoneWorld(async ({ browser, logInAs, db }) => {
      const oldPhone = browser();
      const oldDevice = fakeDevice();
      const { body } = await oldPhone.post("/colleges", newCollege());
      await createPasskey(oldPhone, body.path, oldDevice);
      expect((await createPasskey(browser(), body.path)).status).toBe(0);

      const admin = await logInAs("platform_admin");
      const [person] = await db
        .select()
        .from(schema.users)
        .where(eq(schema.users.name, "Test Staff"));
      const link = await admin.post(`/admin/staff/${person?.id}/login-link`);
      const newDevice = fakeDevice();
      expect((await createPasskey(browser(), link.body.path, newDevice)).status).toBe(200);

      expect((await oldPhone.get("/auth/me")).body.user).toBeNull();
      expect((await logIn(oldPhone, oldDevice)).status).toBe(401);
      expect((await logIn(browser(), newDevice)).status).toBe(200);
    }));

  it("refuses a repeated answer, a wrong website and an unknown device", () =>
    inUndoneWorld(async ({ browser }) => {
      const staff = browser();
      const device = fakeDevice();
      const { body } = await staff.post("/colleges", newCollege());

      const phishing = await createPasskey(staff, body.path, fakeDevice("https://evil.test"));
      expect(phishing.status).toBe(400);
      expect((await createPasskey(staff, body.path, device)).status).toBe(200);

      const { options } = (await staff.post("/auth/login/options")).body;
      const response = device.use(options);
      expect((await staff.post("/auth/login/verify", { response })).status).toBe(200);
      expect((await staff.post("/auth/login/verify", { response })).status).toBe(400);
      expect((await logIn(browser(), fakeDevice())).status).toBe(401);
    }));
});
