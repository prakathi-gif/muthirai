"use client";

import type { Person, SecretLink } from "@muthirai/shared";
import { useState } from "react";
import {
  Button,
  Empty,
  LoadError,
  Loading,
  LoginLink,
  Notice,
  PageTitle,
} from "../../../components/ui";
import { api, useAction, useApi } from "../../../lib/api";

export default function StudentsPage() {
  const { data, error, reload } = useApi<{ students: Person[] }>("/college/students");
  const action = useAction();
  const [link, setLink] = useState<{ id: string; name: string; path: string }>();
  if (error) return <LoadError error={error} retry={reload} />;

  return (
    <>
      <PageTitle title="Students">
        Give each student a login link, for their first login or if they lose their device. Make sure
        you send it to the right person.
      </PageTitle>
      {action.error && (
        <div className="mb-6">
          <Notice kind="error">{action.error}</Notice>
        </div>
      )}
      {!data ? (
        <Loading />
      ) : data.students.length === 0 ? (
        <Empty title="No students yet">
          <p className="text-muted">Students are added when you issue their first certificate.</p>
        </Empty>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {data.students.map((student) => (
            <li key={student.id} className="flex flex-col gap-4 py-4">
              <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
                <div className="min-w-0">
                  <p className="font-semibold">{student.name}</p>
                  <p className="break-words text-muted">
                    {student.email}. {student.canLogIn ? "Has a passkey." : "No passkey yet."}
                  </p>
                </div>
                <Button
                  look="quiet"
                  aria-label={`Create login link for ${student.name}`}
                  busy={action.busy}
                  onClick={() =>
                    action.run(async () => {
                      const { path } = await api<SecretLink>(
                        `/college/students/${student.id}/login-link`,
                        {},
                      );
                      setLink({ id: student.id, name: student.name, path });
                    })
                  }
                >
                  Create login link
                </Button>
              </div>
              {link?.id === student.id && <LoginLink name={link.name} path={link.path} />}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
