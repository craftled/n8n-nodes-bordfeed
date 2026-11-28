# n8n community node requirements checklist

Package: `n8n-nodes-bordfeed` 0.1.0 (local repo only; not published).

Read against the official n8n docs listed below on 28 November 2026 (Europe/Madrid). This file is the audit. Publishing to npm, opening a public GitHub repository, and submitting the Creator Portal are not approved and were not done.

Scanner command used: `npx @n8n/scan-community-package .` (local). Provenance and attested source checks only run after npm publish.

## Documentation read

| Topic | URL |
| --- | --- |
| Building community nodes | https://docs.n8n.io/integrations/community-nodes/building-community-nodes |
| Verification guidelines | https://docs.n8n.io/integrations/creating-nodes/build/reference/verification-guidelines/ |
| UX guidelines | https://docs.n8n.io/connect/create-nodes/build-your-node/reference/ux-guidelines |
| Creator Portal submission | https://docs.n8n.io/connect/create-nodes/deploy-your-node/submit-community-nodes |
| n8n-node tool | https://docs.n8n.io/connect/create-nodes/build-your-node/using-the-n8n-node-tool |
| Node building reference | https://docs.n8n.io/connect/create-nodes/build-your-node/reference |
| Codex files | https://docs.n8n.io/connect/create-nodes/build-your-node/reference/codex-files |
| Standard parameters (icons) | https://docs.n8n.io/connect/create-nodes/build-your-node/reference/base-files/standard-parameters |
| Troubleshooting (icons, registration) | https://docs.n8n.io/connect/create-nodes/test-your-node/troubleshooting |
| Community package scanner | `npx @n8n/scan-community-package <path>` as required by the verification guidelines |

## Summary

Code and packaging requirements that can be satisfied without a public repo or npm publish now pass. Items that need Tomas (public repository, npm Trusted Publisher, an explicit publish go-ahead, Creator Portal) remain blocked. They are not code failures.

Live test: packed tarball installed into n8n 2.49.8 (`n8nio/n8n:latest`) and run against production `https://bordfeed.com/api/v1`. Every action operation plus the polling trigger succeeded. See [LIVE-TEST.md](LIVE-TEST.md).

---

## Package standards

| ID | Requirement | URL | Result | Evidence |
| --- | --- | --- | --- | --- |
| P1 | Package name starts with `n8n-nodes-` or `@scope/n8n-nodes-` | building-community-nodes, submit-community-nodes | PASS | `package.json` name is `n8n-nodes-bordfeed`. |
| P2 | Keywords include `n8n-community-node-package` | building-community-nodes, submit-community-nodes | PASS | `package.json` keywords include `n8n-community-node-package`. |
| P3 | Nodes and credentials listed under `package.json` `n8n` | building-community-nodes, submit-community-nodes | PASS | `n8n.credentials` and `n8n.nodes` point at the built Bordfeed credential, action node, and trigger. `n8nNodesApiVersion` is 1, `strict` is true. |
| P4 | Lint passes (`npm run lint`) | submit-community-nodes, verification-guidelines | PASS | Independently run after the latest commit: `n8n-node lint` exit 0. |
| P5 | Test locally | submit-community-nodes | PASS | `npm test`: 78/78. Packed tarball also exercised in a real n8n 2.49.8 instance (LIVE-TEST.md). |
| P6 | Use the `n8n-node` / `@n8n/node-cli` tool | verification-guidelines, submit-community-nodes, n8n-node tool | PASS | Scaffolded with the official starter. `@n8n/node-cli` is `^0.58.8` (above the 0.23.0 provenance minimum). Scripts use `n8n-node lint` and `n8n-node build`. |
| P7 | Not an existing official node; not a logic/flow-control node; one third-party service per package | verification-guidelines | PASS | Bordfeed only. Action node plus a Bordfeed trigger, as the guidelines allow. No official Bordfeed node exists. |
| P8 | Trigger may be programmatic in the same package as a declarative action node | verification-guidelines | PASS | `Bordfeed.node.ts` is declarative HTTP; `BordfeedTrigger.node.ts` is programmatic polling. |

## License, language, dependencies, safety

| ID | Requirement | URL | Result | Evidence |
| --- | --- | --- | --- | --- |
| S1 | MIT license | verification-guidelines, submit-community-nodes | PASS | `package.json` `"license": "MIT"` and `LICENSE.md` (Copyright 2026 Bordfeed). |
| S2 | No runtime dependencies | verification-guidelines, submit-community-nodes | PASS | No `dependencies` in `package.json`. Only `peerDependencies`: `n8n-workflow`. |
| S3 | English only (UI and docs) | verification-guidelines | PASS | Node copy, errors, and README are English. |
| S4 | No access to environment variables or the filesystem | verification-guidelines | PASS | No `process.env` or `fs` usage under `nodes/` or `credentials/`. |
| S5 | Community package scanner passes locally | verification-guidelines | PASS | `npx @n8n/scan-community-package .` at HEAD: passed. The first scan failed on a lowercase notice description (`since=last_poll...`); that notice now starts with "The shared last_poll marker...". Provenance checks are postponed until publish. |
| S6 | No "beta" wording in the package or UI | verification-guidelines / rejection risk | PASS | No beta/alpha product wording. The only "alpha" hit is "ISO 3166-1 alpha-2" in a country-code description. |

## Icons and codex

| ID | Requirement | URL | Result | Evidence |
| --- | --- | --- | --- | --- |
| I1 | Square SVG (or 60x60 PNG) icon, `file:` prefix, light/dark supported | standard-parameters, troubleshooting | PASS | `nodes/Bordfeed/bordfeed.svg` and `bordfeed.dark.svg`, 500x500 viewBox, referenced as `{ light: 'file:bordfeed.svg', dark: 'file:bordfeed.dark.svg' }` on both nodes and the credential. Not Font Awesome. No deprecated `defaults.color`. |
| I2 | Codex filename matches the node file; `node`, `nodeVersion`, `codexVersion`, official categories | codex-files | PASS | `Bordfeed.node.json` and `BordfeedTrigger.node.json`. `node` values are `n8n-nodes-bordfeed.bordfeed` and `n8n-nodes-bordfeed.bordfeedTrigger`. `nodeVersion` and `codexVersion` are `"1.0"`. Categories are `Data & Storage` and `Utility` (official spellings). Docs links point at https://bordfeed.com/docs. |

## UX guidelines

| ID | Requirement | URL | Result | Evidence |
| --- | --- | --- | --- | --- |
| U1 | API key fields are password fields | ux-guidelines | PASS | Credential `apiKey` has `typeOptions.password: true`. |
| U2 | Include OAuth if the service offers it | ux-guidelines | PASS (N/A) | Bordfeed REST v1 is API-key only (`Authorization: Bearer`). There is no API OAuth to add. |
| U3 | Include CRUD operations for each resource, including Delete | ux-guidelines | PASS | Job: Search, Get. Feed: List, Get, Create, Update, Delete, Get Jobs, Export. Billing: Get Balance. Delete was added because `DELETE /feeds/{id}` exists. |
| U4 | Deleting operations return `{"deleted": true}` | ux-guidelines | PASS | `mapDeleted` always returns that object. Live Feed Delete returned `{ deleted: true }`. |
| U5 | Resource Locator default is From list | ux-guidelines | PASS | Feed and trigger `feedId` use `resourceLocator` with default `{ mode: 'list', value: '' }` and `searchListMethod: 'searchFeeds'`. |
| U6 | Title Case for names/labels; Sentence case for actions, descriptions, hints | ux-guidelines | PASS | Operation `name` values are Title Case (`Get`, `Delete`, `Get Balance`). `action` values are sentence case without articles (`Get job`, `Create feed`, `Delete feed`). Boolean descriptions start with "Whether". |
| U7 | Omit articles in operation actions | ux-guidelines | PASS | Coverage in `test/copy.test.ts`. |
| U8 | Placeholders start with `e.g.` | ux-guidelines | PASS | Examples: `e.g. senior react engineer`, `e.g. USD`, `e.g. 11111111-1111-4111-8111-111111111111` (Feed and Job IDs are UUIDs in the OpenAPI schema; an earlier ULID-style example was wrong and was fixed). Collection placeholders `Add Field` / `Add Option` follow the standard n8n pattern. |
| U9 | Simplify parameter when an endpoint returns more than 10 fields | ux-guidelines | PASS | Job objects have 92 fields, feeds 18+. `Simplify` is present (default false, so full job payloads remain available for digests) on Job Search/Get, Feed List/Get/Create/Update/Get Jobs, and JSON Export. Copy matches the guideline. `maybeSimplify` flattens to at most 10 useful fields. Covered by `test/simplify.test.ts`. |
| U10 | Error messages say what happened and how to get unstuck; avoid the words error/problem/failure in node-facing copy where possible | ux-guidelines | PASS | API errors include the API message and request ID. 402 includes `topup_url`. 429 includes retry delay. |
| U11 | `usableAsTool` for AI tool use | n8n-node starter / common practice | PASS | The action node sets `usableAsTool: true`. |

## Documentation and examples

| ID | Requirement | URL | Result | Evidence |
| --- | --- | --- | --- | --- |
| D1 | README with usage, auth, and examples | verification-guidelines, submit-community-nodes | PASS | README covers installation, credentials (`Authorization: Bearer`, balance test is a free read), operations, trigger behavior, errors, compatibility, and links to Bordfeed docs, OpenAPI, and pricing. Usage examples include a daily digest and a search-then-notify flow. |
| D2 | Example workflow | verification-guidelines | PASS | `templates/daily-jobs-digest.json` (Schedule, Bordfeed Feed Get Jobs, digest code, Slack, Gmail). Included in the npm `files` list so `npm pack` ships it. |

## Package source verification (blocked until publish)

These are required for Creator Portal verification. They cannot be finished without a public repository and a provenance publish. They are not local code failures.

| ID | Requirement | URL | Result | Evidence |
| --- | --- | --- | --- | --- |
| V1 | Public GitHub repository; npm `repository` URL matches it; author/maintainer matches | verification-guidelines | BLOCKED | No git remote. `package.json` has no `repository` field yet on purpose. Author is Bordfeed / https://bordfeed.com / `support@bordfeed.com`. |
| V2 | From 1 May 2026, publish via GitHub Actions with provenance. Local `npm publish` will not be accepted for verification | verification-guidelines, submit-community-nodes | BLOCKED (workflow ready) | `.github/workflows/publish.yml` is present from the official starter (`@n8n/node-cli` >= 0.23.0). It has not been run. Trusted Publisher or `NPM_TOKEN` is not configured. |
| V3 | Publish the package to npm, then submit via the Creator Portal | submit-community-nodes | BLOCKED | Not approved. Reviews can take up to four weeks after a later submission. |
| V4 | n8n may reject nodes that compete with n8n paid or enterprise features | submit-community-nodes | PASS (expected) | This node talks to Bordfeed only. It is not a logic node and does not replace n8n enterprise features. |

## What was fixed during this audit

- Feed Delete and Billing / Get Balance (UX CRUD plus a Hirebase-style quota check).
- Simplify parameter, article-free actions, `e.g.` placeholders, Whether-prefixed booleans, UUID examples, uppercase scanner notice.
- Daily digest workflow template, shipped in the npm tarball; README usage section.
- Untracked packed `.tgz` and added `*.tgz` to `.gitignore`.
- Live test found that n8n still resolves `required` and `getNodeParameter` for fields hidden by `displayOptions`. Description-mode Feed Create failed with `Could not get parameter "templateId"`. Fixed by not marking mode-specific fields required, and by treating missing hidden parameters as optional in the preSend helper. The test mock now throws the same way.

## Still needed from Tomas before publish

1. Explicit approval to publish (npm and, later, the Creator Portal). Nothing has been published.
2. A public GitHub repository (for example `craftled/n8n-nodes-bordfeed`) so `package.json` `repository` can be set and the author can be matched.
3. npm org or user with 2FA, plus Trusted Publisher on `publish.yml` (or an `NPM_TOKEN` secret) so the first published version has provenance.
4. After that, a Creator Portal login and submission. n8n emails as review proceeds (up to four weeks).
5. Revoke the Bordfeed API key that was used for the live test. It belongs to a paid production workspace, not an isolated QA account. Writes were confined to a temporary feed named `n8n-node-test (delete me)`, which was deleted. A dedicated QA key would be better for any future CI.

HEAD at the time of this follow-up: see `git log -1`.
