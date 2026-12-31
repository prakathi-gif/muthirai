// Lets an AI assistant check a Muthirai certificate link.
// The assistant only asks. The answer comes from the same API as the website.
import { fieldLabels, type Verification, type VerificationResult } from "@muthirai/shared";
import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";

const apiUrl = process.env.API_URL ?? "http://localhost:8787";

const meanings: Record<VerificationResult, string> = {
  valid: "VALID. The college signed these exact details and has not cancelled the certificate.",
  "signature-mismatch": "TAMPERED. The college's signature does not match this certificate.",
  "fields-mismatch": "TAMPERED. The details were changed after the college signed them.",
  revoked: "REVOKED. The college cancelled this certificate.",
  "link-expired": "EXPIRED LINK. The certificate was not checked. Ask the student for a new link.",
  "unknown-issuer": "UNKNOWN ISSUER. This college is not approved on Muthirai.",
  "link-not-found": "LINK NOT FOUND. No certificate has this link.",
};

function describe({ result, certificate, keyCompromised, revokedAt }: Verification): string {
  const lines = [meanings[result]];
  if (keyCompromised) {
    lines[0] = "WARNING. The seal matches, but the college reported its signing key as stolen.";
    lines.push("Do not rely on this certificate. Ask the college directly.");
  }
  if (revokedAt) lines.push(`Cancelled on: ${revokedAt}`);
  if (certificate) {
    lines.push(`Issued by: ${certificate.collegeName}`, `Issued on: ${certificate.issuedAt}`);
    for (const [name, value] of Object.entries(certificate.fields)) {
      lines.push(`${fieldLabels[name as keyof typeof fieldLabels]}: ${value}`);
    }
    if (certificate.someFieldsHidden) lines.push("The student chose to hide some details.");
    lines.push("This does not prove who sent the link. Confirm the person's identity separately.");
  }
  return lines.join("\n");
}

const server = new McpServer({ name: "muthirai", version: "1.0.0" });

server.registerTool(
  "verify_certificate",
  {
    title: "Verify certificate",
    description:
      "Checks a Muthirai certificate link and reports whether the certificate is genuine. " +
      "Read-only. Repeat the result as given and do not judge the certificate yourself.",
    inputSchema: z.object({
      link: z.string().max(500).describe("The full link, including the part after #"),
    }),
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  async ({ link }) => {
    const problem = (text: string) => ({
      isError: true,
      content: [{ type: "text" as const, text }],
    });
    // Only the code is sent, and only to our own API. The rest of the link is ignored.
    const token = link.trim().split("#").at(-1) ?? "";
    if (!/^[\w-]{20,100}$/.test(token)) {
      return problem("This is not a full certificate link. It must include the part after #.");
    }
    try {
      const response = await fetch(new URL("/verify", apiUrl), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) throw new Error(String(response.status));
      const verification = (await response.json()) as Verification;
      return { content: [{ type: "text" as const, text: describe(verification) }] };
    } catch {
      return problem("Muthirai could not be reached, so the certificate was NOT checked.");
    }
  },
);

await server.connect(new StdioServerTransport());
