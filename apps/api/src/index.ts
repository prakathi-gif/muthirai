import { serve } from "@hono/node-server";
import { assertMlDsaSupported } from "@muthirai/crypto";
import { createDatabase } from "@muthirai/db";
import { createApp } from "./app.ts";
import { readEnv } from "./env.ts";

function prepare() {
  try {
    assertMlDsaSupported();
    return readEnv(process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

const env = prepare();
const database = createDatabase(env.DATABASE_URL);
const app = createApp({
  db: database.db,
  pingDatabase: database.ping,
  masterKey: env.MASTER_KEY,
  webOrigin: env.WEB_ORIGIN,
  trustedProxyHops: env.TRUSTED_PROXY_HOPS,
});

const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(`API running at http://localhost:${info.port}`);
});

// Finish current requests, then close the database connections.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    server.close(() => void database.close().finally(() => process.exit(0)));
  });
}
