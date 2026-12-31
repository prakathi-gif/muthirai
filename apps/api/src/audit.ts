import { schema } from "@muthirai/db";
import type { Activity } from "@muthirai/shared";
import { desc, eq } from "drizzle-orm";
import type { Db } from "./http.ts";

const { auditLogs, institutions, users } = schema;

type AuditAction =
  | "college.registered"
  | "college.approved"
  | "college.suspended"
  | "login.created"
  | "login.link_created"
  | "certificate.issued"
  | "certificate.revoked"
  | "certificate.checked"
  | "share_link.created"
  | "share_link.cancelled"
  | "key.replaced"
  | "key.compromised";

/** Records who did what. Never put secrets or certificate details in here. */
export async function audit(
  db: Db,
  entry: Omit<typeof auditLogs.$inferInsert, "action"> & { action: AuditAction },
) {
  await db.insert(auditLogs).values(entry);
}

/** The newest entries, for one college or (without an ID) for the platform. */
export async function readActivity(db: Db, institutionId?: string): Promise<Activity[]> {
  const rows = await db
    .select({ log: auditLogs, actor: users.name, collegeName: institutions.name })
    .from(auditLogs)
    .leftJoin(users, eq(users.id, auditLogs.actorUserId))
    .leftJoin(institutions, eq(institutions.id, auditLogs.institutionId))
    .where(institutionId ? eq(auditLogs.institutionId, institutionId) : undefined)
    .orderBy(desc(auditLogs.id))
    .limit(100);

  return rows.map(({ log, actor, collegeName }) => ({
    id: log.id,
    action: log.action,
    actor,
    collegeName,
    result: typeof log.details?.result === "string" ? log.details.result : null,
    createdAt: log.createdAt.toISOString(),
  }));
}
