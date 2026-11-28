# Implement n8n-nodes-bordfeed (CRAFT-9532)

Follow `/home/dev/worktrees/n8n-nodes-bordfeed/PLAN.md` exactly. The OpenAPI snapshot is `openapi.json` in the same directory. The brief is `BRIEF.md`.

You are Devin (free SWE-2.1) coding on dev-runner as user `dev`. Work only in `/home/dev/worktrees/n8n-nodes-bordfeed`.

## Decision

Build a local-only npm package `n8n-nodes-bordfeed`: a declarative Bordfeed node plus a programmatic Bordfeed Trigger, API-key credential, mocked unit tests, lint/build, and `npm pack`. Do not publish, do not add a git remote, do not create a GitHub repo, do not submit for n8n verification, do not call the live Bordfeed API with writes, and never print secrets.

## Findings

- Auth: `Authorization: Bearer <apiKey>`. Credential test: `GET https://bordfeed.com/api/v1/billing/balance`.
- Every request: `X-Bordfeed-Client: n8n-bordfeed/0.1.0` and `User-Agent: n8n-nodes-bordfeed/0.1.0`.
- Operations and trigger behaviour are specified in PLAN.md sections 5 and 6, including cursor-or-offset paging, ISO watermark + seen-id dedupe, first-poll default off, and `since=last_poll` opt-in only.
- `sort=newest` (PR #1712) is not live. TODOs only.
- No runtime dependencies. MIT. English only. No "beta". No em dashes (the Unicode character U+2014). No hard-coded coverage counts or prices.
- Logo: copy `/home/dev/repos/bordfeed/public/favicon.svg`.
- Tests mock HTTP only. Zero live Bordfeed or ATS calls.

## Scaffold

The worktree already has BRIEF.md, PLAN.md, and openapi.json. Scaffold into /tmp and rsync as in PLAN.md section 2. Inspect `npx -y @n8n/node-cli@latest new --help` for non-interactive flags first. If the CLI still prompts, feed answers on stdin: base URL `https://bordfeed.com/api/v1`, auth Bearer Token or API Key (you will replace the credential anyway). Then `npm install`. `git init -b main` if there is no repo. Never add a remote.

If `declarative/custom` cannot be made non-interactive, scaffold with `--template declarative/github-issues --skip-install` and replace the example files.

## Then implement PLAN.md

Delete starter example nodes/credentials once Bordfeed files replace them. Implement credential, shared helpers, declarative node, programmatic trigger, icons, README, LICENSE, tests, package.json metadata, and the starter publish.yml left in place but never run.

After code is in place, run (do not skip):

```
npm run lint
npm test
npm run build
npm pack
```

Fix failures. Stop after 3 failed fix rounds and write what failed in RESULT.md.

Optional: `npx -y @n8n/scan-community-package ./n8n-nodes-bordfeed-0.1.0.tgz`. If the scanner needs a published package, skip it and say so. Do not publish.

Skip live n8n smoke unless you find a key already on this machine. Reads only if so. Never print the key. Never create/update/export/trigger against prod.

If lint, tests, and build pass, make the local commits described in PLAN.md section 13. Never `--no-verify`. Never push.

## Pass/fail checklist

1. `npm run lint`, `npm test`, and `npm run build` all exit 0, and the tests make zero network calls.
2. `npm pack` produced `./n8n-nodes-bordfeed-0.1.0.tgz` (or the actual packed name) in the repo root. `package.json` has no `dependencies`, has keyword `n8n-community-node-package`, and is MIT.
3. All 8 operations exist and map to the right method and path. Get Feed Jobs pages by `next_cursor`, else `next_offset`, and honours `returnAll` and `limit`.
4. The credential sends `Authorization: Bearer`, tests with `GET /billing/balance`, and every request sends `X-Bordfeed-Client: n8n-bordfeed/0.1.0` and an honest User-Agent.
5. The trigger uses an ISO watermark plus seen-id dedupe in node static data, does not emit history on first poll by default, and never sends `since=last_poll` unless the opt-in option is on.
6. 402 errors show `error.message` and `topup_url`, 429 errors show retry seconds, and other 4xx errors show the API message and `request_id`.
7. No "beta", no em dashes, and no hard-coded counts or pricing in the package. The `sort=newest` TODO is present in code.
8. The git repo is local only: `git remote -v` is empty, nothing is published, and the verification submission is not done.

## When finished

Write `/home/dev/worktrees/n8n-nodes-bordfeed/RESULT.md` with:
- Operations list (resource/operation to endpoint)
- Trigger design summary
- Exact lint, test, build, and pack command output summaries (exit codes, test counts, tarball path and size)
- Checklist with pass/fail
- Scanner result or skip reason
- Commit SHAs if any
- Anything that did not work

Do not leave the tree half-built without RESULT.md.
