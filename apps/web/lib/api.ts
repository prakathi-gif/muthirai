"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

/** An error with a message that is ready to show on the page. */
export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      ...(body !== undefined && {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    });
  } catch {
    throw new ApiError(0, "You seem to be offline. Check your connection and try again.");
  }
  const answer = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !answer) {
    throw new ApiError(
      response.status,
      answer?.error ?? "Muthirai is not answering. Try again in a minute.",
    );
  }
  return answer;
}

export const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong. Try again.";

/** Loads data for a page and keeps track of loading and errors. */
export function useApi<T>(path: string) {
  const [state, setState] = useState<{ path: string; data?: T; error?: ApiError }>({ path });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let current = true;
    api<T>(path).then(
      (data) => current && setState({ path, data }),
      (error: ApiError) => current && setState({ path, error }),
    );
    return () => {
      current = false; // ignore answers that arrive after leaving the page
    };
  }, [path, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const ready = state.path === path;
  return { data: ready ? state.data : undefined, error: ready ? state.error : undefined, reload };
}

/** Runs one action at a time, such as saving a form. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (problem) {
      setError(messageOf(problem));
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, run, setError };
}

const onHashChange = (notify: () => void) => {
  window.addEventListener("hashchange", notify);
  return () => window.removeEventListener("hashchange", notify);
};

/** The secret code after "#". Undefined until the page runs in the browser. */
export const useLinkCode = () =>
  useSyncExternalStore(
    onHashChange,
    () => window.location.hash.slice(1),
    () => undefined,
  );

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", { dateStyle: "long" });
export const formatTime = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
