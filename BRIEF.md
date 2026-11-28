# CRAFT-9532: n8n community node (build only, do not publish)

You are Opus 5.5 on dev-runner. Write a concrete implementation plan only. Do not implement the node, do not scaffold yet, do not publish anything.

Write the plan to `/home/dev/worktrees/n8n-nodes-bordfeed/PLAN.md`. The directory may already exist and may contain this brief plus `openapi.json`. If the directory does not exist, create it.

## Goal

Build a local-only git repo at `/home/dev/worktrees/n8n-nodes-bordfeed` for the npm package `n8n-nodes-bordfeed`. It is a Bordfeed n8n community node that is ready to meet n8n verification guidelines, but publishing is not approved.

Out of scope (do not do these, and say so in the plan):
- npm publish
- `npm run release`
- creating a GitHub repo (public or private)
- adding a git remote
- n8n Creator Portal verification submission
- any live write to the Bordfeed API
- printing secrets or API keys

## Product facts (from live OpenAPI, 28 Nov 2026)

Base URL: `https://bordfeed.com/api/v1`

Auth (both accepted):
- `Authorization: Bearer bf_live_...` (preferred; this is what docs tell users)
- `x-api-key: bf_live_...`

Optional client header, pattern `^[a-z0-9][a-z0-9._-]{0,31}/[0-9A-Za-z.+-]{1,32}$`:
- `X-Bordfeed-Client: n8n-bordfeed/0.1.0` (or the package version)
If the node sets a User-Agent, it must be honest (for example `n8n-nodes-bordfeed/0.1.0`). Never invent a browser UA.

Endpoints to map (resource / operation):

| Resource | Operation | Method path |
| --- | --- | --- |
| Job | Search | GET /jobs |
| Job | Get | GET /jobs/{id} |
| Feed | List | GET /feeds |
| Feed | Get | GET /feeds/{id} |
| Feed | Create | POST /feeds |
| Feed | Update | PATCH /feeds/{id} |
| Feed | Get jobs | GET /feeds/{id}/jobs |
| Feed | Export | GET /feeds/{id}/export |

Trigger: poll for new jobs in a feed, also using GET /feeds/{id}/jobs.

Pagination today:
- Date-sorted feeds return `pagination.next_cursor`. Pass it back as `cursor`.
- Search feeds (a `search` filter) are relevance-sorted and usually return `next_offset` with `next_cursor` null. Page with `offset`. Search feeds stop at offset 10000 (`pagination.truncated`).
- Get-feed-jobs must support cursor and offset paging that exists today, with n8n `returnAll` and `limit`.
- PR #1712 (`sort=newest` plus `next_cursor` for search feeds) is not live. Design without it. Leave a TODO in code and in the plan for adopting `sort=newest` later. Do not document sort=newest as if it were live.

`since=last_poll` is shared workspace state. The first page of a poll, an export, and MCP `poll_feed` all move it. The trigger must not use `since=last_poll` by default, because that would steal new jobs from the user's webhook, email digest, or other poller. Prefer `since=<ISO watermark>` plus local dedupe.

Useful job timestamps: `id`, `created_at`, `updated_at`, `first_visible_at`. Feed `since_field` enum: `first_visible`, `updated`, `created`. Default first_visible.

402 `insufficient_credits`: surface `error.message` and `error.topup_url` (also `balance_jobs`, `price_per_job_usd` when present).
429: surface `Retry-After` / `error.retry_after` cleanly.
401/4xx: use the API `error.message` and `request_id` when present.

Credential test request: a cheap authenticated read. Prefer `GET /billing/balance` (no job credit charge). Do not use `GET /health` as the credential test (it needs no key).

Create feed body may be filters, a template_id, or a description. Keep n8n fields usable: name plus either a filters JSON / common filter fields, or a description. Do not expose every possible filter field if that makes the form noisy; include the ones people will use (search, location, workplace_type, country_code, role_family or category, salary). Update is PATCH of optional fields.

Export formats: json, csv, html, markdown. Default json.

OpenAPI file is at `/home/dev/worktrees/n8n-nodes-bordfeed/openapi.json` after copy (and at https://bordfeed.com/api/openapi.json). Trust the file if present.

Logo assets on this machine: `/home/dev/repos/bordfeed/public/favicon.svg` and `/home/dev/repos/bordfeed/public/apple-touch-icon.png`. Copy and adapt to n8n icon sizes. Do not invent a new logo.

Docs links: https://bordfeed.com/docs and https://bordfeed.com/api/openapi.json. Signup with `https://bordfeed.com/?utm_source=n8n`.

Do not use the word "beta" anywhere in the package (name, README, node description, parameter help, comments, license banners). The live OpenAPI info text still says "public beta"; do not copy that sentence. Do not cite customer counts, MRR, traffic, or scraped sources as partners. If you mention coverage or pricing, re-check bordfeed.com and bordfeed.com/pricing (figures move). Safer to point at the site rather than hard-code counts.

No em dashes in docs, comments, README, or commit messages.

## Tooling

Current official path (Nov 2026 n8n docs):
- Scaffold with `npm create @n8n/node@latest` (the `@n8n/node-cli` / `n8n-node` tool). Inspect `n8n-node new --help` for non-interactive flags.
- Package name: `n8n-nodes-bordfeed`
- Keyword: `n8n-community-node-package`
- `@n8n/node-cli` 0.23.0 or later (needed later for provenance publish)
- Recommended shape for verification: declarative HTTP API node for actions, plus a programmatic-style trigger in the same package (declarative style does not support triggers). n8n allows this mix.
- No runtime dependencies (verification rule). Use n8n helpers (`this.helpers.httpRequest` / requestWithAuthentication). DevDependencies for test/lint/build are fine.
- MIT license
- English only
- No env var or filesystem access at runtime (icons are bundled assets, not runtime reads)
- README with credential setup, operations, and docs links
- Include the starter `.github/workflows/publish.yml` so a later provenance publish is ready, but never run the release or publish workflow
- Lint must pass (`npm run lint` and, if available, `npx @n8n/scan-community-package n8n-nodes-bordfeed` against the packed or built package)
- Tests: unit tests with mocked HTTP only. Zero live Bordfeed or ATS calls. The starter's test runner is fine (or vitest/node:test if the starter has none). Cover credential test, each operation's request shape at a high level, 402 topup_url, 429, cursor and offset paging for Get feed jobs, and trigger dedupe / watermark behaviour.
- Optional manual smoke in local n8n only if cheap. Never with a prod API key that writes. Reads are fine only if a key is already on this machine; never print it. Skip smoke if no key is present.
- `npm run build` and `npm pack` a tarball. Leave the tarball in the repo (for example `./n8n-nodes-bordfeed-0.1.0.tgz` or whatever version the pack produces) and record the path.

Repo is a fresh git repo, local only, under `/home/dev/worktrees/n8n-nodes-bordfeed`. Init git after the scaffold if the starter does not. Do not add a remote.

## Trigger design the plan must settle

Recommend and specify:
1. Watermark in `getWorkflowStaticData('node')` per feed id: last seen timestamp plus a bounded set of already-emitted job ids (to handle same-timestamp ties).
2. Query with `since=<watermark>` and a documented `since_field` (default first_visible, matching the API default).
3. Page with `next_cursor` when present, otherwise `next_offset`.
4. First poll behaviour: n8n convention (usually do not emit the entire historical feed; set the watermark and optionally offer "emit first poll" as an option, default off).
5. Why `since=last_poll` is opt-in at most, default off, with a clear warning if exposed.
6. A TODO for `sort=newest` once it is live, without calling it live now.
7. How 402 and 429 are raised to the n8n user on a poll.

## Plan format

PLAN.md must include:
1. Goal in one paragraph
2. Scaffold command (exact, non-interactive)
3. Package and file layout
4. Credential design (header, test request)
5. Resource/operation to endpoint table, including key parameters
6. Trigger design (watermark, dedupe, paging, first poll, last_poll warning, sort=newest TODO)
7. Error handling
8. Icons, README, license, package.json metadata
9. Test plan (file names and cases)
10. Verify commands: lint, tests, build, pack, optional scanner
11. What is deliberately not done (publish, GitHub, verification)
12. A 3-to-8 item pass/fail checklist the coder must satisfy
13. Commit guidance: one or a few local commits, no hooks that publish, no --no-verify if tests exist

Keep the plan small and implementable in one coding pass. Prefer the smallest design that meets verification rules and the operations list.

After writing PLAN.md, print the path and the checklist to stdout.
