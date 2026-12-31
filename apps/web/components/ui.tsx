"use client";

import Link from "next/link";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import type { ApiError } from "../lib/api";

const buttonStyles = {
  main: "bg-ink text-sheet hover:bg-good",
  quiet: "border border-ink/40 text-ink hover:border-ink hover:bg-sheet",
  danger: "bg-wax text-sheet hover:bg-wax-dark",
};
const buttonBase =
  "inline-flex min-h-11 items-center justify-center rounded-md px-5 py-2 font-semibold transition-colors disabled:opacity-60";

type Look = keyof typeof buttonStyles;

export function Button({
  look = "main",
  busy = false,
  children,
  className = "",
  ...props
}: ComponentProps<"button"> & { look?: Look; busy?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      disabled={busy || props.disabled}
      aria-busy={busy}
      className={`${buttonBase} ${buttonStyles[look]} ${className}`}
    >
      {busy ? "Working…" : children}
    </button>
  );
}

export function ButtonLink({ look = "main", ...props }: ComponentProps<typeof Link> & { look?: Look }) {
  return <Link {...props} className={`${buttonBase} ${buttonStyles[look]}`} />;
}

export function Field({
  label,
  hint,
  className = "",
  ...props
}: ComponentProps<"input"> & { label: string; hint?: string }) {
  const id = useId();
  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-muted">
          {hint}
        </p>
      )}
      <input
        id={id}
        aria-describedby={hint ? `${id}-hint` : undefined}
        {...props}
        className="min-h-11 rounded-md border border-ink/50 bg-sheet px-3 py-2 text-ink"
      />
    </div>
  );
}

const noticeStyles = {
  error: { icon: "✕", style: "border-wax text-wax-dark", role: "alert" },
  warning: { icon: "!", style: "border-warn text-warn", role: "status" },
  success: { icon: "✓", style: "border-good text-good", role: "status" },
} as const;

export function Notice({
  kind,
  children,
}: {
  kind: keyof typeof noticeStyles;
  children: ReactNode;
}) {
  const { icon, style, role } = noticeStyles[kind];
  return (
    <div role={role} className={`flex gap-3 rounded-md border-2 bg-sheet px-4 py-3 ${style}`}>
      <span aria-hidden="true" className="font-bold">
        {icon}
      </span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function Loading({ children = "Loading" }: { children?: ReactNode }) {
  return (
    <p role="status" className="py-6 text-muted">
      {children}…
    </p>
  );
}

/** Shown when a page's data could not be loaded. */
export function LoadError({ error, retry }: { error: ApiError; retry: () => void }) {
  return (
    <div className="flex flex-col items-start gap-4">
      <Notice kind="error">{error.message}</Notice>
      {error.status === 401 ? (
        <ButtonLink href="/login">Log in</ButtonLink>
      ) : (
        <Button look="quiet" onClick={retry}>
          Try again
        </Button>
      )}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-md border border-dashed border-muted px-6 py-8">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </div>
  );
}

export function PageTitle({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-col gap-2">
      <h1 className="text-3xl font-bold">{title}</h1>
      {children && <div className="max-w-prose text-muted">{children}</div>}
    </div>
  );
}

/** Asks before doing something that cannot be undone. */
export function ConfirmDialog({
  title,
  action,
  onConfirm,
  onClose,
  busy,
  error,
  children,
}: {
  title: string;
  action: string;
  onConfirm: () => void;
  onClose: () => void;
  busy: boolean;
  error: string | null;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // showModal keeps the keyboard inside the dialog and closes it with Escape.
  useEffect(() => dialog.current?.showModal(), []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={onClose}
      className="m-auto w-full max-w-md rounded-lg bg-sheet p-6 text-ink backdrop:bg-ink/60"
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          onConfirm();
        }}
      >
        <h2 id={titleId} className="text-xl font-bold">
          {title}
        </h2>
        {children}
        {error && <Notice kind="error">{error}</Notice>}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" look="danger" busy={busy}>
            {action}
          </Button>
          <Button look="quiet" onClick={() => dialog.current?.close()}>
            Keep it
          </Button>
        </div>
      </form>
    </dialog>
  );
}

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      look="quiet"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}
    >
      <span aria-live="polite">{copied ? "Copied" : label}</span>
    </Button>
  );
}

/** A one-time login link to pass on to someone. It is shown only once. */
export function LoginLink({ name, path }: { name: string; path: string }) {
  const url = `${window.location.origin}${path}`;
  return (
    <Notice kind="success">
      <div className="flex flex-col items-start gap-3 text-ink">
        <p>
          Send this link to {name}. It works once, for 7 days, and is not shown again. If they
          already had a passkey, using this link replaces it.
        </p>
        <code className="w-full break-all text-sm">{url}</code>
        <CopyButton text={url} label="Copy login link" />
      </div>
    </Notice>
  );
}
