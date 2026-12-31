import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign } from "node:crypto";
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";
import { createDatabase, schema } from "@muthirai/db";
import type { Role } from "@muthirai/shared";
import { isoCBOR } from "@simplewebauthn/server/helpers";
import { createApp } from "../src/app.ts";
import type { Db } from "../src/http.ts";
import { replaceActiveKey } from "../src/keys.ts";
import { createToken, DAY, fromNow } from "../src/tokens.ts";

const envFile = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(envFile)) loadEnvFile(envFile);
export const databaseUrl = process.env.DATABASE_URL;

export const ORIGIN = "http://localhost:3000";
const masterKey = randomBytes(32);

const database = createDatabase(databaseUrl ?? "");
export const closeDatabase = () => database.close();

export type World = ReturnType<typeof createWorld>;

/** Runs a test on the real database, then undoes everything it did. */
export async function inUndoneWorld(work: (world: World) => Promise<void>) {
  const undo = new Error("undo");
  await database.db
    .transaction(async (tx) => {
      await work(createWorld(tx));
      throw undo;
    })
    .catch((error: unknown) => {
      if (error !== undo) throw error;
    });
}

function createWorld(db: Db) {
  const app = createApp({
    db,
    masterKey,
    webOrigin: ORIGIN,
    pingDatabase: async () => {},
    limits: { login: 1000, verify: 1000, register: 1000 },
  });

  /** A browser that remembers cookies. */
  function browser(cookies = new Map<string, string>()) {
    const send = async (method: string, path: string, body?: unknown, origin = ORIGIN) => {
      const response = await app.request(path, {
        method,
        headers: {
          ...(body !== undefined && { "content-type": "application/json" }),
          origin,
          cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join("; "),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      for (const line of response.headers.getSetCookie()) {
        const [, name = "", value = ""] = /^([^=]+)=([^;]*)/.exec(line) ?? [];
        if (value) cookies.set(name, value);
        else cookies.delete(name);
      }
      // Each test knows the shape it expects.
      return { status: response.status, body: (await response.json()) as any };
    };
    return {
      get: (path: string) => send("GET", path),
      post: (path: string, body: unknown = {}, origin?: string) => send("POST", path, body, origin),
    };
  }

  async function logInAs(role: Role, institutionId: string | null = null) {
    const id = randomUUID();
    const email = `${id}@example.test`;
    await db.insert(schema.users).values({ id, role, institutionId, email, name: "Test Person" });
    const { token, tokenHash } = createToken();
    await db.insert(schema.sessions).values({ userId: id, tokenHash, expiresAt: fromNow(DAY) });
    return { id, email, ...browser(new Map([["session", token]])) };
  }

  /** An approved college with a key and one staff member. */
  async function college() {
    const id = randomUUID();
    await db
      .insert(schema.institutions)
      .values({ id, name: `Test College ${id}`, status: "approved" });
    await replaceActiveKey(db, id, masterKey);
    return { id, staff: await logInAs("college_staff", id) };
  }

  return { db, browser, logInAs, college };
}

export const sampleFields = {
  studentName: "Priya",
  registerNumber: "TEST-001",
  degree: "B.E.",
  branch: "Computer Science",
  graduationYear: 2026,
  marks: 72,
};

const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest();

/** A pretend phone that can create and use one passkey. */
export function fakeDevice(origin = ORIGIN) {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const id = randomBytes(32);
  const jwk = publicKey.export({ format: "jwk" });
  let counter = 0;

  const authenticatorData = (flags: number, extra = Buffer.alloc(0)) => {
    const count = Buffer.alloc(4);
    count.writeUInt32BE(counter);
    return Buffer.concat([sha256(new URL(origin).hostname), Buffer.from([flags]), count, extra]);
  };
  const clientData = (type: string, challenge: string) =>
    Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  const answer = (response: Record<string, string>) => ({
    id: id.toString("base64url"),
    rawId: id.toString("base64url"),
    type: "public-key",
    clientExtensionResults: {},
    response,
  });

  return {
    create({ challenge }: { challenge: string }) {
      const coordinate = (value = "") => new Uint8Array(Buffer.from(value, "base64url"));
      const coseKey = isoCBOR.encode(
        new Map<number, number | Uint8Array<ArrayBuffer>>([
          [1, 2],
          [3, -7],
          [-1, 1],
          [-2, coordinate(jwk.x)],
          [-3, coordinate(jwk.y)],
        ]),
      );
      const idLength = Buffer.from([0, id.length]);
      const extra = Buffer.concat([Buffer.alloc(16), idLength, id, coseKey]);
      const attestation = isoCBOR.encode(
        new Map<string, unknown>([
          ["fmt", "none"],
          ["attStmt", new Map()],
          ["authData", new Uint8Array(authenticatorData(0x45, extra))],
        ]) as Parameters<typeof isoCBOR.encode>[0],
      );
      return answer({
        clientDataJSON: clientData("webauthn.create", challenge).toString("base64url"),
        attestationObject: Buffer.from(attestation).toString("base64url"),
      });
    },
    use({ challenge }: { challenge: string }) {
      counter += 1;
      const data = authenticatorData(0x05);
      const client = clientData("webauthn.get", challenge);
      const signature = sign("sha256", Buffer.concat([data, sha256(client)]), privateKey);
      return answer({
        clientDataJSON: client.toString("base64url"),
        authenticatorData: data.toString("base64url"),
        signature: signature.toString("base64url"),
      });
    },
  };
}
