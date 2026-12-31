import { randomBytes } from "node:crypto";
import {
  checkSeal,
  createIssuerKeys,
  openSigningKeys,
  sealCertificate,
  shareFields,
} from "@muthirai/crypto";
import type { VerificationResult } from "@muthirai/shared";

const DEMO_MARKS = 72;

async function createSample() {
  const masterKey = randomBytes(32);
  const publicKeys = createIssuerKeys("demo-key", masterKey);
  const sealed = await sealCertificate(
    {
      certificateId: "demo-certificate",
      issuerId: "demo-college",
      fields: {
        studentName: "Priya",
        registerNumber: "DEMO-001",
        degree: "B.E.",
        branch: "Computer Science",
        graduationYear: 2026,
        marks: DEMO_MARKS,
      },
    },
    openSigningKeys("demo-key", publicKeys, masterKey),
  );
  return { ...sealed, sdJwt: await shareFields(sealed.sdJwt, ["marks"]), publicKeys };
}

let sample: ReturnType<typeof createSample> | undefined;

/** Lets a visitor edit the marks on a sample. The real check then judges it. */
export async function checkDemo(marks: number): Promise<{ result: VerificationResult }> {
  sample ??= createSample();
  const { sdJwt, mlDsaSignature, publicKeys } = await sample;
  const [jwt, disclosure = ""] = sdJwt.split("~");
  const [salt, name] = JSON.parse(Buffer.from(disclosure, "base64url").toString()) as string[];
  const edited = Buffer.from(JSON.stringify([salt, name, marks])).toString("base64url");

  const { result } = await checkSeal(
    { sdJwt: `${jwt}~${edited}~`, mlDsaSignature },
    {
      certificateId: "demo-certificate",
      issuerId: "demo-college",
      keyId: "demo-key",
      publicKeys,
    },
  );
  return { result };
}
