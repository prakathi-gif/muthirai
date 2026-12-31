import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.ts";
import type { Db } from "../src/http.ts";

// These routes never reach the database.
const unusedDb = {} as Db;
const build = (options: Partial<Parameters<typeof createApp>[0]> = {}) =>
  createApp({
    db: unusedDb,
    masterKey: Buffer.alloc(32),
    webOrigin: "http://localhost:3000",
    pingDatabase: async () => {},
    ...options,
  });
const json = (body: unknown, headers = {}) => ({
  method: "POST",
  headers: { "content-type": "application/json", ...headers },
  body: JSON.stringify(body),
});

describe("GET /health", () => {
  afterEach(() => vi.restoreAllMocks());

  it("says ok when the database answers", async () => {
    const pingDatabase = vi.fn(async () => {});
    const response = await build({ pingDatabase }).request("/health");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok", database: "up" });
    expect(pingDatabase).toHaveBeenCalledOnce();
  });

  it("returns 503 without leaking details when the database is down", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const pingDatabase = async () => {
      throw new Error("password authentication failed for user secret_user");
    };
    const response = await build({ pingDatabase }).request("/health");

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: "error", database: "down" });
  });
});

describe("POST /demo", () => {
  it("accepts the real marks and rejects changed marks", async () => {
    const app = build();
    const check = async (marks: number) => (await app.request("/demo", json({ marks }))).json();

    expect(await check(72)).toEqual({ result: "valid" });
    expect(await check(92)).toEqual({ result: "fields-mismatch" });
    expect(await check(72)).toEqual({ result: "valid" });
  });
});

describe("protection", () => {
  it("stops a visitor who sends too many requests", async () => {
    const app = build({ limits: { login: 2, verify: 2, register: 2 } });
    const statuses = [];
    for (let i = 0; i < 3; i++) {
      statuses.push((await app.request("/demo", json({ marks: 72 }))).status);
    }
    expect(statuses).toEqual([200, 200, 429]);
  });

  it("counts visitors separately, and ignores addresses they made up", async () => {
    const app = build({ trustedProxyHops: 1, limits: { login: 1, verify: 1, register: 1 } });
    const from = async (address: string) =>
      (await app.request("/demo", json({ marks: 72 }, { "x-forwarded-for": address }))).status;

    expect(await from("10.0.0.1")).toBe(200);
    expect(await from("10.0.0.2")).toBe(200);
    expect(await from("6.6.6.6, 10.0.0.1")).toBe(429);
  });

  it("refuses changes sent from another website", async () => {
    const response = await build().request("/demo", json({ marks: 72 }, { origin: "https://evil.test" }));
    expect(response.status).toBe(403);
  });

  it("explains a malformed request", async () => {
    const response = await build().request("/demo", json({ marks: "lots" }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: expect.stringContaining("marks") });
  });
});
