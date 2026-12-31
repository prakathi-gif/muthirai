import { createHash, randomBytes } from "node:crypto";

/** Creates a secret code. Only its hash is saved, so a leaked database is useless for logging in. */
export function createToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashToken(token) };
}

export const hashToken = (token: string) => createHash("sha256").update(token).digest();

export const fromNow = (milliseconds: number) => new Date(Date.now() + milliseconds);
export const MINUTE = 60_000;
export const DAY = 24 * 60 * MINUTE;
