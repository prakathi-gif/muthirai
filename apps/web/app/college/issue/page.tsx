"use client";

import { fieldLabels, fieldNames, type CsvRow } from "@muthirai/shared";
import Link from "next/link";
import { useRef, useState } from "react";
import { Button, Field, Notice, PageTitle } from "../../../components/ui";
import { api, useAction } from "../../../lib/api";

const example = [
  ["email", ...fieldNames].join(","),
  "priya@example.com,Priya,REG-001,B.E.,Computer Science,2026,72",
].join("\n");

export default function IssuePage() {
  return (
    <>
      <PageTitle title="Issue certificates">
        Check the details carefully. A sealed certificate cannot be edited, only revoked.
      </PageTitle>
      <div className="grid gap-12 lg:grid-cols-2">
        <SingleForm />
        <CsvUpload />
      </div>
    </>
  );
}

function SingleForm() {
  const { busy, error, run } = useAction();
  const [issuedTo, setIssuedTo] = useState<string>();
  const form = useRef<HTMLFormElement>(null);

  return (
    <section aria-labelledby="one">
      <h2 id="one" className="mb-5 text-xl font-bold">
        One student
      </h2>
      <form
        ref={form}
        className="grid gap-5 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault();
          setIssuedTo(undefined);
          const values = Object.fromEntries(new FormData(event.currentTarget));
          void run(async () => {
            await api("/college/certificates", values);
            setIssuedTo(String(values.studentName));
            form.current?.reset();
          });
        }}
      >
        <Field name="studentName" label={fieldLabels.studentName} required maxLength={100} />
        <Field name="email" type="email" label="Student email" required maxLength={200} />
        <Field name="registerNumber" label={fieldLabels.registerNumber} required maxLength={40} />
        <Field name="degree" label={fieldLabels.degree} required maxLength={100} />
        <Field name="branch" label={fieldLabels.branch} required maxLength={100} />
        <Field
          name="graduationYear"
          type="number"
          label={fieldLabels.graduationYear}
          min={1950}
          max={2100}
          required
        />
        <Field name="marks" type="number" step="any" min={0} max={100} label={fieldLabels.marks} required />
        <div className="flex flex-col items-start gap-4 sm:col-span-2">
          {error && <Notice kind="error">{error}</Notice>}
          {issuedTo && (
            <Notice kind="success">
              Certificate issued to {issuedTo}. <LoginLinkHint />
            </Notice>
          )}
          <Button type="submit" busy={busy}>
            Issue certificate
          </Button>
        </div>
      </form>
    </section>
  );
}

const LoginLinkHint = () => (
  <>
    New students need a login link from the{" "}
    <Link href="/college/students" className="underline underline-offset-4">
      Students page
    </Link>
    .
  </>
);

function CsvUpload() {
  const { busy, error, run } = useAction();
  const [file, setFile] = useState<{ csv: string; rows: CsvRow[] }>();
  const [issued, setIssued] = useState<number>();
  const wrong = file?.rows.filter((row) => row.errors.length > 0) ?? [];

  return (
    <section aria-labelledby="many" className="flex min-w-0 flex-col items-start gap-5">
      <h2 id="many" className="text-xl font-bold">
        Many students
      </h2>
      <p className="text-muted">
        Upload a CSV file with up to 1,000 rows. You see a preview first, and nothing is issued
        until you confirm.{" "}
        <a
          href={`data:text/csv;charset=utf-8,${encodeURIComponent(example)}`}
          download="muthirai-example.csv"
          className="text-ink underline underline-offset-4"
        >
          Download an example file
        </a>
      </p>
      <Field
        type="file"
        label="CSV file"
        accept=".csv,text/csv"
        className="w-full"
        onChange={(event) => {
          const chosen = event.target.files?.[0];
          setFile(undefined);
          setIssued(undefined);
          event.target.value = ""; // choosing the corrected file again must work
          if (!chosen) return;
          void run(async () => {
            const csv = await chosen.text();
            const { rows } = await api<{ rows: CsvRow[] }>("/college/certificates/check-csv", { csv });
            setFile({ csv, rows });
          });
        }}
      />
      {busy && !file && <p role="status">Checking the file…</p>}
      {error && <Notice kind="error">{error}</Notice>}
      {issued !== undefined && (
        <Notice kind="success">
          {issued} {issued === 1 ? "certificate" : "certificates"} issued. <LoginLinkHint />
        </Notice>
      )}

      {file && (
        <>
          {wrong.length > 0 ? (
            <Notice kind="error">
              {wrong.length} of {file.rows.length} rows need fixing. Correct them in your file and
              upload it again.
            </Notice>
          ) : (
            <Notice kind="success">All {file.rows.length} rows are ready to issue.</Notice>
          )}
          <Preview rows={wrong.length > 0 ? wrong : file.rows} />
          {wrong.length === 0 && (
            <Button
              busy={busy}
              onClick={() =>
                run(async () => {
                  const result = await api<{ issued: number }>("/college/certificates/import-csv", {
                    csv: file.csv,
                  });
                  setFile(undefined);
                  setIssued(result.issued);
                })
              }
            >
              {`Issue ${file.rows.length} ${file.rows.length === 1 ? "certificate" : "certificates"}`}
            </Button>
          )}
        </>
      )}
    </section>
  );
}

const PREVIEW_ROWS = 50;

function Preview({ rows }: { rows: CsvRow[] }) {
  return (
    <div
      className="max-h-96 w-full overflow-auto rounded-md border border-line bg-sheet"
      tabIndex={0}
      role="region"
      aria-label="Preview of the file"
    >
      <table className="w-full text-left text-sm">
        <thead className="sticky top-0 bg-sheet">
          <tr className="border-b border-line">
            {["Line", "Student", "Details", "Problems"].map((title) => (
              <th key={title} scope="col" className="px-3 py-2 font-semibold">
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, PREVIEW_ROWS).map((row) => (
            <tr key={row.line} className="border-b border-line align-top">
              <td className="px-3 py-2">{row.line}</td>
              <td className="px-3 py-2">
                {row.fields.studentName}
                <br />
                {row.email}
              </td>
              <td className="px-3 py-2">
                {row.fields.degree} {row.fields.branch}, {row.fields.graduationYear}, marks{" "}
                {row.fields.marks}
              </td>
              <td className="px-3 py-2">
                {row.errors.length === 0 ? (
                  "None"
                ) : (
                  <ul className="text-wax-dark">
                    {row.errors.map((problem) => (
                      <li key={problem}>✕ {problem}</li>
                    ))}
                  </ul>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > PREVIEW_ROWS && (
        <p className="px-3 py-2 text-muted">And {rows.length - PREVIEW_ROWS} more rows.</p>
      )}
    </div>
  );
}
