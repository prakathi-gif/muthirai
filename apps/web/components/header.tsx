"use client";

import type { CurrentUser } from "@muthirai/shared";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { homeFor } from "../lib/roles";

const homeLabels = {
  platform_admin: "Colleges",
  college_staff: "My college",
  student: "My certificates",
};

export function Header() {
  const pathname = usePathname();
  const [user, setUser] = useState<CurrentUser | null>(null);
  // The login state can change whenever someone moves to another page.
  useEffect(() => {
    api<{ user: CurrentUser | null }>("/auth/me").then(
      (answer) => setUser(answer.user),
      () => setUser(null), // each page shows its own error
    );
  }, [pathname]);

  const link = "inline-flex min-h-11 items-center font-medium underline-offset-4 hover:underline";
  return (
    <header className="border-b border-line">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 px-5 py-2">
        <Link href="/" className="inline-flex min-h-11 items-center gap-2 text-xl font-bold">
          Muthirai
          <span lang="ta" className="font-medium text-wax">
            முத்திரை
          </span>
        </Link>
        <nav aria-label="Main" className="flex flex-wrap items-center gap-x-6">
          {user ? (
            <>
              <Link href={homeFor[user.role]} className={link}>
                {homeLabels[user.role]}
              </Link>
              <button
                type="button"
                className={link}
                onClick={async () => {
                  await api("/auth/logout", {}).catch(() => {});
                  // A full page load clears everything the last person saw.
                  window.location.assign("/");
                }}
              >
                Log out
              </button>
            </>
          ) : (
            <>
              <Link href="/register" className={link}>
                For colleges
              </Link>
              <Link href="/login" className={link}>
                Log in
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
