import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Check a certificate",
  robots: { index: false }, // shared certificates do not belong in search results
};

export default function VerifyLayout({ children }: { children: ReactNode }) {
  return children;
}
