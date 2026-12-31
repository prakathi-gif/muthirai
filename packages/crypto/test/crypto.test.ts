import { randomBytes, randomUUID } from "node:crypto";
import type { CertificateFields } from "@muthirai/shared";
import { describe, expect, it } from "vitest";
import {
  assertMlDsaSupported,
  checkSeal,
  createIssuerKeys,
  openSigningKeys,
  parseMasterKey,
  sealCertificate,
  shareFields,
} from "../src/index.ts";

const masterKey = randomBytes(32);
const fields: CertificateFields = {
  studentName: "Priya",
  registerNumber: "TEST-001",
  degree: "B.E.",
  branch: "Computer Science",
  graduationYear: 2026,
  marks: 72,
};

async function issue(overrides: Partial<CertificateFields> = {}) {
  const ids = { certificateId: randomUUID(), issuerId: randomUUID(), keyId: randomUUID() };
  const publicKeys = createIssuerKeys(ids.keyId, masterKey);
  const signingKeys = openSigningKeys(ids.keyId, publicKeys, masterKey);
  const sealed = await sealCertificate({ ...ids, fields: { ...fields, ...overrides } }, signingKeys);
  return { sealed, signingKeys, expected: { ...ids, publicKeys } };
}

/** Changes one shared field the way a forger would. */
function editField(sdJwt: string, name: string, value: unknown) {
  return sdJwt
    .split("~")
    .map((part, index) => {
      if (index === 0 || part === "") return part;
      const [salt, key, old] = JSON.parse(Buffer.from(part, "base64url").toString());
      const next = [salt, key, key === name ? value : old];
      return Buffer.from(JSON.stringify(next)).toString("base64url");
    })
    .join("~");
}

describe("genuine certificates", () => {
  it("pass with every field shown", async () => {
    const { sealed, expected } = await issue();
    expect(await checkSeal(sealed, expected)).toEqual({
      result: "valid",
      fields,
      someFieldsHidden: false,
    });
  });

  it("pass with fields hidden, and the copy does not contain them", async () => {
    const { sealed, expected } = await issue();
    const sdJwt = await shareFields(sealed.sdJwt, ["degree", "studentName"]);

    expect(await checkSeal({ ...sealed, sdJwt }, expected)).toEqual({
      result: "valid",
      fields: { degree: "B.E.", studentName: "Priya" },
      someFieldsHidden: true,
    });
    const readable = sdJwt
      .split(/[.~]/)
      .map((part) => Buffer.from(part, "base64url").toString("latin1"))
      .join(" ");
    expect(readable).toContain("degree");
    expect(readable).not.toContain("marks");
    expect(readable).not.toContain("TEST-001");
  });

  it("use a different salt every time", async () => {
    const [a, b] = await Promise.all([issue(), issue()]);
    const disclosures = (sdJwt: string) => sdJwt.split("~").slice(1, -1);
    const first = new Set(disclosures(a.sealed.sdJwt));
    expect(disclosures(b.sealed.sdJwt).some((d) => first.has(d))).toBe(false);
  });
});

describe("forged certificates", () => {
  it("fail when 72 is changed to 92", async () => {
    const { sealed, expected } = await issue();
    const sdJwt = editField(sealed.sdJwt, "marks", 92);
    expect(sdJwt).not.toBe(sealed.sdJwt);
    expect(await checkSeal({ ...sealed, sdJwt }, expected)).toEqual({ result: "fields-mismatch" });
  });

  it("fail when a made-up field is added", async () => {
    const { sealed, expected } = await issue();
    const extra = Buffer.from(JSON.stringify(["salt", "marks", 99])).toString("base64url");
    const sdJwt = `${await shareFields(sealed.sdJwt, ["degree"])}${extra}~`;
    expect(await checkSeal({ ...sealed, sdJwt }, expected)).toEqual({ result: "fields-mismatch" });
  });

  it("fail when signed with someone else's keys", async () => {
    const { expected } = await issue();
    const { signingKeys } = await issue();
    const forged = await sealCertificate(
      { ...expected, fields: { ...fields, marks: 92 } },
      { ...signingKeys, keyId: expected.keyId },
    );
    expect(await checkSeal(forged, expected)).toEqual({ result: "signature-mismatch" });
  });

  it("fail when only one of the two signatures is genuine", async () => {
    const { sealed, signingKeys, expected } = await issue();
    const other = await issue();
    const certificate = { ...expected, fields };

    const badMlDsa = await sealCertificate(certificate, {
      ...signingKeys,
      mlDsa: other.signingKeys.mlDsa,
    });
    const badEd25519 = await sealCertificate(certificate, {
      ...signingKeys,
      ed25519: other.signingKeys.ed25519,
    });
    for (const forged of [badMlDsa, badEd25519]) {
      expect(await checkSeal(forged, expected)).toEqual({ result: "signature-mismatch" });
    }
    expect(await checkSeal(sealed, expected)).toMatchObject({ result: "valid" });
  });

  it("fail when a signature is missing", async () => {
    const { sealed, expected } = await issue();
    const noMlDsa = { ...sealed, mlDsaSignature: Buffer.alloc(0) };
    const noEd25519 = { ...sealed, sdJwt: sealed.sdJwt.replace(/\.[^.~]+~/, ".~") };
    for (const forged of [noMlDsa, noEd25519]) {
      expect(await checkSeal(forged, expected)).toEqual({ result: "signature-mismatch" });
    }
  });

  it("fail when the header asks for no signature", async () => {
    const { sealed, expected } = await issue();
    const header = Buffer.from(JSON.stringify({ alg: "none", kid: expected.keyId }));
    const sdJwt = sealed.sdJwt.replace(/^[^.]+/, header.toString("base64url"));
    expect(await checkSeal({ ...sealed, sdJwt }, expected)).toEqual({
      result: "signature-mismatch",
    });
  });

  it("fail when a genuine seal is moved to another certificate or college", async () => {
    const { sealed, expected } = await issue();
    for (const change of [{ certificateId: randomUUID() }, { issuerId: randomUUID() }]) {
      expect(await checkSeal(sealed, { ...expected, ...change })).toEqual({
        result: "signature-mismatch",
      });
    }
  });

  it("fail when the data is not a certificate at all", async () => {
    const { sealed, expected } = await issue();
    for (const sdJwt of ["", "~", "hello", "a.b.c~"]) {
      expect(await checkSeal({ ...sealed, sdJwt }, expected)).toEqual({
        result: "signature-mismatch",
      });
    }
  });
});

describe("private keys", () => {
  it("cannot be opened with the wrong master key", () => {
    const keys = createIssuerKeys("key-1", masterKey);
    expect(() => openSigningKeys("key-1", keys, randomBytes(32))).toThrow();
  });

  it("cannot be moved to another key's row", () => {
    const keys = createIssuerKeys("key-1", masterKey);
    expect(() => openSigningKeys("key-2", keys, masterKey)).toThrow();
  });

  it("need a 32-byte master key", () => {
    expect(() => parseMasterKey("too-short")).toThrow(/32 bytes/);
    expect(parseMasterKey(masterKey.toString("base64"))).toEqual(masterKey);
  });

  it("can use ML-DSA on this Node.js", () => {
    expect(() => assertMlDsaSupported()).not.toThrow();
  });
});
