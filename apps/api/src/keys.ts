import { randomUUID } from "node:crypto";
import { createIssuerKeys } from "@muthirai/crypto";
import { schema } from "@muthirai/db";
import { and, eq } from "drizzle-orm";
import type { Db } from "./http.ts";

const { signingKeys } = schema;

/** Gives a college a new active key. The old one is retired but still verifies. */
export async function replaceActiveKey(db: Db, institutionId: string, masterKey: Buffer) {
  await db
    .update(signingKeys)
    .set({ status: "retired", retiredAt: new Date() })
    .where(and(eq(signingKeys.institutionId, institutionId), eq(signingKeys.status, "active")));
  const id = randomUUID();
  await db.insert(signingKeys).values({ id, institutionId, ...createIssuerKeys(id, masterKey) });
}
