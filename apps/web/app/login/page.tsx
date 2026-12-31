"use client";

import type { Role } from "@muthirai/shared";
import { startAuthentication, type PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/browser";
import { useRouter } from "next/navigation";
import { Button, Notice, PageTitle } from "../../components/ui";
import { api, useAction } from "../../lib/api";
import { passkeyStep } from "../../lib/passkey";
import { homeFor } from "../../lib/roles";

export default function LoginPage() {
  const router = useRouter();
  const { busy, error, run } = useAction();

  const logIn = () =>
    run(async () => {
      const { options } = await api<{ options: PublicKeyCredentialRequestOptionsJSON }>(
        "/auth/login/options",
        {},
      );
      const response = await passkeyStep(() => startAuthentication({ optionsJSON: options }));
      const { role } = await api<{ role: Role }>("/auth/login/verify", { response });
      router.push(homeFor[role]);
    });

  return (
    <div className="max-w-prose">
      <PageTitle title="Log in">
        Use your fingerprint, face or screen lock. There is no password.
      </PageTitle>
      <div className="flex flex-col items-start gap-6">
        <Button onClick={logIn} busy={busy}>
          Log in with a passkey
        </Button>
        {error && <Notice kind="error">{error}</Notice>}
        <div className="border-t border-line pt-6">
          <h2 className="font-semibold">First time here, or lost your device?</h2>
          <p className="mt-1 text-muted">
            Students: ask your college for a login link. College staff: ask the platform admin. The
            link lets you create a new passkey.
          </p>
        </div>
      </div>
    </div>
  );
}
