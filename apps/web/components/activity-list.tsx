"use client";

import type { Activity } from "@muthirai/shared";
import { formatTime, useApi } from "../lib/api";
import { Empty, LoadError, Loading } from "./ui";

const actions: Record<string, string> = {
  "college.registered": "College registered",
  "college.approved": "College approved",
  "college.suspended": "College suspended",
  "login.created": "Passkey created",
  "login.link_created": "Login link created",
  "certificate.issued": "Certificate issued",
  "certificate.revoked": "Certificate revoked",
  "certificate.checked": "Certificate checked",
  "share_link.created": "Share link created",
  "share_link.cancelled": "Share link cancelled",
  "key.replaced": "Signing key replaced",
  "key.compromised": "Signing key reported stolen",
};

export function ActivityList({ path, showCollege }: { path: string; showCollege?: boolean }) {
  const { data, error, reload } = useApi<{ activity: Activity[] }>(path);
  if (error) return <LoadError error={error} retry={reload} />;
  if (!data) return <Loading />;
  if (data.activity.length === 0) {
    return (
      <Empty title="Nothing has happened yet">
        <p className="text-muted">Issued, checked and revoked certificates appear here.</p>
      </Empty>
    );
  }
  return (
    <ul className="divide-y divide-line border-y border-line">
      {data.activity.map((entry) => (
        <li key={entry.id} className="flex flex-wrap justify-between gap-x-6 py-3">
          <span>
            <span className="font-semibold">{actions[entry.action] ?? entry.action}</span>
            {entry.result && `: ${entry.result.replaceAll("-", " ")}`}
            {showCollege && entry.collegeName && `, ${entry.collegeName}`}
          </span>
          <span className="text-muted">
            {entry.actor ? `${entry.actor}, ` : ""}
            {formatTime(entry.createdAt)}
          </span>
        </li>
      ))}
    </ul>
  );
}
