import { z } from "zod";

export type Health = "ok" | "database-down" | "api-unreachable";

const healthResponse = z.object({ database: z.enum(["up", "down"]) });

/** Asks the API how it is. Never throws, so the page can always be shown. */
export async function getHealth(apiUrl: string): Promise<Health> {
  try {
    const response = await fetch(new URL("/health", apiUrl), {
      cache: "no-store",
      // Longer than the API's own 10 second wait for the database.
      signal: AbortSignal.timeout(12_000),
    });
    const { database } = healthResponse.parse(await response.json());
    return database === "up" ? "ok" : "database-down";
  } catch {
    return "api-unreachable";
  }
}
