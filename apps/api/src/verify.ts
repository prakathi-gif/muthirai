import { checkSeal, shareFields } from "@muthirai/crypto";
import { schema } from "@muthirai/db";
import type { FieldName, Verification } from "@muthirai/shared";
import { eq } from "drizzle-orm";
import { audit } from "./audit.ts";
import type { Db } from "./http.ts";
import { hashToken } from "./tokens.ts";

const { credentials, institutions, shareLinks, signingKeys } = schema;

/** The public check. The order matters: each step trusts the ones before it. */
export async function verifyShareLink(db: Db, token: string): Promise<Verification> {
  const [row] = await db
    .select({
      link: shareLinks,
      certificate: credentials,
      college: institutions,
      key: signingKeys,
    })
    .from(shareLinks)
    .innerJoin(credentials, eq(credentials.id, shareLinks.credentialId))
    .innerJoin(institutions, eq(institutions.id, credentials.institutionId))
    .innerJoin(signingKeys, eq(signingKeys.id, credentials.signingKeyId))
    .where(eq(shareLinks.tokenHash, hashToken(token)));

  if (!row) return { result: "link-not-found" };
  const verification = await check(row);
  await audit(db, {
    action: "certificate.checked",
    institutionId: row.college.id,
    credentialId: row.certificate.id,
    details: { result: verification.result },
  });
  return verification;
}

type Row = {
  link: typeof shareLinks.$inferSelect;
  certificate: typeof credentials.$inferSelect;
  college: typeof institutions.$inferSelect;
  key: typeof signingKeys.$inferSelect;
};

async function check({ link, certificate, college, key }: Row): Promise<Verification> {
  // 1. The link still works.
  if (link.expiresAt <= new Date()) return { result: "link-expired" };

  // 2. The college is approved, and this is its key.
  if (college.status !== "approved" || key.institutionId !== college.id) {
    return { result: "unknown-issuer" };
  }

  // 3 and 4. Both signatures match, then the shared fields match.
  // If the record is damaged, no clean copy can be made. The full record then
  // goes through the same check, which names the exact problem.
  const sdJwt = await shareFields(
    certificate.sdJwt,
    link.disclosedFields as FieldName[],
  ).catch(() => certificate.sdJwt);
  const seal = await checkSeal(
    { sdJwt, mlDsaSignature: certificate.mlDsaSignature },
    { certificateId: certificate.id, issuerId: college.id, keyId: key.id, publicKeys: key },
  );
  if (seal.result !== "valid") return { result: seal.result };

  // 5. The college has not cancelled it.
  if (certificate.revokedAt) {
    return { result: "revoked", revokedAt: certificate.revokedAt.toISOString() };
  }

  return {
    result: "valid",
    certificate: {
      collegeName: college.name,
      issuedAt: certificate.issuedAt.toISOString(),
      fields: seal.fields,
      someFieldsHidden: seal.someFieldsHidden,
    },
    keyCompromised: key.status === "compromised",
    proof: {
      sdJwt,
      mlDsaSignature: certificate.mlDsaSignature.toString("base64"),
      ed25519PublicKey: key.ed25519PublicKey.toString("base64"),
      mlDsaPublicKey: key.mlDsaPublicKey.toString("base64"),
    },
  };
}
