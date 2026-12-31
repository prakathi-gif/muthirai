import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema.ts";

export * as schema from "./schema.ts";

export function createDatabase(connectionString: string) {
  const pool = new Pool({
    connectionString,
    max: 5,
    // A sleeping Neon database needs a moment to wake up.
    connectionTimeoutMillis: 10_000,
  });
  // Neon closes idle connections. Without this handler that would crash the API.
  // Log only the message: the full error can contain connection details.
  pool.on("error", (error) => console.error("Idle database connection closed:", error.message));

  const db = drizzle({ client: pool, schema, casing: "snake_case" });

  return {
    db,
    /** Throws if the database does not answer. */
    ping: async () => {
      await db.execute(sql`select 1`);
    },
    close: () => pool.end(),
  };
}

export type Database = ReturnType<typeof createDatabase>;
