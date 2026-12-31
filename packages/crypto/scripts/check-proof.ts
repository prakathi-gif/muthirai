// Checks a downloaded "muthirai-proof.json" without the website or database.
// Run:  pnpm check-proof path/to/muthirai-proof.json
import { readFileSync } from "node:fs";
import type { SignedProof } from "@muthirai/shared";
import { checkSeal } from "../src/index.ts";

const file = process.argv[2];
if (!file) {
  console.error("Use it like this:  pnpm check-proof path/to/muthirai-proof.json");
  process.exit(1);
}

const proof = JSON.parse(readFileSync(file, "utf8")) as SignedProof;
const [header = "", payload = ""] = proof.sdJwt.split(".");
const read = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString());
const bytes = (text: string) => Buffer.from(text, "base64");
const { iss, jti } = read(payload);

const check = await checkSeal(
  { sdJwt: proof.sdJwt, mlDsaSignature: bytes(proof.mlDsaSignature) },
  {
    certificateId: jti,
    issuerId: iss,
    keyId: read(header).kid,
    publicKeys: {
      ed25519PublicKey: bytes(proof.ed25519PublicKey),
      mlDsaPublicKey: bytes(proof.mlDsaPublicKey),
    },
  },
);
console.log(check);
console.log(
  "\nThis proves the details match the keys in the file. It does not prove that the keys\n" +
    "belong to the college, or that the certificate was not revoked later.",
);
process.exitCode = check.result === "valid" ? 0 : 1;
