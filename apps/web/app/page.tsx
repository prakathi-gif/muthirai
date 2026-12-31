import { Suspense } from "react";
import { StatusLoading, SystemStatus } from "./system-status";

export default function HomePage() {
  return (
    <main className="mx-auto flex max-w-xl flex-col gap-10 px-5 py-16 sm:py-24">
      <header className="flex flex-col gap-4">
        <p className="font-serif text-lg text-seal">
          Muthirai <span lang="ta">முத்திரை</span>
        </p>
        <h1 className="font-serif text-4xl leading-tight text-balance sm:text-5xl">
          Certificates anyone can check
        </h1>
        <p className="text-lg text-muted">
          Colleges seal each certificate digitally. If even one mark is changed, the seal no longer
          matches.
        </p>
      </header>

      <section aria-labelledby="status-heading" className="border-t border-line pt-6">
        <h2 id="status-heading" className="mb-3 font-semibold">
          System status
        </h2>
        <Suspense fallback={<StatusLoading />}>
          <SystemStatus />
        </Suspense>
      </section>

      <footer className="text-sm text-muted">
        A student project. It is not an official government or university service.
      </footer>
    </main>
  );
}
