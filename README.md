# Muthirai

**Change one mark on a certificate and its seal breaks.**

Muthirai (முத்திரை, Tamil for "seal") is a platform where colleges issue digital certificates that anyone can check in seconds. Students choose which details to share, and employers check them without an account.

![The home page. The marks on a sample certificate were changed from 72 to 92, and its seal is broken.](docs/home.png)

> A student project using made-up data. It is not an official government or university service.

## What it does

| Who | What they can do |
| --- | --- |
| **College staff** | Issue certificates one by one or up to 1,000 from a CSV file, revoke them, replace signing keys |
| **Students** | Share only chosen details through a link and QR code that expire |
| **Employers** | Open the link and see one clear result, without logging in |
| **Platform admin** | Approve genuine colleges and suspend others |
| **AI assistants** | Check a link through one read-only MCP tool |

Every check ends in one result: **Valid**, **Tampered**, **Revoked**, **Expired link** or **Unknown issuer**.

## How it works

```mermaid
flowchart LR
  B[Browser] --> W[Website<br/>Next.js]
  W -->|/api| A[API<br/>Hono]
  AI[AI assistant] --> M[MCP server] --> A
  A --> C[crypto package<br/>signs and checks]
  A --> D[(Neon Postgres)]
```

1. The college's details are turned into an **SD-JWT** ([RFC 9901](https://www.rfc-editor.org/rfc/rfc9901.html)). It contains a salted hash of each field, so any field can be hidden later without breaking the signature.
2. It is signed twice: with **Ed25519**, and with **ML-DSA-44**, which is designed to resist quantum computers. Both must match.
3. The check runs in a fixed order: link, issuer, both signatures, shared fields, revocation.

The second signature is Muthirai's own extension. It covers the exact bytes of the issuer-signed JWT and is stored next to it. It is not part of RFC 9901.

## Measured results

Run `pnpm measure` to repeat these. Measured on a laptop in India with the database in Singapore.

| Measurement | Result |
| --- | --- |
| Tampered certificates caught | 100 of 100 |
| Genuine certificates wrongly rejected | 0 of 100 |
| Seal check only (both signatures and all fields) | median 1.5 ms, p95 3.1 ms |
| Full check, including the cloud database | median 185 ms, p95 340 ms |
| Issuing 1,000 certificates | 3.6 seconds |

## Security choices

- **No passwords.** Login uses passkeys. Lost devices are handled with a one-time link that also removes the old passkey.
- **One college cannot reach another's data.** The college always comes from the login session, and the database refuses a certificate whose student or key belongs to another college.
- **Private keys are encrypted** with AES-256-GCM, and each one is locked to its own record.
- **Secret codes are stored only as hashes.** In links they come after `#`, which browsers never send to web servers.
- **Hidden details are never sent** to the person checking, not even their names.
- **No custom cryptography.** Signing and encryption use Node.js's built-in `node:crypto`.

## Limits

- It cannot tell if the college typed the wrong marks.
- It does not prove that the person sharing a link is the student.
- If a signing key is stolen, forged certificates look genuine until the college reports that key.
- Rate limits are kept in memory, so they are counted separately on each API server.

## Run it yourself

You need [Node.js](https://nodejs.org) 24.7 or newer, [pnpm](https://pnpm.io) and a Postgres database, such as a free [Neon](https://neon.com) project.

```bash
pnpm install
cp .env.example .env      # then fill in the values
pnpm db:migrate           # create the tables
pnpm seed                 # sample certificates, one for each result
pnpm create-admin you@example.com "Your Name"
pnpm dev                  # http://localhost:3000
```

| Command | What it does |
| --- | --- |
| `pnpm test` | Runs all tests. Database tests undo everything they change |
| `pnpm typecheck` | Checks the types in every package |
| `pnpm measure` | Repeats the measurements above |
| `pnpm check-proof file.json` | Checks a downloaded proof without the website |

### Use it from an AI assistant

Add this to the settings of any assistant that supports MCP servers. The API must be running.

```json
{
  "mcpServers": {
    "muthirai": {
      "command": "node",
      "args": ["/full/path/to/muthirai/apps/mcp/src/index.ts"],
      "env": { "API_URL": "http://localhost:8787" }
    }
  }
}
```

### Put it online

The website and the API are two services.

1. **API:** any Node.js 24 host. Install with `pnpm install`, start with `pnpm --filter @muthirai/api start`. Set `DATABASE_URL`, `MASTER_KEY` and `WEB_ORIGIN` (the website's full https address).
2. **Website:** any Next.js host. Set `API_URL` to the API's address **before building**, then build with `pnpm --filter @muthirai/web build`.
3. Set `TRUSTED_PROXY_HOPS` to the number of proxies in front of the API, so rate limits count real visitors.

## Project layout

```
apps/web          Website
apps/api          API, command-line tools and their tests
apps/mcp          Tool for AI assistants
packages/crypto   All signing and checking
packages/db       Tables and migrations
packages/shared   Certificate fields and types used by every part
```
