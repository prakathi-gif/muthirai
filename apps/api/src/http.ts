import { getConnInfo } from "@hono/node-server/conninfo";
import type { Database } from "@muthirai/db";
import type { Role } from "@muthirai/shared";
import type { Context, MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";

export type Db = Pick<Database["db"], "select" | "insert" | "update" | "delete" | "transaction">;

export type Dependencies = {
  db: Db;
  masterKey: Buffer;
  webOrigin: string;
  /** Throws if the database does not answer. */
  pingDatabase: () => Promise<void>;
  trustedProxyHops?: number;
  /** Requests allowed in each time window, for each visitor. */
  limits?: { login: number; verify: number; register: number };
};

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
  institutionId: string | null;
  collegeName: string | null;
};

export type AppEnv = { Variables: { user: SessionUser | null } };

export const fail = (status: 400 | 401 | 403 | 404 | 409 | 413 | 429, message: string) =>
  new HTTPException(status, { message });

/** Reads a JSON body and checks its shape. */
export async function readJson<T extends z.ZodType>(c: Context, schema: T): Promise<z.output<T>> {
  if (!c.req.header("content-type")?.startsWith("application/json")) {
    throw fail(400, "Send the request as JSON.");
  }
  const body: unknown = await c.req.json().catch(() => {
    throw fail(400, "The request is not valid JSON.");
  });
  const result = schema.safeParse(body);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  throw fail(400, `${issue?.path.join(".") || "Request"}: ${issue?.message ?? "is not valid"}`);
}

/** Reads an ID from the address. A malformed ID is the same as "not found". */
export function readId(c: Context): string {
  const result = z.uuid().safeParse(c.req.param("id"));
  if (!result.success) throw fail(404, "Not found.");
  return result.data;
}

/** The logged-in user. Throws unless they have exactly this role. */
export function requireUser(c: Context<AppEnv>, role: Role): SessionUser {
  const user = c.get("user");
  if (!user) throw fail(401, "Log in to continue.");
  if (user.role !== role) throw fail(403, "Your account cannot do this.");
  return user;
}

/** College staff, together with the only college whose data they may touch. */
export function requireStaff(c: Context<AppEnv>) {
  const user = requireUser(c, "college_staff");
  if (!user.institutionId) throw fail(403, "Your account cannot do this.");
  return { user, institutionId: user.institutionId };
}

/** Allows a number of requests per visitor in each time window. Kept in memory. */
export function rateLimit(limit: number, windowMs: number, proxyHops: number): MiddlewareHandler {
  const visitors = new Map<string, { count: number; resetAt: number }>();

  return createMiddleware(async (c, next) => {
    const now = Date.now();
    if (visitors.size > 10_000) {
      for (const [key, entry] of visitors) if (entry.resetAt <= now) visitors.delete(key);
    }
    const key = visitorAddress(c, proxyHops);
    let entry = visitors.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      visitors.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > limit) {
      c.header("Retry-After", String(Math.ceil((entry.resetAt - now) / 1000)));
      return c.json({ error: "Too many tries. Wait a little and try again." }, 429);
    }
    await next();
  });
}

/**
 * Visitors can write anything in X-Forwarded-For, so we only read the entries
 * added by our own proxies, counted from the right.
 */
function visitorAddress(c: Context, proxyHops: number): string {
  if (proxyHops > 0) {
    const entries = c.req.header("x-forwarded-for")?.split(",") ?? [];
    const address = entries.at(-proxyHops)?.trim();
    if (address) return address;
  }
  try {
    return getConnInfo(c).remote.address ?? "unknown";
  } catch {
    return "unknown"; // no real connection, as in tests
  }
}
