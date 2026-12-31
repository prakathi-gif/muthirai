import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  customType,
  foreignKey,
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// Raw bytes, for keys, signatures and hashes.
const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

const id = () => uuid().primaryKey().defaultRandom();
const time = () => timestamp({ withTimezone: true });
const createdAt = () => time().notNull().defaultNow();

export const institutionStatus = pgEnum("institution_status", ["pending", "approved", "suspended"]);
export const userRole = pgEnum("user_role", ["platform_admin", "college_staff", "student"]);
export const signingKeyStatus = pgEnum("signing_key_status", ["active", "retired", "compromised"]);

// Colleges. Only "approved" ones count as genuine issuers.
export const institutions = pgTable("institutions", {
  id: id(),
  name: text().notNull().unique(),
  status: institutionStatus().notNull().default("pending"),
  approvedAt: time(),
  createdAt: createdAt(),
});

export const users = pgTable(
  "users",
  {
    id: id(),
    institutionId: uuid().references(() => institutions.id),
    role: userRole().notNull(),
    email: text().notNull(),
    name: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    // Treat Priya@x.com and priya@x.com as the same address.
    uniqueIndex("users_email_unique").on(sql`lower(${t.email})`),
    // Lets other tables point at "this user in this college".
    unique("users_id_institution_unique").on(t.id, t.institutionId),
    index("users_institution_idx").on(t.institutionId),
    // Platform admins belong to no college. Everyone else must have one.
    check(
      "users_role_institution_check",
      sql`(${t.role} = 'platform_admin') = (${t.institutionId} is null)`,
    ),
  ],
);

// Public half of each passkey. Fingerprints never leave the user's device.
export const passkeys = pgTable(
  "passkeys",
  {
    id: text().primaryKey(), // credential ID chosen by the device
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    publicKey: bytea().notNull(),
    counter: bigint({ mode: "number" }).notNull().default(0),
    transports: text().array(),
    backedUp: boolean().notNull().default(false),
    createdAt: createdAt(),
    lastUsedAt: time(),
  },
  (t) => [index("passkeys_user_idx").on(t.userId)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: bytea().notNull().unique(), // never the token itself
    expiresAt: time().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

// One row holds both key pairs, because a certificate always needs both.
export const signingKeys = pgTable(
  "signing_keys",
  {
    id: id(),
    institutionId: uuid()
      .notNull()
      .references(() => institutions.id),
    status: signingKeyStatus().notNull().default("active"),
    ed25519PublicKey: bytea().notNull(),
    ed25519PrivateKeyEncrypted: bytea().notNull(),
    mlDsaPublicKey: bytea().notNull(),
    mlDsaPrivateKeyEncrypted: bytea().notNull(),
    createdAt: createdAt(),
    retiredAt: time(),
    compromisedAt: time(),
  },
  (t) => [
    unique("signing_keys_id_institution_unique").on(t.id, t.institutionId),
    // A college signs with one active key at a time.
    uniqueIndex("signing_keys_one_active_unique")
      .on(t.institutionId)
      .where(sql`${t.status} = 'active'`),
  ],
);

export const credentials = pgTable(
  "credentials",
  {
    id: id(),
    institutionId: uuid()
      .notNull()
      .references(() => institutions.id),
    studentId: uuid().notNull(),
    signingKeyId: uuid().notNull(),
    sdJwt: text().notNull(), // issuer-signed JWT plus every hideable field
    mlDsaSignature: bytea().notNull(), // over the exact issuer-signed JWT bytes
    issuedAt: createdAt(),
    revokedAt: time(), // empty means not revoked
    revocationReason: text(),
  },
  (t) => [
    // The student and the key must belong to the same college as the certificate.
    foreignKey({
      name: "credentials_student_same_institution_fk",
      columns: [t.studentId, t.institutionId],
      foreignColumns: [users.id, users.institutionId],
    }),
    foreignKey({
      name: "credentials_key_same_institution_fk",
      columns: [t.signingKeyId, t.institutionId],
      foreignColumns: [signingKeys.id, signingKeys.institutionId],
    }),
    index("credentials_institution_idx").on(t.institutionId),
    index("credentials_student_idx").on(t.studentId),
  ],
);

export const shareLinks = pgTable(
  "share_links",
  {
    id: id(),
    credentialId: uuid()
      .notNull()
      .references(() => credentials.id),
    tokenHash: bytea().notNull().unique(), // never the link code itself
    disclosedFields: text().array().notNull(),
    expiresAt: time().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("share_links_credential_idx").on(t.credentialId)],
);

// Who did what, and when. Actor is empty for public checks (no login).
export const auditLogs = pgTable(
  "audit_logs",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    action: text().notNull(), // for example "credential.issued"
    actorUserId: uuid().references(() => users.id),
    institutionId: uuid().references(() => institutions.id),
    credentialId: uuid().references(() => credentials.id),
    details: jsonb().$type<Record<string, string | number | boolean>>(),
    createdAt: createdAt(),
  },
  (t) => [index("audit_logs_institution_time_idx").on(t.institutionId, t.createdAt)],
);

// One-time links for creating a passkey. Used for the first login and again
// if someone loses their device. A new passkey replaces the old ones.
export const setupLinks = pgTable("setup_links", {
  id: id(),
  userId: uuid()
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  tokenHash: bytea().notNull().unique(),
  expiresAt: time().notNull(),
  usedAt: time(),
  createdAt: createdAt(),
});

// Random values a passkey must sign. Each is deleted the first time it is used.
export const authChallenges = pgTable("auth_challenges", {
  id: id(),
  challenge: text().notNull(),
  setupLinkId: uuid().references(() => setupLinks.id, { onDelete: "cascade" }), // empty for login
  expiresAt: time().notNull(),
});
