import type { Metadata } from "next";
import { Anek_Tamil } from "next/font/google";
import Link from "next/link";
import type { ReactNode } from "react";
import { Header } from "../components/header";
import "./globals.css";

// One typeface drawn for both Tamil and English. Served from our own site.
const anek = Anek_Tamil({
  subsets: ["latin", "tamil"],
  axes: ["wdth"],
  variable: "--font-anek",
});

export const metadata: Metadata = {
  title: { default: "Muthirai: certificates anyone can check", template: "%s | Muthirai" },
  description: "Colleges issue sealed digital certificates. Anyone can check them in seconds.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={anek.variable}>
      <body className="flex min-h-dvh flex-col bg-paper font-sans text-ink antialiased">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:m-2 focus:bg-sheet focus:px-4 focus:py-2"
        >
          Skip to content
        </a>
        <Header />
        <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-5 py-10 sm:py-14">
          {children}
        </main>
        <footer className="border-t border-line">
          <div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-x-6 gap-y-2 px-5 py-6 text-sm text-muted">
            <p>A student project. It is not an official government or university service.</p>
            <Link href="/status" className="underline underline-offset-4">
              System status
            </Link>
          </div>
        </footer>
      </body>
    </html>
  );
}
