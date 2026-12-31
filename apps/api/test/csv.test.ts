import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { closeDatabase, databaseUrl, inUndoneWorld } from "./helpers.ts";

const header = "email,studentName,registerNumber,degree,branch,graduationYear,marks";

describe.skipIf(!databaseUrl)("CSV upload", { timeout: 45_000 }, () => {
  afterAll(closeDatabase);

  it("shows exactly which CSV rows are wrong and issues nothing", () =>
    inUndoneWorld(async ({ college }) => {
      const { staff } = await college();
      const id = randomUUID();
      const csv = [
        header,
        `a-${id}@example.test,Asha,R1,B.E.,"Computer, Science",2026,81.5`,
        `b-${id}@example.test,Bala,R2,B.E.,Civil,2026,172`,
        `not-an-email,,R3,B.E.,Civil,soon,60`,
        `a-${id}@example.test,Asha,R1,B.E.,Civil,2026,81`,
      ].join("\r\n");

      const { rows } = (await staff.post("/college/certificates/check-csv", { csv })).body;
      expect(rows.map((r: { line: number; errors: string[] }) => [r.line, r.errors.length])).toEqual([
        [2, 0],
        [3, 1],
        [4, 3],
        [5, 1],
      ]);
      expect(rows[0].fields.branch).toBe("Computer, Science");
      expect(rows[1].errors[0]).toBe("Marks (%) must be a number from 0 to 100");

      const refused = await staff.post("/college/certificates/import-csv", { csv });
      expect(refused).toMatchObject({ status: 409, body: { error: expect.stringContaining("3, 4, 5") } });
      expect((await staff.get("/college")).body.certificates).toBe(0);

      const good = csv.split("\r\n").slice(0, 2).join("\n");
      const issued = await staff.post("/college/certificates/import-csv", { csv: good });
      expect(issued).toMatchObject({ status: 201, body: { issued: 1 } });
      // Uploading the same file twice does not create copies.
      expect((await staff.post("/college/certificates/import-csv", { csv: good })).status).toBe(409);
    }));

  it("explains a file with missing columns", () =>
    inUndoneWorld(async ({ college }) => {
      const { staff } = await college();
      const { status, body } = await staff.post("/college/certificates/check-csv", {
        csv: "email,studentName\na@example.test,Asha",
      });
      expect(status).toBe(400);
      expect(body.error).toContain("marks");
    }));
});
