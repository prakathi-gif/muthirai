import type { Metadata } from "next";
import { Suspense } from "react";
import { StatusLoading, SystemStatus } from "../../components/system-status";
import { PageTitle } from "../../components/ui";

export const metadata: Metadata = { title: "System status" };

export default function StatusPage() {
  return (
    <>
      <PageTitle title="System status" />
      <Suspense fallback={<StatusLoading />}>
        <SystemStatus />
      </Suspense>
    </>
  );
}
