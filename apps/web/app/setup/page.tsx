"use client";

import type { Role } from "@muthirai/shared";
import {
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
} from "@simplewebauthn/browser";
import { useRouter } from "next/navigation";
import { Button, Notice, PageTitle } from "../../components/ui";
import { api, useAction, useLinkCode } from "../../lib/api";
import { passkeyStep } from "../../lib/passkey";
import { homeFor } from "../../lib/roles";

export default function SetupPage() {
  const router = useRouter();
  const token = useLinkCode();
  const { busy, error, run } = useAction();

  const createPasskey = () =>
    run(async () => {
      const { options } = await api<{ options: PublicKeyCredentialCreationOptionsJSON }>(
        "/auth/setup/options",
        { token },
      );
      const response = await passkeyStep(() => startRegistration({ optionsJSON: options }));
      const { role } = await api<{ role: Role }>("/auth/setup/verify", { token, response });
      router.push(homeFor[role]);
    });

  return (
    <div className="max-w-prose">
      <PageTitle title="Create your passkey">
        A passkey lets you log in with your fingerprint, face or screen lock. Your fingerprint stays
        on your device and is never sent to us.
      </PageTitle>
      <div className="flex flex-col items-start gap-6">
        {token === "" ? (
          <Notice kind="error">This link is not complete. Open the full link you were sent.</Notice>
        ) : (
          <Button onClick={createPasskey} busy={busy}>
            Create passkey
          </Button>
        )}
        {error && <Notice kind="error">{error}</Notice>}
        <p className="text-muted">
          Use a device that only you unlock. If you had a passkey before, this one replaces it.
        </p>
      </div>
    </div>
  );
}
