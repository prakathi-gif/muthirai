import { createHash, createPublicKey, randomBytes, sign, verify } from "node:crypto";
import {
  certificateFieldsSchema,
  fieldNames,
  type CertificateFields,
  type FieldName,
} from "@muthirai/shared";
import { SdJwtInstance } from "@sd-jwt/core";
import type { IssuerKeys, SigningKeys } from "./keys.ts";

// "Ed25519" is the exact algorithm name from RFC 9864. It replaces "EdDSA".
const ALGORITHM = "Ed25519";

export type SealedCertificate = {
  /** The issuer-signed JWT, followed by one "disclosure" for each field. */
  sdJwt: string;
  /** Muthirai extension, not part of RFC 9901. Covers the exact JWT bytes. */
  mlDsaSignature: Buffer;
};

type PublicKeys = Pick<IssuerKeys, "ed25519PublicKey" | "mlDsaPublicKey">;

const hashing = {
  hashAlg: "sha-256",
  hasher: (data: string | ArrayBuffer) =>
    new Uint8Array(
      createHash("sha256")
        .update(typeof data === "string" ? data : new Uint8Array(data))
        .digest(),
    ),
  // 128 random bits for each field, so hidden values cannot be guessed.
  saltGenerator: () => randomBytes(16).toString("base64url"),
} as const;

/** The part both signatures protect. It ends at the first "~". */
const issuerSignedJwt = (sdJwt: string) => sdJwt.slice(0, sdJwt.indexOf("~"));

/** Signs a certificate with both keys. Every field can be hidden later. */
export async function sealCertificate(
  certificate: { certificateId: string; issuerId: string; fields: CertificateFields },
  keys: SigningKeys,
): Promise<SealedCertificate> {
  const sdJwtLibrary = new SdJwtInstance({
    ...hashing,
    signAlg: ALGORITHM,
    signer: (data) => sign(null, Buffer.from(data), keys.ed25519).toString("base64url"),
  });

  const sdJwt = await sdJwtLibrary.issue(
    {
      iss: certificate.issuerId,
      jti: certificate.certificateId,
      iat: Math.floor(Date.now() / 1000),
      ...certificate.fields,
    },
    { _sd: [...fieldNames] },
    { header: { kid: keys.keyId } },
  );

  return { sdJwt, mlDsaSignature: sign(null, Buffer.from(issuerSignedJwt(sdJwt)), keys.mlDsa) };
}

/** Makes a copy that holds only the chosen fields. The rest are removed. */
export async function shareFields(sdJwt: string, chosen: readonly FieldName[]): Promise<string> {
  const frame = Object.fromEntries(chosen.map((name) => [name, true]));
  return new SdJwtInstance(hashing).present(sdJwt, frame);
}

export type SealCheck =
  | { result: "signature-mismatch" | "fields-mismatch" }
  | { result: "valid"; fields: Partial<CertificateFields>; someFieldsHidden: boolean };

/**
 * Checks both signatures first, then the shared fields.
 * The expected IDs come from our database, so a genuine seal that was copied
 * onto another certificate's row also fails.
 */
export async function checkSeal(
  sealed: SealedCertificate,
  expected: { certificateId: string; issuerId: string; keyId: string; publicKeys: PublicKeys },
): Promise<SealCheck> {
  const { ed25519PublicKey, mlDsaPublicKey } = expected.publicKeys;
  const matches = (publicKey: Buffer, data: string, signature: Buffer) =>
    verify(
      null,
      Buffer.from(data),
      createPublicKey({ key: publicKey, format: "der", type: "spki" }),
      signature,
    );

  const sdJwtLibrary = new SdJwtInstance({
    ...hashing,
    verifier: (data, signature) =>
      matches(ed25519PublicKey, data, Buffer.from(signature, "base64url")),
  });
  const options = { allowedIssuerAlgorithms: [ALGORITHM] };

  const jwt = issuerSignedJwt(sealed.sdJwt);
  try {
    // Without any disclosures, the library checks only the signature.
    const { payload, header } = await sdJwtLibrary.verify(`${jwt}~`, options);
    const genuine =
      matches(mlDsaPublicKey, jwt, sealed.mlDsaSignature) &&
      payload.iss === expected.issuerId &&
      payload.jti === expected.certificateId &&
      header?.kid === expected.keyId;
    if (!genuine) return { result: "signature-mismatch" };
  } catch {
    return { result: "signature-mismatch" };
  }

  try {
    // Now with the disclosures: each one must match a digest inside the JWT.
    const { payload } = await sdJwtLibrary.verify(sealed.sdJwt, options);
    const fields = certificateFieldsSchema.partial().parse(payload);
    return {
      result: "valid",
      fields,
      someFieldsHidden: fieldNames.some((name) => fields[name] === undefined),
    };
  } catch {
    return { result: "fields-mismatch" };
  }
}

/** Reads the fields without checking the seal. Only for showing our own records. */
export async function readFields(sdJwt: string): Promise<CertificateFields> {
  const decoded = await new SdJwtInstance(hashing).decode(sdJwt);
  return certificateFieldsSchema.parse(await decoded.getClaims(hashing.hasher));
}
