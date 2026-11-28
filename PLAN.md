# CRAFT-9532: n8n-nodes-bordfeed implementation plan

Status: plan only. Nothing is scaffolded, built, or published yet.

## 1. Goal

Build a local-only git repo at `/home/dev/worktrees/n8n-nodes-bordfeed` that holds the npm package `n8n-nodes-bordfeed`. It ships two nodes. **Bordfeed** is a declarative HTTP node for the Job and Feed operations. **Bordfeed Trigger** is a programmatic polling trigger that emits new jobs from a saved feed. The package has to meet the n8n community node verification rules: no runtime dependencies, MIT license, English only, no env or filesystem access at runtime, passing lint and scanner, and a README. It also has to pass unit tests that mock all HTTP, and it ends as a packed tarball in the repo. Nothing is published, pushed, or submitted.

Facts checked against `openapi.json` (28 Nov 2026) and `@n8n/node-cli` 0.58.8 on npm (newer than the 0.23.0 minimum):
- Security schemes: `Authorization: Bearer ...` (`apiKey`) and `x-api-key` (`apiKeyHeader`).
- `X-Bordfeed-Client` is an optional header, pattern `^[a-z0-9][a-z0-9._-]{0,31}/[0-9A-Za-z.+-]{1,32}$`.
- `GET /feeds/{id}/jobs` params: `cursor`, `offset` (0-10000), `since` (ISO or `last_poll`), `since_field`, `status` (closed|expired), `include`, `facets`, `limit` (1-100, default 20), and the `Idempotency-Key` header.
- `FeedPagination`: `limit`, `has_more`, `next_cursor` (string|null), `next_offset` (int|null), `truncated`.
- `GET /jobs` params: `query`, `company`, `workplace_type[]`, `country_code[]`, `location`, `role_family[]`, `remote_region`, `salary_currency`, `salary_unit`, `added_since`, `has_salary`, `min_salary_usd`, `limit` (1-100), `offset` (0-1000). The response is `JobSummary[]` with `Pagination`.
- `GET /feeds/{id}/export` params: `format` (json|csv|html|markdown, default json), `since`, `since_field`, `status`, `include`, `limit` (1-1000, default 1000), `Idempotency-Key`.
- Error body: `{ error: { code, message, errors?, retry_after?, balance_jobs?, price_per_job_usd?, topup_url? }, docs_url, request_id }`.
- `GET /billing/balance` returns `{ data: { balance_jobs, plan, price_per_job_usd, topup_url } }`.
- Job timestamps: `id`, `created_at`, `updated_at`, `first_visible_at`.

## 2. Scaffold command (exact, non-interactive)

The target directory already holds `BRIEF.md`, `openapi.json`, and `PLAN.md`, so scaffold into a temp dir and copy across:

```bash
cd /tmp && rm -rf n8n-scaffold && mkdir n8n-scaffold && cd n8n-scaffold
npx -y @n8n/node-cli@latest new n8n-nodes-bordfeed --template declarative/custom --skip-install
# If the CLI still prompts (declarative/custom may ask for base URL / auth), answer:
#   base URL: https://bordfeed.com/api/v1    auth: API key
rsync -a --ignore-existing /tmp/n8n-scaffold/n8n-nodes-bordfeed/ /home/dev/worktrees/n8n-nodes-bordfeed/
cd /home/dev/worktrees/n8n-nodes-bordfeed
npm install
git init -b main   # only if the starter did not create .git; never add a remote
```

Pin `@n8n/node-cli` in devDependencies at `^0.58.8` (it must be >= 0.23.0). Delete the starter's example node and credential files once the Bordfeed ones replace them.

## 3. Package and file layout

```
n8n-nodes-bordfeed/
  package.json
  LICENSE.md                      MIT
  README.md
  CHANGELOG.md                    0.1.0 entry
  PLAN.md  BRIEF.md  openapi.json (kept for reference; excluded from the npm "files" list)
  .github/workflows/publish.yml   starter file, unchanged; never triggered
  credentials/
    BordfeedApi.credentials.ts
  icons/  (or wherever the starter expects: nodes/Bordfeed/)
    bordfeed.svg  bordfeed.dark.svg
  nodes/Bordfeed/
    Bordfeed.node.ts              declarative, resources Job + Feed
    Bordfeed.node.json            codex (categories: Data & Storage / Utility, docs links)
    BordfeedTrigger.node.ts       programmatic poll trigger
    BordfeedTrigger.node.json
    resources/job.ts              Job operations + fields
    resources/feed.ts             Feed operations + fields
    shared/constants.ts           BASE_URL, PACKAGE_VERSION, CLIENT_HEADER
    shared/errors.ts              toBordfeedError(): NodeApiError with message/topup_url/retry
    shared/paginate.ts            cursor-or-offset paginator (used by node and trigger)
    shared/hooks.ts               postReceive: checkError, exportOutput
    shared/watermark.ts           pure functions for trigger state (easy to unit test)
  test/
    credentials.test.ts
    job.test.ts
    feed.test.ts
    paginate.test.ts
    errors.test.ts
    trigger.test.ts
    version.test.ts
```

`PACKAGE_VERSION` is a hard-coded constant in `shared/constants.ts` so runtime code never reads `package.json`. `version.test.ts` asserts it equals `package.json` `version`.

## 4. Credential design

`BordfeedApi` (`name: 'bordfeedApi'`, displayName `Bordfeed API`, `documentationUrl: 'https://bordfeed.com/docs'`):
- One property `apiKey` (string, `typeOptions: { password: true }`, required). Description: "Create a key in the Bordfeed dashboard under API Keys. Starts with bf_live_." Include a notice with the signup link `https://bordfeed.com/?utm_source=n8n`.
- No base URL field. `https://bordfeed.com/api/v1` is fixed in code.
- `authenticate: { type: 'generic', properties: { headers: { Authorization: '=Bearer {{$credentials.apiKey}}' } } }`. Only send the Bearer header, never both.
- `test: { request: { baseURL: 'https://bordfeed.com/api/v1', url: '/billing/balance', method: 'GET' } }`. This read costs no job credits. Do not use `/health`, because it needs no key.

Every request (node `requestDefaults` and trigger calls) sends:
- `X-Bordfeed-Client: n8n-bordfeed/0.1.0` (built from `PACKAGE_VERSION`, so it matches the pattern)
- `User-Agent: n8n-nodes-bordfeed/0.1.0`
- `Accept: application/json` (export overrides it per format)

## 5. Resource / operation to endpoint table

Node: `Bordfeed`, declarative. `requestDefaults: { baseURL, headers, ignoreHttpStatusErrors: true }`. A shared `postReceive` `checkError` hook turns non-2xx responses into `NodeApiError` (see section 7). Check that `ignoreHttpStatusErrors` plus postReceive gives the full response with `statusCode` in the installed `n8n-workflow`. If it does not, keep n8n's default HTTP error and map the body through `toBordfeedError()` in a small shared request helper instead.

Array query params (`workplace_type`, `country_code`, `role_family`) use OpenAPI default form/explode, so send them as repeated keys (`arrayFormat: 'repeat'`; check what the helper emits in a test).

| Resource | Operation | Method path | Key parameters (n8n fields) | Output |
| --- | --- | --- | --- | --- |
| Job | Search | GET /jobs | `query`, Additional Fields: `company`, `location`, `workplace_type` (multiOptions remote/hybrid/on-site), `country_code` (string, comma list to array), `role_family` (multiOptions from enum), `remote_region`, `has_salary`, `min_salary_usd`, `added_since`; `returnAll` + `limit` | one item per `data[]`; returnAll pages by `next_offset` (cap 1000) |
| Job | Get | GET /jobs/{id} | `jobId`, option `include` (description_html) | `data` object. Help text: costs 1 credit per new job |
| Feed | List | GET /feeds | none | one item per `data[]` |
| Feed | Get | GET /feeds/{id} | `feedId` | `data` object |
| Feed | Create | POST /feeds | `name` (required), `mode` options: `filters` / `description` / `template`. filters: `search`, `location`, `workplace_type[]`, `country_code[]`, `role_family[]`, `category[]`, `salary_min`, `salary_max`, `salary_currency`, `min_salary_usd`, `has_salary`, plus `filtersJson` (JSON, merged last, for anything else). description: `description` text. template: `template_id`. Option `since_field` | `data` object |
| Feed | Update | PATCH /feeds/{id} | `feedId`, Update Fields (all optional): `name`, `description`, `enabled`, `since_field`, `filtersJson` | `data` object; send only the fields that are set |
| Feed | Get Jobs | GET /feeds/{id}/jobs | `feedId`, `returnAll`, `limit` (1-100 page, total when not returnAll), Options: `since` (dateTime), `since_field`, `status`, `include` | one item per job; paging in section 5a |
| Feed | Export | GET /feeds/{id}/export | `feedId`, `format` (json default, csv, html, markdown), Options: `since`, `since_field`, `status`, `limit` (1-1000) | json: one item per job. Others: one item `{ format, content }` with the raw text (`json: false`, `encoding: 'text'`) |

Feed `feedId` and the trigger `feedId` use `resourceLocator` with a `list` mode (loadOptions from `GET /feeds`, which is free) plus an `id` mode. Fall back to `options` + `loadOptionsMethod` if the declarative listSearch is awkward.

Do not expose `since=last_poll` on Get Jobs or Export. A help note on `since` says manual exports with no `since` do not move the shared poll marker. Also check the openapi wording before writing that note. If export always moves it, say "Export moves the feed's shared last_poll marker" instead.

### 5a. Get Jobs paging (`shared/paginate.ts`)

`routing.operations.pagination` is a custom function using `this.makeRoutingRequest`:
1. Request page 1 with `limit = returnAll ? 100 : min(limit, 100)`.
2. Collect `data[]`. Stop if `!returnAll && collected >= limit` (slice to `limit`).
3. If `pagination.next_cursor` is set, the next request sends `cursor=next_cursor` and no offset.
4. Else if `pagination.next_offset` is a number, the next request sends `offset=next_offset` and no cursor.
5. Else stop. If `pagination.truncated` is true, log a node warning (`this.logger.warn`): "Search feeds stop at offset 10000; narrow the feed filters to see more."
6. Hard safety cap of 200 pages.

`// TODO(sort=newest): once PR #1712 ships, search feeds can page by next_cursor with sort=newest. Adopt it here and in the trigger. Not live as of 28 Nov 2026.`

## 6. Trigger design (`BordfeedTrigger`)

Programmatic `INodeType` with `polling: true` and `poll()`. Parameters:
- `feedId` (resourceLocator, required)
- `sinceField`: first_visible (default) | updated | created. Help: "Which job timestamp counts as new. Matches the API default."
- Options collection:
  - `emitOnFirstPoll` (boolean, default false). "Emit jobs already in the feed on the first poll. Off: the first poll only records a starting point."
  - `maxJobsPerPoll` (number, default 100, max 1000). This bounds credit spend.
  - `includeClosed`: not exposed (active only).
  - `useSharedLastPoll` (boolean, default false), with a `notice` shown when it is true: "since=last_poll is shared by every consumer of this feed (webhooks, email digests, exports, MCP poll_feed, other pollers). Turning this on means this trigger and those consumers take new jobs from each other. Leave off unless this workflow is the only consumer."

Credits: help text says polling returns full jobs, and each new job costs 1 credit, charged once per organization.

### State (`getWorkflowStaticData('node')`)

```ts
state.feeds[feedId] = {
  watermark: string,   // ISO timestamp; max seen value of the since_field timestamp
  sinceField: 'first_visible' | 'updated' | 'created',
  seen: string[],      // job ids emitted with timestamp >= watermark - OVERLAP, max 2000, FIFO
}
```
Keyed by feed id so changing the feed starts fresh. If `sinceField` changes, reset that feed's entry (first-poll behaviour again).

Timestamp field map: `first_visible -> first_visible_at`, `updated -> updated_at`, `created -> created_at`. If a job has no value for that field, fall back to `created_at`.

### Poll algorithm

1. Manual mode (`this.getMode() === 'manual'`): fetch one page (`limit=5`, no `since`) and return it so the user sees sample data. Do not read or write state, and never use `last_poll` here.
2. No state for this feed (first activated poll):
   - `emitOnFirstPoll` false: fetch page 1 with `limit=1` to read the newest timestamp. Set watermark to that timestamp, or to `new Date().toISOString()` if the feed is empty. Store seen ids from that page and return `null`.
   - `emitOnFirstPoll` true: run step 3 with no `since`, capped by `maxJobsPerPoll`.
3. Normal poll: `since = watermark - OVERLAP` (OVERLAP = 5 minutes; this absorbs clock skew and same-timestamp ties), `since_field = sinceField`, `limit = min(100, remaining)`. Page with `next_cursor` when present, else `next_offset`, else stop (shared paginator). Stop at `maxJobsPerPoll`.
4. Dedupe: drop jobs whose id is in `seen`. Emit the rest as items.
5. Advance state only after every request has succeeded:
   - `seen` += emitted ids, prune ids older than `watermark - OVERLAP`, cap at 2000.
   - If pagination was exhausted, watermark = max(watermark, max timestamp of fetched jobs).
   - If the poll stopped at `maxJobsPerPoll` or `truncated`, keep the old watermark so the next poll re-reads that window. Already-received jobs are not charged again, and dedupe drops them. Log a warning suggesting a shorter poll interval or a higher cap.
   - Build the new state object and assign it at the end. An exception leaves the old state untouched.
6. Send `Idempotency-Key: n8n-<feedId first 8 chars>-<watermark ISO with chars outside [A-Za-z0-9_.:-] stripped>-p<page>`. It must match `^[A-Za-z0-9_.:-]{1,128}$`. A retried poll is then not charged twice.
7. Return `[items]` or `null` if nothing new.

`useSharedLastPoll` true: send `since=last_poll` on page 1 only, then follow cursor/offset. Skip the watermark but still apply `seen` dedupe.

Why `last_poll` is opt-in: the marker is workspace-level state on the feed. The first page of any poll, any export, and MCP `poll_feed` all move it. A trigger that used it by default would silently take jobs from the user's webhook, email digest, or other poller. The local ISO watermark has no side effects on other consumers.

`// TODO(sort=newest): when sort=newest with next_cursor is live for search feeds (PR #1712), use it so search-feed polls page in time order. Until then search feeds page by offset and stop at 10000.`

### Errors on a poll

Use the same `toBordfeedError()` and throw. n8n then marks the poll execution as failed, shows the message in the UI and executions list, runs the error workflow if one is set, and polls again at the next interval with state unchanged.
- 402: message `Bordfeed: <error.message> Top up: <topup_url>` with `balance_jobs` / `price_per_job_usd` in the description.
- 429: message `Bordfeed rate limit reached. Retry after <n> seconds.` No sleeping or retry loop inside `poll()`.

## 7. Error handling (`shared/errors.ts`)

`toBordfeedError(node, response)` returns a `NodeApiError` with:
- `message`: `error.message` when present, else `Bordfeed API error <status>`.
- `description`: newline-joined extras when present: `Request ID: <request_id>`, `Docs: <docs_url>`, validation `errors[]` (422, first 5 summarised).
- `httpCode`: status as a string.
- 401: message from the API, plus the description "Check the API key in the Bordfeed credential."
- 402 `insufficient_credits`: append `Top up: <topup_url>` to the message (so it shows without expanding). The description adds `Balance: <balance_jobs> jobs`, `Price per job: $<price_per_job_usd>`.
- 429 / 503: retry seconds from `error.retry_after`, else the `Retry-After` header. Message: `<error.message> Retry after <n>s.`
- Never include request headers or the credential in the error.

The declarative node wires it in via the `checkError` postReceive (status >= 400 means throw). The trigger calls `this.helpers.httpRequestWithAuthentication.call(this, 'bordfeedApi', { ..., ignoreHttpStatusErrors: true, returnFullResponse: true })` and passes non-2xx to the same function.

## 8. Icons, README, license, package.json

Icons:
- Copy `/home/dev/repos/bordfeed/public/favicon.svg` to `bordfeed.svg`. Make sure the viewBox is square, with no external refs, scripts, or embedded fonts. If the mark depends on a dark/light fill, make `bordfeed.dark.svg` a copy with an adjusted fill for dark mode. Otherwise both files are the same file.
- Reference them as `icon: { light: 'file:bordfeed.svg', dark: 'file:bordfeed.dark.svg' }`.
- Use `apple-touch-icon.png` only if the SVG proves unusable (then embed as a 60x60 PNG). Do not draw a new logo.

README sections: what it does (one paragraph, no counts or pricing figures, link to bordfeed.com and bordfeed.com/pricing), Installation (n8n community nodes UI, package name), Credentials (sign up at `https://bordfeed.com/?utm_source=n8n`, create a key, paste it; the test calls /billing/balance), Operations (the table from section 5), Trigger (watermark behaviour, first poll, credits, the `last_poll` warning), Errors (402 top-up link, 429), Compatibility (min n8n version from starter), Resources (https://bordfeed.com/docs, https://bordfeed.com/api/openapi.json), License MIT. No "beta", no em dashes, no customer counts, MRR, traffic, or partner claims.

LICENSE.md: MIT, `Copyright (c) 2026 Bordfeed`.

package.json:
- `name: n8n-nodes-bordfeed`, `version: 0.1.0`, `description: "n8n nodes for the Bordfeed job data API: search jobs, manage feeds, and trigger on new jobs."`
- `keywords: ["n8n-community-node-package", "n8n", "bordfeed", "jobs", "job-feed"]`
- `license: MIT`, `homepage: https://bordfeed.com/docs`, `author: { name: "Bordfeed", url: "https://bordfeed.com" }`
- `repository`: leave the starter placeholder or omit. Do not create a GitHub repo.
- `n8n.n8nNodesApiVersion: 1`, `n8n.strict: true` if the starter sets it, `credentials: ["dist/credentials/BordfeedApi.credentials.js"]`, `nodes: ["dist/nodes/Bordfeed/Bordfeed.node.js", "dist/nodes/Bordfeed/BordfeedTrigger.node.js"]`
- `files: ["dist"]`
- `dependencies`: none. `peerDependencies: { "n8n-workflow": "*" }` as the starter has it.
- devDependencies: starter set plus the test runner.
- Scripts: keep the starter `build`, `dev`, `lint`, `lint:fix`, `release`. Add `"test": "vitest run"` (or `node --test` via tsx if the starter has a runner). Do not add `prepublishOnly` hooks that publish.

## 9. Test plan (mocked HTTP only; zero network)

Runner: vitest unless the starter ships one. Tests build a fake `this` (IExecuteFunctions / IPollFunctions / IExecutePaginationFunctions) whose `helpers.httpRequestWithAuthentication` / `makeRoutingRequest` is a `vi.fn()` returning canned bodies. Declarative routing is tested by reading the operation's `routing` object from the node description and asserting method, url, qs, and body. No test may hit the network. A guard in `test/setup.ts` stubs global `fetch` and `http.request` to throw.

| File | Cases |
| --- | --- |
| `credentials.test.ts` | Bearer header template; test request is GET `/billing/balance` on the base URL; `apiKey` is a password field |
| `job.test.ts` | Search: GET /jobs with query and repeated array params; returnAll follows `next_offset`; Get: GET /jobs/{id} with include |
| `feed.test.ts` | List, Get, Create (filters mode builds `filters` object and merges `filtersJson`; description mode sends `{name, description}`; template mode sends `{name, template_id}`), Update sends only set fields with PATCH, Get Jobs url and qs, Export json gives items and csv gives a `{format, content}` item with the right Accept |
| `paginate.test.ts` | cursor chain (3 pages, stops when `next_cursor` null and `has_more` false); offset chain (search feed: `next_cursor` null, `next_offset` 20 then 40 then null); `limit` 30 across 20-sized pages returns exactly 30; `truncated: true` warns and stops; never sends cursor and offset together |
| `errors.test.ts` | 402 message contains `error.message` and `topup_url`, description has balance and price; 429 uses `error.retry_after`, falls back to `Retry-After` header; 401 includes `request_id`; 422 lists validation errors; the API key never appears in the error |
| `trigger.test.ts` | first poll, emit off: returns null and sets watermark from newest job; first poll, emit on: emits capped jobs; second poll sends `since=watermark-5m` with `since_field`, no `last_poll`; same-timestamp tie: a job id already in `seen` is not re-emitted, a new id with equal timestamp is; watermark advances only when paging is exhausted; cap hit keeps watermark; error (402) leaves state unchanged and the thrown message has topup_url; 429 thrown with retry seconds; `useSharedLastPoll` sends `since=last_poll` on page 1 only; sinceField change resets state; manual mode does not touch state; seen set capped at 2000; Idempotency-Key matches the API pattern |
| `version.test.ts` | `PACKAGE_VERSION === package.json version`; `X-Bordfeed-Client` value matches the API regex; User-Agent is `n8n-nodes-bordfeed/<version>`; repo-wide grep test: no `beta` (case-insensitive) and no em dash in README, src, package.json |

## 10. Verify commands

```bash
cd /home/dev/worktrees/n8n-nodes-bordfeed
npm run lint
npm test
npm run build
npm pack                                   # leaves ./n8n-nodes-bordfeed-0.1.0.tgz
tar -tzf n8n-nodes-bordfeed-0.1.0.tgz      # only package/dist, README, LICENSE, package.json
node -e "const p=require('./package.json');if(Object.keys(p.dependencies||{}).length)process.exit(1)"
grep -RniE 'beta|\xE2\x80\x94' README.md package.json credentials nodes && exit 1 || true
grep -RnE 'process\.env|require\(.fs.\)|from .fs.' nodes credentials && exit 1 || true
# Optional scanner, against the local tarball (no publish needed):
npx -y @n8n/scan-community-package ./n8n-nodes-bordfeed-0.1.0.tgz || npx -y @n8n/scan-community-package n8n-nodes-bordfeed
```
If the scanner only accepts a registry name and the package is not on npm, record "scanner skipped: package not published" in the final report. Do not publish just to scan.

Optional smoke: only if a Bordfeed key is already on this machine, only read operations (List feeds, Get feed, credential test), in a local `npm run dev` n8n. Never print the key, never run Create, Update, Export, or a live trigger. Otherwise skip and say so.

## 11. Deliberately not done

- No `npm publish`, no `npm run release`, and no running `.github/workflows/publish.yml`.
- No GitHub repo (public or private), no `git remote add`, no push.
- No n8n Creator Portal verification submission.
- No live write to the Bordfeed API (no feed create or update, no live trigger or export against prod).
- No printing of secrets or API keys anywhere (logs, tests, commits).
- `sort=newest` (PR #1712) is not used or documented as live. TODOs only.
- Feed delete, companies, templates listing, and webhooks are out of scope for 0.1.0.

## 12. Pass/fail checklist

1. [ ] `npm run lint`, `npm test`, and `npm run build` all exit 0, and the tests make zero network calls.
2. [ ] `npm pack` produced `./n8n-nodes-bordfeed-0.1.0.tgz` in the repo root. `package.json` has no `dependencies`, has keyword `n8n-community-node-package`, and is MIT.
3. [ ] All 8 operations in section 5 exist and map to the right method and path. Get Feed Jobs pages by `next_cursor`, else `next_offset`, and honours `returnAll` and `limit`.
4. [ ] The credential sends `Authorization: Bearer`, tests with `GET /billing/balance`, and every request sends `X-Bordfeed-Client: n8n-bordfeed/0.1.0` and an honest User-Agent.
5. [ ] The trigger uses an ISO watermark plus seen-id dedupe in node static data, does not emit history on first poll by default, and never sends `since=last_poll` unless the opt-in option is on.
6. [ ] 402 errors show `error.message` and `topup_url`, 429 errors show retry seconds, and other 4xx errors show the API message and `request_id`.
7. [ ] No "beta", no em dashes, and no hard-coded counts or pricing in the package. The `sort=newest` TODO is present in code.
8. [ ] The git repo is local only: `git remote -v` is empty, nothing is published, and the verification submission is not done.

## 13. Commit guidance

- `git init -b main` if the starter did not. Never add a remote.
- 2 to 3 local commits, for example: `chore: scaffold n8n-nodes-bordfeed from n8n-node starter`, `feat: add Bordfeed node, trigger and credential`, `test: cover paging, errors and trigger watermark`. Plain messages, no em dashes, ending with the `Co-Authored-By` line from the session attribution.
- Let any lint or test hooks run. Never use `--no-verify`. Do not add hooks that publish, tag, or push.
- Commit the tarball only if the starter's `.gitignore` allows it. Otherwise leave it untracked in the repo root and record its path.
- Do not commit `.env`, keys, or `~/.n8n` data.
