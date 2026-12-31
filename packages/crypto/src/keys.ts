import {
  createCipheriv,
  createDecipheriv,
  createPrivateKey,
  generateKeyPairSync,
  randomBytes,
  type KeyObject,
} from "node:crypto";

const IV_BYTES = 12;
const TAG_BYTES = 16;

export type IssuerKeys = {
  ed25519PublicKey: Buffer;
  ed25519PrivateKeyEncrypted: Buffer;
  mlDsaPublicKey: Buffer;
  mlDsaPrivateKeyEncrypted: Buffer;
};

/** Stops the program early if this Node.js cannot create ML-DSA signatures. */
export function assertMlDsaSupported(): void {
  try {
    generateKeyPairSync("ml-dsa-44");
  } catch {
    throw new Error(
      `ML-DSA is not available in Node.js ${process.version}. Install Node.js 24.7 or newer.`,
    );
  }
}

/** The master key is 32 random bytes, written as base64 in the environment. */
export function parseMasterKey(base64: string): Buffer {
  const key = Buffer.from(base64, "base64");
  if (key.length !== 32) throw new Error("MASTER_KEY must be 32 bytes in base64.");
  return key;
}

/**
 * Encrypts with AES-256-GCM. The result is: random IV, tag, encrypted bytes.
 * The label is locked in too, so an encrypted key cannot be moved to another
 * college's row and still open.
 */
function encrypt(plain: Buffer, masterKey: Buffer, label: string): Buffer {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", masterKey, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(Buffer.from(label));
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
}

function decrypt(sealed: Buffer, masterKey: Buffer, label: string): Buffer {
  const iv = sealed.subarray(0, IV_BYTES);
  const tag = sealed.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
  const decipher = createDecipheriv("aes-256-gcm", masterKey, iv, { authTagLength: TAG_BYTES });
  decipher.setAAD(Buffer.from(label));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(sealed.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]);
}

/** Creates both key pairs for a college. Private keys leave here encrypted. */
export function createIssuerKeys(keyId: string, masterKey: Buffer): IssuerKeys {
  const ed25519 = generateKeyPairSync("ed25519");
  const mlDsa = generateKeyPairSync("ml-dsa-44");
  const publicBytes = (key: KeyObject) => key.export({ type: "spki", format: "der" });
  const privateBytes = (key: KeyObject) => key.export({ type: "pkcs8", format: "der" });

  return {
    ed25519PublicKey: publicBytes(ed25519.publicKey),
    ed25519PrivateKeyEncrypted: encrypt(
      privateBytes(ed25519.privateKey),
      masterKey,
      `${keyId}:ed25519`,
    ),
    mlDsaPublicKey: publicBytes(mlDsa.publicKey),
    mlDsaPrivateKeyEncrypted: encrypt(privateBytes(mlDsa.privateKey), masterKey, `${keyId}:ml-dsa-44`),
  };
}

export type SigningKeys = { keyId: string; ed25519: KeyObject; mlDsa: KeyObject };

/** Opens the private keys. Throws if the master key or the key ID is wrong. */
export function openSigningKeys(
  keyId: string,
  keys: Pick<IssuerKeys, "ed25519PrivateKeyEncrypted" | "mlDsaPrivateKeyEncrypted">,
  masterKey: Buffer,
): SigningKeys {
  const open = (sealed: Buffer, algorithm: string) =>
    createPrivateKey({
      key: decrypt(sealed, masterKey, `${keyId}:${algorithm}`),
      format: "der",
      type: "pkcs8",
    });
  return {
    keyId,
    ed25519: open(keys.ed25519PrivateKeyEncrypted, "ed25519"),
    mlDsa: open(keys.mlDsaPrivateKeyEncrypted, "ml-dsa-44"),
  };
}
