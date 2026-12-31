import { Hono } from "hono";

type Dependencies = {
  /** Throws if the database does not answer. */
  pingDatabase: () => Promise<void>;
};

// The database is passed in, so tests can replace it with a fake one.
export function createApp({ pingDatabase }: Dependencies) {
  const app = new Hono();

  app.get("/health", async (c) => {
    try {
      await pingDatabase();
      return c.json({ status: "ok", database: "up" });
    } catch (error) {
      // Details stay in the server log. The public answer reveals nothing.
      console.error("Health check failed:", describe(error));
      return c.json({ status: "error", database: "down" }, 503);
    }
  });

  return app;
}

// Drizzle wraps the real database error in "cause".
function describe(error: unknown): string {
  if (!(error instanceof Error)) return "unknown error";
  const source = error.cause instanceof Error ? error.cause : error;
  return "code" in source && source.code ? String(source.code) : source.message;
}
