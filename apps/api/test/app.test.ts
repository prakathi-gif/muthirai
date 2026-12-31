import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.ts";

describe("GET /health", () => {
  afterEach(() => vi.restoreAllMocks());

  it("says ok when the database answers", async () => {
    const pingDatabase = vi.fn(async () => {});
    const response = await createApp({ pingDatabase }).request("/health");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok", database: "up" });
    expect(pingDatabase).toHaveBeenCalledOnce();
  });

  it("returns 503 without leaking details when the database is down", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const app = createApp({
      pingDatabase: async () => {
        throw new Error("password authentication failed for user secret_user");
      },
    });
    const response = await app.request("/health");

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: "error", database: "down" });
  });
});
