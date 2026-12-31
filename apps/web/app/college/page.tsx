"use client";

import type { CollegeCertificate, CollegeOverview } from "@muthirai/shared";
import { useEffect, useState } from "react";
import {
  Button,
  ButtonLink,
  ConfirmDialog,
  Empty,
  Field,
  LoadError,
  Loading,
  Notice,
  PageTitle,
} from "../../components/ui";
import { api, formatDate, useAction, useApi } from "../../lib/api";

export default function CertificatesPage() {
  const overview = useApi<CollegeOverview>("/college");
  const [typed, setTyped] = useState("");
  const [query, setQuery] = useState({ search: "", page: 1 });
  const list = useApi<{ certificates: CollegeCertificate[]; hasMore: boolean }>(
    `/college/certificates?${new URLSearchParams({ search: query.search, page: String(query.page) })}`,
  );
  const [revoking, setRevoking] = useState<CollegeCertificate>();

  useEffect(() => {
    const timer = setTimeout(
      () => setQuery((q) => (q.search === typed ? q : { search: typed, page: 1 })),
      300,
    );
    return () => clearTimeout(timer);
  }, [typed]);

  if (overview.error) return <LoadError error={overview.error} retry={overview.reload} />;
  const college = overview.data;
  if (!college) return <Loading />;

  return (
    <>
      <PageTitle title={college.name}>
        {college.certificates} certificates for {college.students} students. {college.revoked}{" "}
        revoked.
      </PageTitle>
      {college.status !== "approved" && (
        <div className="mb-8">
          <Notice kind="warning">
            {college.status === "pending"
              ? "Your college is waiting for approval. You can issue certificates after the platform admin has confirmed it."
              : "Your college is suspended. Its certificates show “Unknown issuer”. Contact the platform admin."}
          </Notice>
        </div>
      )}

      {college.certificates === 0 ? (
        <Empty title="No certificates yet">
          <p className="text-muted">Issue one with a form, or many at once from a CSV file.</p>
          {college.status === "approved" && (
            <ButtonLink href="/college/issue">Issue certificates</ButtonLink>
          )}
        </Empty>
      ) : (
        <>
          <Field
            label="Search by student name or email"
            type="search"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            className="mb-6 max-w-md"
          />
          {list.error ? (
            <LoadError error={list.error} retry={list.reload} />
          ) : !list.data ? (
            <Loading />
          ) : list.data.certificates.length === 0 ? (
            <p className="py-6 text-muted">No certificate matches “{query.search}”.</p>
          ) : (
            <ul className="divide-y divide-line border-y border-line">
              {list.data.certificates.map((certificate) => (
                <li
                  key={certificate.id}
                  className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-4"
                >
                  <div className="min-w-0">
                    <p className="font-semibold">
                      {certificate.fields.studentName}{" "}
                      <span className="font-normal text-muted">
                        ({certificate.fields.registerNumber})
                      </span>
                    </p>
                    <p className="break-words text-muted">
                      {certificate.fields.degree} {certificate.fields.branch},{" "}
                      {certificate.fields.graduationYear}. {certificate.email}
                    </p>
                  </div>
                  {certificate.revokedAt ? (
                    <p className="text-wax-dark">
                      <span aria-hidden="true">✕ </span>
                      Revoked on {formatDate(certificate.revokedAt)}
                      {certificate.revocationReason && `: ${certificate.revocationReason}`}
                    </p>
                  ) : (
                    <div className="flex items-center gap-4">
                      <span className="text-muted">Issued {formatDate(certificate.issuedAt)}</span>
                      <Button
                        look="quiet"
                        aria-label={`Revoke certificate of ${certificate.fields.studentName}`}
                        onClick={() => setRevoking(certificate)}
                      >
                        Revoke
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          {list.data && (query.page > 1 || list.data.hasMore) && (
            <nav aria-label="Pages" className="mt-6 flex items-center gap-4">
              <Button
                look="quiet"
                disabled={query.page === 1}
                onClick={() => setQuery((q) => ({ ...q, page: q.page - 1 }))}
              >
                Newer
              </Button>
              <span>Page {query.page}</span>
              <Button
                look="quiet"
                disabled={!list.data.hasMore}
                onClick={() => setQuery((q) => ({ ...q, page: q.page + 1 }))}
              >
                Older
              </Button>
            </nav>
          )}
        </>
      )}
      {revoking && (
        <RevokeDialog
          certificate={revoking}
          onClose={() => setRevoking(undefined)}
          onDone={() => {
            setRevoking(undefined);
            list.reload();
            overview.reload();
          }}
        />
      )}
    </>
  );
}

function RevokeDialog({
  certificate,
  onClose,
  onDone,
}: {
  certificate: CollegeCertificate;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const { busy, error, run } = useAction();
  return (
    <ConfirmDialog
      title={`Revoke the certificate of ${certificate.fields.studentName}?`}
      action="Revoke certificate"
      busy={busy}
      error={error}
      onClose={onClose}
      onConfirm={() =>
        run(async () => {
          await api(`/college/certificates/${certificate.id}/revoke`, { reason });
          onDone();
        })
      }
    >
      <p>Everyone who checks it will see that it was cancelled. This cannot be undone.</p>
      <Field
        label="Reason"
        hint="Only your college sees this."
        required
        minLength={3}
        maxLength={300}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
    </ConfirmDialog>
  );
}
