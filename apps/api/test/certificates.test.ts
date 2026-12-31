import { schema } from "@muthirai/db";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { createToken } from "../src/tokens.ts";
import { closeDatabase, databaseUrl, inUndoneWorld, sampleFields, type World } from "./helpers.ts";

/** A certificate, its student, and a link that shares only the degree. */
async function sharedCertificate(world: World) {
  const { id, staff } = await world.college();
  const student = await world.logInAs("student", id);
  const issued = await staff.post("/college/certificates", { email: student.email, ...sampleFields });
  const certificateId: string = issued.body.id;
  const share = await student.post(`/student/certificates/${certificateId}/links`, {
    fields: ["degree"],
    days: 7,
  });
  const token: string = share.body.path.split("#")[1];
  const verify = async () => (await world.browser().post("/verify", { token })).body;
  return { collegeId: id, staff, student, certificateId, token, verify };
}

describe.skipIf(!databaseUrl)("sharing and checking", { timeout: 45_000 }, () => {
  afterAll(closeDatabase);

  it("never sends hidden details to the person checking", () =>
    inUndoneWorld(async (world) => {
      const { verify } = await sharedCertificate(world);
      const body = await verify();
      expect(body).toMatchObject({ result: "valid", keyCompromised: false });
      expect(body.certificate.fields).toEqual({ degree: "B.E." });
      expect(body.certificate.someFieldsHidden).toBe(true);

      const readable =
        JSON.stringify(body) +
        body.proof.sdJwt
          .split(/[.~]/)
          .map((part: string) => Buffer.from(part, "base64url").toString("latin1"))
          .join(" ");
      for (const hidden of ["marks", "72", "Priya", "studentName", "TEST-001", "registerNumber"]) {
        // "72" can appear by chance inside random text, so check it as a value.
        const pattern = hidden === "72" ? /[":,]72[,}\]]/ : new RegExp(hidden);
        expect(readable).not.toMatch(pattern);
      }
    }));

  it("says revoked after the college cancels it", () =>
    inUndoneWorld(async (world) => {
      const { staff, certificateId, verify } = await sharedCertificate(world);
      await staff.post(`/college/certificates/${certificateId}/revoke`, { reason: "Wrong branch" });
      const body = await verify();
      expect(body).toEqual({ result: "revoked", revokedAt: expect.any(String) });
    }));

  it("says expired after the student cancels the link", () =>
    inUndoneWorld(async (world) => {
      const { student, verify } = await sharedCertificate(world);
      const [certificate] = (await student.get("/student/certificates")).body.certificates;
      expect(certificate.links).toHaveLength(1);
      await student.post(`/student/links/${certificate.links[0].id}/cancel`);
      expect(await verify()).toEqual({ result: "link-expired" });
    }));

  it("says unknown issuer when the college is suspended", () =>
    inUndoneWorld(async (world) => {
      const { collegeId, verify } = await sharedCertificate(world);
      const admin = await world.logInAs("platform_admin");
      await admin.post(`/admin/colleges/${collegeId}/status`, { status: "suspended" });
      expect(await verify()).toEqual({ result: "unknown-issuer" });
    }));

  it("catches a mark or signature that was changed inside the database", () =>
    inUndoneWorld(async (world) => {
      const { certificateId, verify } = await sharedCertificate(world);
      const { credentials } = schema;
      const mine = eq(credentials.id, certificateId);
      const [row] = await world.db.select().from(credentials).where(mine);
      if (!row) throw new Error("missing certificate");

      const sdJwt = row.sdJwt
        .split("~")
        .map((part, index) => {
          if (index === 0 || !part) return part;
          const [salt, name, value] = JSON.parse(Buffer.from(part, "base64url").toString());
          const edited = [salt, name, name === "marks" ? 92 : value];
          return Buffer.from(JSON.stringify(edited)).toString("base64url");
        })
        .join("~");
      await world.db.update(credentials).set({ sdJwt }).where(mine);
      expect(await verify()).toEqual({ result: "fields-mismatch" });

      const mlDsaSignature = Buffer.from(row.mlDsaSignature);
      mlDsaSignature[100] = (mlDsaSignature[100] ?? 0) ^ 1;
      await world.db.update(credentials).set({ sdJwt: row.sdJwt, mlDsaSignature }).where(mine);
      expect(await verify()).toEqual({ result: "signature-mismatch" });
    }));

  it("keeps old certificates valid after a new key, and warns if the key was stolen", () =>
    inUndoneWorld(async (world) => {
      const { staff, verify } = await sharedCertificate(world);
      await staff.post("/college/keys/replace");
      expect(await verify()).toMatchObject({ result: "valid", keyCompromised: false });

      const { keys } = (await staff.get("/college/keys")).body;
      const old = keys.find((key: { certificates: number }) => key.certificates === 1);
      expect(old.status).toBe("retired");
      await staff.post(`/college/keys/${old.id}/compromised`);
      expect(await verify()).toMatchObject({ result: "valid", keyCompromised: true });
    }));

  it("does not know made-up links, and students cannot share others' certificates", () =>
    inUndoneWorld(async (world) => {
      const { collegeId, certificateId, staff } = await sharedCertificate(world);
      const unknown = await world.browser().post("/verify", { token: createToken().token });
      expect(unknown.body).toEqual({ result: "link-not-found" });

      const other = await world.logInAs("student", collegeId);
      const steal = await other.post(`/student/certificates/${certificateId}/links`, {
        fields: ["marks"],
        days: 1,
      });
      expect(steal.status).toBe(404);
      const { activity } = (await staff.get("/college/activity")).body;
      expect(activity.map((entry: { action: string }) => entry.action)).toContain("certificate.issued");
    }));
});
