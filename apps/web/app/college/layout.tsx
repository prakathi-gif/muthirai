"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

const pages = [
  ["/college", "Certificates"],
  ["/college/issue", "Issue"],
  ["/college/students", "Students"],
  ["/college/keys", "Signing keys"],
  ["/college/activity", "Activity"],
] as const;

export default function CollegeLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <>
      <nav aria-label="College" className="mb-10 flex flex-wrap gap-x-6 border-b border-line">
        {pages.map(([href, label]) => {
          const current = pathname === href;
          return (
            <Link
              key={href}
              href={href}
              aria-current={current ? "page" : undefined}
              className={`-mb-px inline-flex min-h-11 items-center border-b-3 ${
                current ? "border-wax font-semibold" : "border-transparent text-muted hover:text-ink"
              }`}
            >
              {label}
            </Link>
          );
        })}
      </nav>
      {children}
    </>
  );
}
