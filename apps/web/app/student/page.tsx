"use client";

import {
  fieldLabels,
  fieldNames,
  type FieldName,
  type SecretLink,
  type StudentCertificate,
} from "@muthirai/shared";
import { QRCodeSVG } from "qrcode.react";
import { useId, useState } from "react";
import {
  Button,
  ButtonLink,
  CopyButton,
  Empty,
  LoadError,
  Loading,
  Notice,
  PageTitle,
} from "../../components/ui";
import { api, formatDate, useAction, useApi } from "../../lib/api";

export default function StudentPage() {
  const { data, error, reload } = useApi<{ certificates: StudentCertificate[] }>(
    "/student/certificates",
  );
  if (error) return <LoadError error={error} retry={reload} />;
  return (
    <>
      <PageTitle title="My certificates">
        Choose what to share. The person who opens your link sees only those details.
      </PageTitle>
      {!data ? (
        <Loading />
      ) : data.certificates.length === 0 ? (
        <Empty title="No certificates yet">
          <p className="text-muted">
            They appear here when your college issues them. If one is missing, ask your college.
          </p>
        </Empty>
      ) : (
        <ul className="flex flex-col gap-10">
          {data.certificates.map((certificate) => (
            <Certificate key={certificate.id} certificate={certificate} reload={reload} />
          ))}
        </ul>
      )}
    </>
  );
}

function Certificate({
  certificate,
  reload,
}: {
  certificate: StudentCertificate;
  reload: () => void;
}) {
  const { fields, collegeName, issuedAt, revokedAt, links } = certificate;
  const { busy, error, run } = useAction();

  return (
    <li className="rounded-lg border border-line bg-sheet p-6 sm:p-8">
      <h2 className="text-2xl font-bold">
        {fields.degree} {fields.branch}
      </h2>
      <p className="text-muted">
        {collegeName}, issued on {formatDate(issuedAt)}
      </p>
      {revokedAt ? (
        <div className="mt-6">
          <Notice kind="error">
            Your college cancelled this certificate on {formatDate(revokedAt)}. Ask them why, or for
            a new one.
          </Notice>
        </div>
      ) : (
        <ShareForm certificate={certificate} onShared={reload} />
      )}

      {links.length > 0 && (
        <section aria-label="Working links" className="mt-8 border-t border-line pt-6">
          <h3 className="font-semibold">Working links</h3>
          {error && <Notice kind="error">{error}</Notice>}
          <ul className="mt-2 flex flex-col gap-3">
            {links.map((link) => (
              <li key={link.id} className="flex flex-wrap items-center justify-between gap-3">
                <span>
                  Shares {link.fields.map((name) => fieldLabels[name].toLowerCase()).join(", ")}.
                  Ends on {formatDate(link.expiresAt)}.
                </span>
                <Button
                  look="quiet"
                  busy={busy}
                  onClick={() =>
                    run(async () => {
                      await api(`/student/links/${link.id}/cancel`, {});
                      reload();
                    })
                  }
                >
                  Cancel link
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </li>
  );
}

const durations = [
  [7, "7 days"],
  [30, "30 days"],
  [90, "90 days"],
  [365, "1 year"],
] as const;

function ShareForm({
  certificate,
  onShared,
}: {
  certificate: StudentCertificate;
  onShared: () => void;
}) {
  const daysId = useId();
  // Marks and register number start hidden, so nobody shares them by accident.
  const [chosen, setChosen] = useState<FieldName[]>([
    "studentName",
    "degree",
    "branch",
    "graduationYear",
  ]);
  const [days, setDays] = useState(30);
  const [link, setLink] = useState<SecretLink>();
  const { busy, error, run } = useAction();

  if (link) {
    const url = `${window.location.origin}${link.path}`;
    return (
      <div className="mt-6 flex flex-col gap-6 border-t border-line pt-6 sm:flex-row">
        <div className="self-start bg-white p-3">
          <QRCodeSVG value={url} size={176} title="QR code for this certificate link" />
        </div>
        <div className="flex min-w-0 flex-col items-start gap-3">
          <h3 className="text-lg font-semibold">Your link is ready</h3>
          <p>
            It works until {formatDate(link.expiresAt)}. Copy it now, because it is not shown again.
          </p>
          <code className="break-all text-sm">{url}</code>
          <div className="flex flex-wrap gap-3">
            <CopyButton text={url} label="Copy link" />
            <ButtonLink href={link.path} look="quiet">
              See what they see
            </ButtonLink>
            <Button look="quiet" onClick={() => setLink(undefined)}>
              Create another
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <form
      className="mt-6 flex flex-col items-start gap-5 border-t border-line pt-6"
      onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          setLink(
            await api<SecretLink>(`/student/certificates/${certificate.id}/links`, {
              fields: chosen,
              days,
            }),
          );
          onShared();
        });
      }}
    >
      <fieldset className="w-full">
        <legend className="font-semibold">Details to share</legend>
        <div className="mt-2 grid gap-x-8 sm:grid-cols-2">
          {fieldNames.map((name) => {
            const shared = chosen.includes(name);
            return (
              <label key={name} className="flex min-h-12 items-center gap-3 border-b border-line py-2">
                <input
                  type="checkbox"
                  checked={shared}
                  onChange={() =>
                    setChosen(shared ? chosen.filter((n) => n !== name) : [...chosen, name])
                  }
                  className="size-5 shrink-0 accent-good"
                />
                <span className="min-w-0">
                  <span className="text-sm text-muted">
                    {fieldLabels[name]}
                    {!shared && " (hidden)"}
                  </span>
                  <span className="block font-semibold break-words">{certificate.fields[name]}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <div className="flex flex-col gap-1">
        <label htmlFor={daysId} className="font-semibold">
          Link works for
        </label>
        <select
          id={daysId}
          value={days}
          onChange={(event) => setDays(Number(event.target.value))}
          className="min-h-11 rounded-md border border-ink/50 bg-sheet px-3"
        >
          {durations.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {chosen.length === 0 && <p className="text-warn">Choose at least one detail to share.</p>}
      {error && <Notice kind="error">{error}</Notice>}
      <Button type="submit" busy={busy} disabled={chosen.length === 0}>
        Create share link
      </Button>
    </form>
  );
}
