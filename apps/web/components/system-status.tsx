import { connection } from "next/server";
import { getHealth, type Health } from "../lib/health";

const messages: Record<Health, { icon: string; title: string; detail: string }> = {
  ok: {
    icon: "✓",
    title: "Everything is working",
    detail: "The API is running and the database answered.",
  },
  "database-down": {
    icon: "!",
    title: "The database is not answering",
    detail: "The API is running, but certificates cannot be checked right now.",
  },
  "api-unreachable": {
    icon: "✕",
    title: "The API cannot be reached",
    detail: "Certificates cannot be checked right now.",
  },
};

export async function SystemStatus() {
  await connection(); // check on every visit, not once at build time
  const health = await getHealth(process.env.API_URL ?? "http://localhost:8787");
  const { icon, title, detail } = messages[health];

  return (
    <div className="flex gap-3">
      <span aria-hidden="true" className="w-5 text-center font-bold">
        {icon}
      </span>
      <div>
        <p className="font-medium">{title}</p>
        <p className="text-muted">{detail}</p>
        {health !== "ok" && (
          <a href="/status" className="mt-1 inline-block py-2 text-wax-dark underline underline-offset-4">
            Check again
          </a>
        )}
      </div>
    </div>
  );
}

export function StatusLoading() {
  return (
    <p role="status" className="flex gap-3 text-muted">
      <span aria-hidden="true" className="w-5 text-center">
        …
      </span>
      Checking the API and database
    </p>
  );
}
