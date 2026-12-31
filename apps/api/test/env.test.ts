import { describe, expect, it } from "vitest";
import { readEnv } from "../src/env.ts";

const DATABASE_URL = "postgresql://user:pass@example.test/db";

describe("readEnv", () => {
  it("uses port 8787 by default", () => {
    expect(readEnv({ DATABASE_URL })).toEqual({ DATABASE_URL, PORT: 8787 });
  });

  it("names a missing setting", () => {
    expect(() => readEnv({})).toThrow(/DATABASE_URL/);
  });

  it("never prints the value of a bad setting", () => {
    const read = () => readEnv({ DATABASE_URL: "mysql://user:hunter2@example.test/db" });
    expect(read).toThrow(/postgresql:\/\//);
    expect(read).not.toThrow(/hunter2/);
  });

  it("rejects an impossible port", () => {
    expect(() => readEnv({ DATABASE_URL, PORT: "99999" })).toThrow(/PORT/);
  });
});
