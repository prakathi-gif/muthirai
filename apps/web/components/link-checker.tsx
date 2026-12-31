"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Field, Notice } from "./ui";

/** Takes the whole link, or only the code at the end of it. */
export function LinkChecker() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [error, setError] = useState(false);

  return (
    <form
      className="flex max-w-lg flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        const code = text.trim().split("#").at(-1) ?? "";
        if (!/^[\w-]{20,100}$/.test(code)) return setError(true);
        router.push(`/verify#${code}`);
      }}
    >
      <div className="flex flex-wrap items-end gap-3">
        <Field
          label="Certificate link"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setError(false);
          }}
          autoComplete="off"
          spellCheck={false}
          className="min-w-56 flex-1"
        />
        <Button type="submit">Check certificate</Button>
      </div>
      {error && (
        <Notice kind="error">Paste the full link you were given, including the part after #.</Notice>
      )}
    </form>
  );
}
