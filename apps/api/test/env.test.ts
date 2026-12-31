import { describe, expect, it } from "vitest";
import { readEnv } from "../src/env.ts";

const DATABASE_URL = "postgresql://user:pass@example.test/db";
const MASTER_KEY = Buffer.alloc(32, 7).toString("base64");
const good = { DATABASE_URL, MASTER_KEY };

describe("readEnv", () => {
  it("fills in the defaults", () => {
    expect(readEnv(good)).toEqual({
      DATABASE_URL,
      MASTER_KEY: Buffer.alloc(32, 7),
      WEB_ORIGIN: "http://localhost:3000",
      PORT: 8787,
      TRUSTED_PROXY_HOPS: 0,
    });
  });

  it("names every missing setting", () => {
    expect(() => readEnv({})).toThrow(/DATABASE_URL[\s\S]*MASTER_KEY/);
  });

  it("never prints the value of a bad setting", () => {
    const read = () =>
      readEnv({ DATABASE_URL: "mysql://user:hunter2@example.test/db", MASTER_KEY: "hunter3" });
    expect(read).toThrow(/postgresql:\/\//);
    expect(read).not.toThrow(/hunter/);
  });

  it("rejects an impossible port", () => {
    expect(() => readEnv({ ...good, PORT: "99999" })).toThrow(/PORT/);
  });
});
