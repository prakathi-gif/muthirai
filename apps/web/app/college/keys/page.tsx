"use client";

import type { CollegeKey } from "@muthirai/shared";
import { useState } from "react";
import {
  Button,
  ConfirmDialog,
  Empty,
  LoadError,
  Loading,
  PageTitle,
} from "../../../components/ui";
import { api, formatDate, useAction, useApi } from "../../../lib/api";

const statusText = {
  active: "In use for new certificates",
  retired: "Retired. Its certificates are still valid",
  compromised: "Reported stolen. Its certificates show a warning",
};

export default function KeysPage() {
  const { data, error, reload } = useApi<{ keys: CollegeKey[] }>("/college/keys");
  const { busy, error: actionError, run } = useAction();
  const [asking, setAsking] = useState<"replace" | CollegeKey>();
  if (error) return <LoadError error={error} retry={reload} />;

  const send = (path: string) =>
    run(async () => {
      await api(path, {});
      setAsking(undefined);
      reload();
    });
  const dialog = { busy, error: actionError, onClose: () => setAsking(undefined) };

  return (
    <>
      <PageTitle title="Signing keys">
        These keys make your college&apos;s seal. The secret part is stored encrypted and is never
        shown.
      </PageTitle>
      {!data ? (
        <Loading />
      ) : data.keys.length === 0 ? (
        <Empty title="No signing key yet">
          <p className="text-muted">Your first key is created when your college is approved.</p>
        </Empty>
      ) : (
        <>
          <ul className="mb-6 divide-y divide-line border-y border-line">
            {data.keys.map((key) => (
              <li key={key.id} className="flex flex-wrap items-center justify-between gap-4 py-4">
                <div>
                  <p className="font-semibold">{statusText[key.status]}</p>
                  <p className="text-muted">
                    Created on {formatDate(key.createdAt)}. Sealed {key.certificates} certificates.
                  </p>
                </div>
                {key.status !== "compromised" && (
                  <Button look="quiet" onClick={() => setAsking(key)}>
                    Report stolen
                  </Button>
                )}
              </li>
            ))}
          </ul>
          <Button onClick={() => setAsking("replace")}>Replace active key</Button>
        </>
      )}
      {asking === "replace" && (
        <ConfirmDialog
          {...dialog}
          title="Replace the active key?"
          action="Replace key"
          onConfirm={() => send("/college/keys/replace")}
        >
          <p>New certificates will use a new key. Certificates you already issued stay valid.</p>
        </ConfirmDialog>
      )}
      {asking && asking !== "replace" && (
        <ConfirmDialog
          {...dialog}
          title="Report this key as stolen?"
          action="Report stolen"
          onConfirm={() => send(`/college/keys/${asking.id}/compromised`)}
        >
          <p>
            All {asking.certificates} certificates sealed with it will show a warning. You will need
            to issue them again. This cannot be undone.
          </p>
        </ConfirmDialog>
      )}
    </>
  );
}
