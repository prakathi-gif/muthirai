import { schema } from "@muthirai/db";
import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { secureHeaders } from "hono/secure-headers";
import { z } from "zod";
import { adminRoutes } from "./admin.ts";
import { audit } from "./audit.ts";
import { authRoutes, createSetupLink, loadUser } from "./auth.ts";
import { collegeRoutes } from "./college.ts";
import { checkDemo } from "./demo.ts";
import { fail, rateLimit, readJson, type AppEnv, type Dependencies } from "./http.ts";
import { studentRoutes } from "./student.ts";
import { MINUTE } from "./tokens.ts";
import { verifyShareLink } from "./verify.ts";

const { institutions, users } = schema;

// The database is passed in, so tests can use one that is always undone.
export function createApp(dependencies: Dependencies) {
  const { db, webOrigin, pingDatabase, trustedProxyHops = 0 } = dependencies;
  const limits = dependencies.limits ?? { login: 20, verify: 30, register: 5 };
  const app = new Hono<AppEnv>();

  app.use(secureHeaders());
  app.use(
    bodyLimit({
      maxSize: 1_200_000,
      onError: (c) => c.json({ error: "This file is too large." }, 413),
    }),
  );
  app.use(async (c, next) => {
    // Browsers always say which site a change came from. Refuse other sites.
    const origin = c.req.header("origin");
    if (c.req.method !== "GET" && origin && origin !== webOrigin) {
      throw fail(403, "This request came from another website.");
    }
    await next();
    c.header("Cache-Control", "no-store");
  });

  app.onError((error, c) => {
    if (error instanceof HTTPException) return c.json({ error: error.message }, error.status);
    // Details stay in the server log. The public answer reveals nothing.
    console.error("Request failed:", describeError(error));
    return c.json({ error: "Something went wrong on our side. Try again." }, 500);
  });
  app.notFound((c) => c.json({ error: "Not found." }, 404));

  app.get("/health", async (c) => {
    try {
      await pingDatabase();
      return c.json({ status: "ok", database: "up" });
    } catch (error) {
      console.error("Health check failed:", describeError(error));
      return c.json({ status: "error", database: "down" }, 503);
    }
  });

  // Public: no login needed.
  const limitVerify = rateLimit(limits.verify, MINUTE, trustedProxyHops);
  app.post("/verify", limitVerify, async (c) => {
    const { token } = await readJson(c, z.object({ token: z.string().min(1).max(200) }));
    return c.json(await verifyShareLink(db, token));
  });
  app.post("/demo", limitVerify, async (c) => {
    const { marks } = await readJson(c, z.object({ marks: z.number().min(0).max(100) }));
    return c.json(await checkDemo(marks));
  });

  app.post("/colleges", rateLimit(limits.register, 60 * MINUTE, trustedProxyHops), async (c) => {
    const name = z.string().trim().min(3).max(150);
    const body = await readJson(
      c,
      z.object({
        collegeName: name,
        staffName: name,
        email: z.string().trim().toLowerCase().pipe(z.email().max(200)),
      }),
    );
    const link = await db.transaction(async (tx) => {
      const [taken] = await tx
        .select({ id: users.id })
        .from(users)
        .where(sql`lower(${users.email}) = ${body.email}`);
      const [college] = taken
        ? []
        : await tx
            .insert(institutions)
            .values({ name: body.collegeName })
            .onConflictDoNothing()
            .returning();
      if (!college) throw fail(409, "This college or email is already registered.");
      const [staff] = await tx
        .insert(users)
        .values({
          institutionId: college.id,
          role: "college_staff",
          name: body.staffName,
          email: body.email,
        })
        .returning();
      if (!staff) throw new Error("Staff account was not created");
      await audit(tx, {
        action: "college.registered",
        actorUserId: staff.id,
        institutionId: college.id,
      });
      return createSetupLink(tx, staff.id);
    });
    return c.json(link, 201);
  });

  // Everything below knows who is logged in. Each route checks the role itself.
  app.use(loadUser(dependencies));
  const limitLogin = rateLimit(limits.login, MINUTE, trustedProxyHops);
  app.use("/auth/login/*", limitLogin);
  app.use("/auth/setup/*", limitLogin);
  app.route("/auth", authRoutes(dependencies));
  app.route("/admin", adminRoutes(dependencies));
  app.route("/college", collegeRoutes(dependencies));
  app.route("/student", studentRoutes(dependencies));

  return app;
}

/**
 * Drizzle puts the real database error in "cause". Its own message contains
 * the query values, which could be secret, so that one is never logged.
 */
function describeError(error: unknown): string {
  if (!(error instanceof Error)) return "unknown error";
  const source = error.cause instanceof Error ? error.cause : error;
  if ("code" in source && source.code) return String(source.code);
  return source === error && error.message.startsWith("Failed query") ? "query" : source.message;
}
