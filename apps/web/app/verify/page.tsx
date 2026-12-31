"use client";

import {
  fieldLabels,
  fieldNames,
  type SignedProof,
  type Verification,
  type VerificationResult,
} from "@muthirai/shared";
import { useEffect, useState } from "react";
import { LinkChecker } from "../../components/link-checker";
import { Seal, type SealState } from "../../components/seal";
import { Button, Loading, Notice, PageTitle } from "../../components/ui";
import { api, formatDate, messageOf, useLinkCode } from "../../lib/api";

const results: Record<
  VerificationResult,
  { seal: SealState; icon: string; title: string; detail: string; colour: string }
> = {
  valid: {
    seal: "whole",
    icon: "✓",
    title: "Valid",
    detail: "The college signed these exact details and has not cancelled the certificate.",
    colour: "text-good",
  },
  "signature-mismatch": {
    seal: "broken",
    icon: "✕",
    title: "Tampered",
    detail:
      "The college's signature does not match this certificate. Do not accept it. Ask the college directly.",
    colour: "text-wax-dark",
  },
  "fields-mismatch": {
    seal: "broken",
    icon: "✕",
    title: "Tampered",
    detail:
      "The details were changed after the college signed them. Do not accept it. Ask the college directly.",
    colour: "text-wax-dark",
  },
  revoked: {
    seal: "broken",
    icon: "✕",
    title: "Revoked",
    detail: "The college cancelled this certificate. Ask the college or the student for a new one.",
    colour: "text-wax-dark",
  },
  "link-expired": {
    seal: "empty",
    icon: "!",
    title: "Expired link",
    detail: "The student's link has ended. Ask them for a new one.",
    colour: "text-warn",
  },
  "unknown-issuer": {
    seal: "empty",
    icon: "!",
    title: "Unknown issuer",
    detail: "This college is not approved on Muthirai, so its certificates cannot be trusted here.",
    colour: "text-warn",
  },
  "link-not-found": {
    seal: "empty",
    icon: "!",
    title: "Link not found",
    detail: "No certificate has this link. Check that you copied all of it.",
    colour: "text-warn",
  },
};

export default function VerifyPage() {
  const code = useLinkCode();
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<{ code: string; data?: Verification; error?: string }>();

  useEffect(() => {
    if (!code) return;
    let current = true;
    api<Verification>("/verify", { token: code }).then(
      (data) => current && setAnswer({ code, data }),
      (error) => current && setAnswer({ code, error: messageOf(error) }),
    );
    return () => {
      current = false;
    };
  }, [code, attempt]);

  if (code === "") {
    return (
      <>
        <PageTitle title="Check a certificate">
          Paste the link you were given. You do not need an account.
        </PageTitle>
        <LinkChecker />
      </>
    );
  }
  const current = answer?.code === code ? answer : undefined;
  if (!current) return <Loading>Checking the certificate</Loading>;
  if (!current.data) {
    return (
      <div className="flex flex-col items-start gap-4">
        <Notice kind="error">{current.error} The certificate has not been checked.</Notice>
        <Button look="quiet" onClick={() => setAttempt((n) => n + 1)}>
          Check again
        </Button>
      </div>
    );
  }
  return <Result verification={current.data} />;
}

function Result({ verification }: { verification: Verification }) {
  const { result, certificate, keyCompromised, proof, revokedAt } = verification;
  const { seal, icon, title, detail, colour } = results[result];
  const stolenKey = result === "valid" && keyCompromised;

  return (
    <article className="mx-auto max-w-3xl rounded-lg border border-line bg-sheet p-6 shadow-[0_18px_40px_-24px_rgb(18_51_43/0.5)] sm:p-10">
      <div role="status" className="flex flex-col gap-6 sm:flex-row-reverse sm:justify-between">
        <Seal state={stolenKey ? "empty" : seal} className="w-32 shrink-0 sm:w-40" />
        <div>
          <h1 className={`text-4xl font-bold sm:text-5xl ${stolenKey ? "text-warn" : colour}`}>
            <span aria-hidden="true">{stolenKey ? "!" : icon} </span>
            {stolenKey ? "Check with the college" : title}
          </h1>
          <p className="mt-3 max-w-prose text-lg">
            {stolenKey
              ? "The seal matches, but the college reported the key that made it as stolen. Someone else could have made this certificate."
              : detail}
          </p>
          {revokedAt && <p className="mt-2 text-muted">Cancelled on {formatDate(revokedAt)}.</p>}
        </div>
      </div>

      {certificate && (
        <>
          <dl className="mt-8 grid gap-x-8 gap-y-5 border-t border-line pt-6 sm:grid-cols-2">
            {fieldNames.map((name) => {
              const value = certificate.fields[name];
              return value === undefined ? null : (
                <Detail key={name} label={fieldLabels[name]} value={value} />
              );
            })}
            <Detail label="Issued by" value={certificate.collegeName} />
            <Detail label="Issued on" value={formatDate(certificate.issuedAt)} />
          </dl>
          <div className="mt-6 flex flex-col gap-2 border-t border-line pt-6 text-muted">
            {certificate.someFieldsHidden && (
              <p>The student chose not to share every detail. Ask them if you need more.</p>
            )}
            <p>
              This check does not prove who sent you the link. Confirm the person&apos;s identity
              yourself.
            </p>
          </div>
          {proof && <ProofDownload proof={proof} />}
        </>
      )}
    </article>
  );
}

function Detail({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="text-lg font-semibold break-words">{value}</dd>
    </div>
  );
}

function ProofDownload({ proof }: { proof: SignedProof }) {
  return (
    <div className="mt-6">
      <Button
        look="quiet"
        onClick={() => {
          const file = new Blob([JSON.stringify(proof, null, 2)], { type: "application/json" });
          const url = URL.createObjectURL(file);
          const link = document.createElement("a");
          link.href = url;
          link.download = "muthirai-proof.json";
          link.click();
          URL.revokeObjectURL(url);
        }}
      >
        Download signed proof
      </Button>
      <p className="mt-2 text-sm text-muted">
        For your records. A developer can check both signatures in it without this website.
      </p>
    </div>
  );
}
