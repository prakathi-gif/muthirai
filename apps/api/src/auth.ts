import { schema } from "@muthirai/db";
import type { CurrentUser, SecretLink } from "@muthirai/shared";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { and, eq, gt, isNull, lt } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { z } from "zod";
import { audit } from "./audit.ts";
import { fail, readJson, type AppEnv, type Db, type Dependencies } from "./http.ts";
import { createToken, DAY, fromNow, hashToken, MINUTE } from "./tokens.ts";

const { authChallenges, institutions, passkeys, sessions, setupLinks, users } = schema;

const SESSION_COOKIE = "session";
const CHALLENGE_COOKIE = "challenge";
const SESSION_LENGTH = 7 * DAY;
const CHALLENGE_LENGTH = 5 * MINUTE;

const cookieOptions = (webOrigin: string) =>
  ({
    httpOnly: true, // page scripts cannot read it
    secure: webOrigin.startsWith("https:"),
    sameSite: "Lax",
    path: "/",
  }) as const;

/** Finds the logged-in user for every request. */
export const loadUser = ({ db }: Dependencies) =>
  createMiddleware<AppEnv>(async (c, next) => {
    c.set("user", null);
    const token = getCookie(c, SESSION_COOKIE);
    if (token) {
      const [row] = await db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          role: users.role,
          institutionId: users.institutionId,
          collegeName: institutions.name,
        })
        .from(sessions)
        .innerJoin(users, eq(users.id, sessions.userId))
        .leftJoin(institutions, eq(institutions.id, users.institutionId))
        .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, new Date())));
      c.set("user", row ?? null);
    }
    await next();
  });

/** Creates a one-time link for making a passkey. It replaces unused older links. */
export async function createSetupLink(db: Db, userId: string): Promise<SecretLink> {
  const { token, tokenHash } = createToken();
  const expiresAt = fromNow(7 * DAY);
  await db.delete(setupLinks).where(and(eq(setupLinks.userId, userId), isNull(setupLinks.usedAt)));
  await db.insert(setupLinks).values({ userId, tokenHash, expiresAt });
  return { path: `/setup#${token}`, expiresAt: expiresAt.toISOString() };
}

const tokenSchema = z.string().min(20).max(100);
// The library checks the contents. Here we only check the outer shape.
const passkeyResponse = z.looseObject({
  id: z.string().max(2000),
  rawId: z.string().max(2000),
  type: z.literal("public-key"),
  response: z.looseObject({ clientDataJSON: z.string() }),
  clientExtensionResults: z.looseObject({}),
});

export function authRoutes({ db, webOrigin }: Dependencies) {
  const app = new Hono<AppEnv>();
  const rpID = new URL(webOrigin).hostname;
  const cookies = cookieOptions(webOrigin);

  async function saveChallenge(c: Context, challenge: string, setupLinkId?: string) {
    await db.delete(authChallenges).where(lt(authChallenges.expiresAt, new Date()));
    const [row] = await db
      .insert(authChallenges)
      .values({ challenge, setupLinkId, expiresAt: fromNow(CHALLENGE_LENGTH) })
      .returning({ id: authChallenges.id });
    if (row) {
      setCookie(c, CHALLENGE_COOKIE, row.id, { ...cookies, maxAge: CHALLENGE_LENGTH / 1000 });
    }
  }

  /** Deleting while reading means a challenge can never be used twice. */
  async function takeChallenge(c: Context) {
    const id = z.uuid().safeParse(getCookie(c, CHALLENGE_COOKIE));
    deleteCookie(c, CHALLENGE_COOKIE, cookies);
    const [row] = id.success
      ? await db
          .delete(authChallenges)
          .where(and(eq(authChallenges.id, id.data), gt(authChallenges.expiresAt, new Date())))
          .returning()
      : [];
    if (!row) throw fail(400, "This took too long. Try again.");
    return row;
  }

  async function startSession(c: Context, tx: Db, userId: string) {
    const { token, tokenHash } = createToken();
    await tx.insert(sessions).values({ userId, tokenHash, expiresAt: fromNow(SESSION_LENGTH) });
    setCookie(c, SESSION_COOKIE, token, { ...cookies, maxAge: SESSION_LENGTH / 1000 });
  }

  async function findSetupLink(token: string) {
    const [row] = await db
      .select({ link: setupLinks, user: users })
      .from(setupLinks)
      .innerJoin(users, eq(users.id, setupLinks.userId))
      .where(
        and(
          eq(setupLinks.tokenHash, hashToken(token)),
          isNull(setupLinks.usedAt),
          gt(setupLinks.expiresAt, new Date()),
        ),
      );
    if (!row) throw fail(404, "This link was already used or has expired. Ask for a new one.");
    return row;
  }

  app.get("/me", (c) => {
    const user = c.get("user");
    if (!user) return c.json({ user: null });
    const { name, email, role, collegeName } = user;
    return c.json({ user: { name, email, role, collegeName } satisfies CurrentUser });
  });

  app.post("/setup/options", async (c) => {
    const { token } = await readJson(c, z.object({ token: tokenSchema }));
    const { link, user } = await findSetupLink(token);
    const options = await generateRegistrationOptions({
      rpName: "Muthirai",
      rpID,
      userID: new TextEncoder().encode(user.id),
      userName: user.email,
      userDisplayName: user.name,
      attestationType: "none",
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
    });
    await saveChallenge(c, options.challenge, link.id);
    return c.json({ options, name: user.name, email: user.email });
  });

  app.post("/setup/verify", async (c) => {
    const body = await readJson(c, z.object({ token: tokenSchema, response: passkeyResponse }));
    const challenge = await takeChallenge(c);
    const { link, user } = await findSetupLink(body.token);
    if (challenge.setupLinkId !== link.id) throw fail(400, "Open the link again.");

    const { verified, registrationInfo } = await verifyRegistrationResponse({
      response: body.response as unknown as RegistrationResponseJSON,
      expectedChallenge: challenge.challenge,
      expectedOrigin: webOrigin,
      expectedRPID: rpID,
      requireUserVerification: true,
    }).catch(() => ({ verified: false, registrationInfo: undefined }));
    if (!verified || !registrationInfo) throw fail(400, "The passkey could not be checked.");

    const { credential, credentialBackedUp } = registrationInfo;
    await db.transaction(async (tx) => {
      const used = await tx
        .update(setupLinks)
        .set({ usedAt: new Date() })
        .where(and(eq(setupLinks.id, link.id), isNull(setupLinks.usedAt)))
        .returning({ id: setupLinks.id });
      if (used.length === 0) throw fail(404, "This link was already used.");

      // A lost or stolen device must stop working.
      await tx.delete(passkeys).where(eq(passkeys.userId, user.id));
      await tx.delete(sessions).where(eq(sessions.userId, user.id));
      await tx.insert(passkeys).values({
        id: credential.id,
        userId: user.id,
        publicKey: Buffer.from(credential.publicKey),
        counter: credential.counter,
        transports: credential.transports,
        backedUp: credentialBackedUp,
      });
      await audit(tx, {
        action: "login.created",
        actorUserId: user.id,
        institutionId: user.institutionId,
      });
      await startSession(c, tx, user.id);
    });
    return c.json({ role: user.role });
  });

  app.post("/login/options", async (c) => {
    // No email needed: the device offers the passkeys it has for this site.
    const options = await generateAuthenticationOptions({ rpID, userVerification: "required" });
    await saveChallenge(c, options.challenge);
    return c.json({ options });
  });

  app.post("/login/verify", async (c) => {
    const { response } = await readJson(c, z.object({ response: passkeyResponse }));
    const challenge = await takeChallenge(c);
    const refused = () => fail(401, "This passkey is not known here. Ask for a new login link.");
    if (challenge.setupLinkId) throw refused();

    const [row] = await db
      .select({ passkey: passkeys, role: users.role })
      .from(passkeys)
      .innerJoin(users, eq(users.id, passkeys.userId))
      .where(eq(passkeys.id, response.id));
    if (!row) throw refused();

    const { verified, authenticationInfo } = await verifyAuthenticationResponse({
      response: response as unknown as AuthenticationResponseJSON,
      expectedChallenge: challenge.challenge,
      expectedOrigin: webOrigin,
      expectedRPID: rpID,
      requireUserVerification: true,
      credential: {
        id: row.passkey.id,
        publicKey: new Uint8Array(row.passkey.publicKey),
        counter: row.passkey.counter,
      },
    }).catch(() => ({ verified: false, authenticationInfo: undefined }));
    if (!verified || !authenticationInfo) throw refused();

    await db
      .update(passkeys)
      .set({ counter: authenticationInfo.newCounter, lastUsedAt: new Date() })
      .where(eq(passkeys.id, row.passkey.id));
    await startSession(c, db, row.passkey.userId);
    return c.json({ role: row.role });
  });

  app.post("/logout", async (c) => {
    const token = getCookie(c, SESSION_COOKIE);
    if (token) await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
    deleteCookie(c, SESSION_COOKIE, cookies);
    return c.json({ ok: true });
  });

  return app;
}
