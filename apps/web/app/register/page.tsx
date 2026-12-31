"use client";

import type { SecretLink } from "@muthirai/shared";
import { useRouter } from "next/navigation";
import { Button, Field, Notice, PageTitle } from "../../components/ui";
import { api, useAction } from "../../lib/api";

export default function RegisterPage() {
  const router = useRouter();
  const { busy, error, run } = useAction();

  return (
    <div className="max-w-prose">
      <PageTitle title="Register your college">
        You create a passkey next. Your college can issue certificates after the platform admin has
        confirmed that it is genuine.
      </PageTitle>
      <form
        className="flex flex-col items-start gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          const form = Object.fromEntries(new FormData(event.currentTarget));
          void run(async () => {
            const { path } = await api<SecretLink>("/colleges", form);
            router.push(path);
          });
        }}
      >
        <Field name="collegeName" label="College name" required minLength={3} maxLength={150} className="w-full" />
        <Field name="staffName" label="Your name" autoComplete="name" required minLength={3} maxLength={150} className="w-full" />
        <Field name="email" type="email" label="Work email" autoComplete="email" required maxLength={200} className="w-full" />
        {error && <Notice kind="error">{error}</Notice>}
        <Button type="submit" busy={busy}>
          Register college
        </Button>
      </form>
    </div>
  );
}
