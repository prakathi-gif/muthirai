import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const code = "a".repeat(43);
let answer: { status: number; body: unknown };
let received: unknown;

// A stand-in for our API.
const api = createServer(async (request, response) => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk);
  received = { url: request.url, body: JSON.parse(Buffer.concat(chunks).toString()) };
  response.writeHead(answer.status, { "content-type": "application/json" });
  response.end(JSON.stringify(answer.body));
});
const client = new Client({ name: "test", version: "1.0.0" });

async function verify(link: string) {
  const result = await client.callTool({ name: "verify_certificate", arguments: { link } });
  const [content] = result.content as { text: string }[];
  return { isError: result.isError ?? false, text: content?.text ?? "" };
}

describe("verify_certificate", () => {
  beforeAll(async () => {
    await new Promise<void>((resolve) => api.listen(0, "127.0.0.1", resolve));
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [fileURLToPath(new URL("../src/index.ts", import.meta.url))],
        env: { API_URL: `http://127.0.0.1:${(api.address() as AddressInfo).port}` },
      }),
    );
  }, 20_000);
  afterAll(async () => {
    await client.close();
    api.close();
  });

  it("is the only tool, and is read-only", async () => {
    const { tools } = await client.listTools();
    expect(tools).toMatchObject([
      { name: "verify_certificate", annotations: { readOnlyHint: true } },
    ]);
  });

  it("passes on the API's answer", async () => {
    answer = {
      status: 200,
      body: {
        result: "valid",
        certificate: {
          collegeName: "Test College",
          issuedAt: "2026-01-01T00:00:00.000Z",
          fields: { degree: "B.E." },
          someFieldsHidden: true,
        },
      },
    };
    const { text, isError } = await verify(`https://muthirai.test/verify#${code}`);
    expect(isError).toBe(false);
    expect(text).toMatch(/^VALID/);
    expect(text).toContain("Degree: B.E.");
    expect(received).toEqual({ url: "/verify", body: { token: code } });
  });

  it("never calls a bad certificate valid", async () => {
    for (const result of ["fields-mismatch", "signature-mismatch", "revoked", "link-expired"]) {
      answer = { status: 200, body: { result } };
      expect((await verify(`x#${code}`)).text).not.toMatch(/valid/i);
    }
    answer = { status: 200, body: { result: "valid", keyCompromised: true } };
    expect((await verify(`x#${code}`)).text).toMatch(/^WARNING/);
  });

  it("says the certificate was not checked when the API fails or the link is cut", async () => {
    answer = { status: 500, body: {} };
    expect(await verify(`x#${code}`)).toMatchObject({
      isError: true,
      text: expect.stringContaining("NOT checked"),
    });
    expect(await verify("https://muthirai.test/verify")).toMatchObject({ isError: true });
  });
});
