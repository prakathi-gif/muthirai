import { afterEach, describe, expect, it, vi } from "vitest";
import { getHealth } from "../lib/health.ts";

const answerWith = (body: unknown, status = 200) =>
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(body, { status })));

describe("getHealth", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reports ok", async () => {
    answerWith({ status: "ok", database: "up" });
    expect(await getHealth("http://api.test")).toBe("ok");
  });

  it("reports a database problem", async () => {
    answerWith({ status: "error", database: "down" }, 503);
    expect(await getHealth("http://api.test")).toBe("database-down");
  });

  it("reports an API that cannot be reached", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));
    expect(await getHealth("http://api.test")).toBe("api-unreachable");
  });

  it("does not trust an unexpected answer", async () => {
    answerWith({ hello: "world" });
    expect(await getHealth("http://api.test")).toBe("api-unreachable");
  });
});
