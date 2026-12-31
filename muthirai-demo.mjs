// Muthirai, Step 0: proof of the idea.
// A college signs a certificate. If one mark changes, the check fails.
// Uses Ed25519 only. The real app adds a second signature (ML-DSA-44).
// Run:  node muthirai-demo.mjs

import { generateKeyPairSync, sign, verify } from "node:crypto";

// The college's key pair. The private key signs, the public key checks.
const college = generateKeyPairSync("ed25519");

// Made-up student data.
const certificate = { student: "Priya", degree: "B.E. Computer Science", marks: 72 };

// A signature covers bytes, so turn the certificate into bytes first.
const toBytes = (data) => Buffer.from(JSON.stringify(data));

// Ed25519 does its own hashing, so the algorithm argument is null.
const seal = sign(null, toBytes(certificate), college.privateKey);

const check = (data, signature) =>
  verify(null, toBytes(data), college.publicKey, signature) ? "VALID" : "INVALID";

// 1. The genuine certificate.
const genuine = check(certificate, seal);

// 2. Someone changes 72 to 92 but keeps the old signature.
const edited = { ...certificate, marks: 92 };
const tampered = check(edited, seal);

// 3. Someone signs the edited certificate with their own key.
const forger = generateKeyPairSync("ed25519");
const fakeKey = check(edited, sign(null, toBytes(edited), forger.privateKey));

console.log("Genuine certificate:  ", genuine);
console.log("Marks changed to 92:  ", tampered);
console.log("Signed with fake key: ", fakeKey);

// Exit with an error if the demo ever stops proving its point.
if (genuine !== "VALID" || tampered !== "INVALID" || fakeKey !== "INVALID") process.exit(1);
