export type Health = "ok" | "database-down" | "api-unreachable";

/** Asks the API how it is. Never throws, so the page can always be shown. */
export async function getHealth(apiUrl: string): Promise<Health> {
  try {
    const response = await fetch(new URL("/health", apiUrl), {
      cache: "no-store",
      // Longer than the API's own 10 second wait for the database.
      signal: AbortSignal.timeout(12_000),
    });
    const answer = (await response.json()) as { database?: unknown } | null;
    if (answer?.database === "up") return "ok";
    if (answer?.database === "down") return "database-down";
    return "api-unreachable";
  } catch {
    return "api-unreachable";
  }
}
