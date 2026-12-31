"use client";

import type { AdminCollege, SecretLink } from "@muthirai/shared";
import { useState } from "react";
import { ActivityList } from "../../components/activity-list";
import { Button, ConfirmDialog, Empty, LoadError, Loading, LoginLink, Notice, PageTitle } from "../../components/ui";
import { api, formatDate, useAction, useApi } from "../../lib/api";

const statusText = { pending: "Waiting for approval", approved: "Approved", suspended: "Suspended" };

export default function AdminPage() {
  const { data, error, reload } = useApi<{ colleges: AdminCollege[] }>("/admin/colleges");
  if (error) return <LoadError error={error} retry={reload} />;

  return (
    <>
      <PageTitle title="Colleges">
        Approve a college only after you have confirmed, outside this website, that the person who
        registered works there.
      </PageTitle>
      {!data ? (
        <Loading />
      ) : data.colleges.length === 0 ? (
        <Empty title="No colleges yet">
          <p className="text-muted">Colleges appear here after they register.</p>
        </Empty>
      ) : (
        <ul className="flex flex-col gap-4">
          {data.colleges.map((college) => (
            <College key={college.id} college={college} reload={reload} />
          ))}
        </ul>
      )}
      <h2 className="mt-14 mb-4 text-2xl font-bold">Recent activity</h2>
      <ActivityList path="/admin/activity" showCollege />
    </>
  );
}

function College({ college, reload }: { college: AdminCollege; reload: () => void }) {
  const { busy, error, run } = useAction();
  const [confirming, setConfirming] = useState(false);
  const [link, setLink] = useState<{ name: string; path: string }>();

  const setStatus = (status: "approved" | "suspended") =>
    run(async () => {
      await api(`/admin/colleges/${college.id}/status`, { status });
      setConfirming(false);
      reload();
    });

  return (
    <li className="rounded-lg border border-line bg-sheet p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">{college.name}</h2>
          <p className="text-muted">
            {statusText[college.status]}. Registered on {formatDate(college.createdAt)}.{" "}
            {college.certificates} certificates.
          </p>
        </div>
        {college.status === "approved" ? (
          <Button look="quiet" onClick={() => setConfirming(true)}>
            Suspend college
          </Button>
        ) : (
          <Button busy={busy} onClick={() => setStatus("approved")}>
            Approve college
          </Button>
        )}
      </div>
      <ul className="mt-4 flex flex-col gap-2 border-t border-line pt-4">
        {college.staff.map((person) => (
          <li key={person.id} className="flex flex-wrap items-center justify-between gap-3">
            <span className="min-w-0 break-words">
              {person.name}, {person.email}
              {!person.canLogIn && <span className="text-muted"> (no passkey yet)</span>}
            </span>
            <Button
              look="quiet"
              busy={busy}
              onClick={() =>
                run(async () => {
                  const { path } = await api<SecretLink>(`/admin/staff/${person.id}/login-link`, {});
                  setLink({ name: person.name, path });
                })
              }
            >
              Create login link
            </Button>
          </li>
        ))}
      </ul>
      {link && (
        <div className="mt-4">
          <LoginLink {...link} />
        </div>
      )}
      {error && !confirming && (
        <div className="mt-4">
          <Notice kind="error">{error}</Notice>
        </div>
      )}
      {confirming && (
        <ConfirmDialog
          title={`Suspend ${college.name}?`}
          action="Suspend college"
          busy={busy}
          error={error}
          onConfirm={() => setStatus("suspended")}
          onClose={() => setConfirming(false)}
        >
          <p>
            All of its certificates will show &quot;Unknown issuer&quot; until you approve the
            college again.
          </p>
        </ConfirmDialog>
      )}
    </li>
  );
}
