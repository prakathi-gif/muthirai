"use client";

import type { VerificationResult } from "@muthirai/shared";
import { useEffect, useState } from "react";
import { api, messageOf } from "../lib/api";
import { Seal } from "./seal";

/** A sample certificate. The visitor changes the marks and the real check runs. */
export function TamperDemo() {
  const [marks, setMarks] = useState("72");
  const [answer, setAnswer] = useState<{ marks: string; valid?: boolean; error?: string }>();

  useEffect(() => {
    const value = Number(marks);
    if (marks.trim() === "" || Number.isNaN(value) || value < 0 || value > 100) return;
    // Wait until typing stops, then ask the server.
    const timer = setTimeout(() => {
      api<{ result: VerificationResult }>("/demo", { marks: value }).then(
        ({ result }) => setAnswer({ marks, valid: result === "valid" }),
        (error) => setAnswer({ marks, error: messageOf(error) }),
      );
    }, 300);
    return () => clearTimeout(timer);
  }, [marks]);

  const current = answer?.marks === marks ? answer : undefined;
  const broken = answer?.valid === false;

  return (
    <section
      aria-label="Try to change a certificate"
      className="relative rounded-lg border border-line bg-sheet p-6 shadow-[0_18px_40px_-24px_rgb(18_51_43/0.5)] sm:p-8"
    >
      <p className="text-sm text-muted">Sample certificate, made-up student</p>
      <h2 className="mt-1 text-2xl font-bold">Priya</h2>
      <p>B.E. Computer Science, 2026</p>

      <div className="mt-8 flex items-end justify-between gap-6">
        <div>
          <label htmlFor="demo-marks" className="font-semibold">
            Marks (%)
          </label>
          <input
            id="demo-marks"
            type="number"
            min={0}
            max={100}
            value={marks}
            onChange={(event) => setMarks(event.target.value)}
            className="mt-1 block w-32 border-b-2 border-ink bg-transparent text-5xl font-bold"
          />
        </div>
        <Seal state={broken ? "broken" : "whole"} className="w-32 shrink-0 sm:w-40" />
      </div>

      <div role="status" className="mt-8 min-h-14 border-t border-line pt-4">
        {!current ? (
          <p className="text-muted">Checking the seal…</p>
        ) : current.error ? (
          <p className="text-wax-dark">{current.error}</p>
        ) : current.valid ? (
          <p>
            <strong className="text-good">✓ The seal matches.</strong> Now change the marks to 92.
          </p>
        ) : (
          <p>
            <strong className="text-wax-dark">✕ The seal is broken.</strong> The college signed 72,
            so any other number fails.
          </p>
        )}
      </div>
    </section>
  );
}
