# Live n8n test (secret-free)

Run on 28 November 2026, Europe/Madrid. n8n version **2.49.8** from `n8nio/n8n:latest`. The packed tarball `n8n-nodes-bordfeed-0.1.0.tgz` (37.0 kB, 51 files, including `templates/daily-jobs-digest.json`) was installed into the instance `nodes` folder with `npm install --omit=dev --omit=peer`.

The Bordfeed API key was loaded from a mode-600 file and never printed. After the run, the n8n credential was deleted, the n8n data directory was wiped, and the temporary test feed was deleted via `DELETE /feeds/{id}` (HTTP 204).

The key authenticates a paid production workspace that already had several saved feeds. Those existing feeds were only listed or fetched as metadata. Feed Create, Update, Get Jobs, Export, and the trigger ran only against a temporary feed named `n8n-node-test (delete me)`.

## Credit spend

**Total spent: 3 job credits.**

- Billing Get Balance and Job Search did not charge.
- Job Get of one previously unseen job spent the first credit.
- Feed Get Jobs and Feed Export (one job each, on the temporary feed) spent the next two.
- The later Job Get and the trigger poll reused jobs that were already unlocked for the organization, so they did not spend extra credits. Bordfeed charges a full job once per organization.

## Results per operation

All calls used production `https://bordfeed.com/api/v1` through the installed community node, except the cleanup delete confirmation which also used the same `DELETE /feeds/{id}` path.

| Operation | Result | Evidence (no secrets) |
| --- | --- | --- |
| Credential test (`GET /billing/balance`) | PASS | Credential created and later deleted. Balance reads succeeded from the node. |
| Billing / Get Balance | PASS | One item with `plan` and `balance_jobs` matching the start-of-run balance. |
| Job / Search (`query=software engineer`, `limit=1`) | PASS | One job summary, including title, company, location, and salary fields, without a full description. |
| Job / Get | PASS | Same job, now including `description`, `listing_url`, and `apply_url`. This call spent the first credit. |
| Feed / List | PASS | Listed the workspace's existing feeds. No writes. |
| Feed / Create | PASS after a fix | Created `n8n-node-test (delete me)` in description mode. An earlier attempt failed with `Could not get parameter "templateId"` because preSend called `getNodeParameter` without a fallback for a field hidden by displayOptions. Fixed by treating only that missing-parameter throw as optional. |
| Feed / Get | PASS | Same test feed, includes `stats`. |
| Feed / Update | PASS | Set `since_field` to `created`. Name unchanged. |
| Feed / Get Jobs (`limit=1`) | PASS | One full job from the temporary feed. Spent a credit. |
| Feed / Export (`json`, `limit=1`) | PASS | One full job from the temporary feed. Spent a credit. |
| Bordfeed Trigger | PASS (follow-up run) | Workflow activated with `versionId`. First poll with Emit on First Poll and Max Jobs Per Poll = 1 emitted one already-unlocked full job. Execution status `success`, node name `Trigger`. Spent 0 extra credits. The temporary feed used in that follow-up was deleted (204). n8n supplied its standard Poll Times control (default every minute); the node does not define its own copy of that property. |
| Feed / Delete | PASS | Node returned `{ deleted: true }`. The pre-existing workspace feeds were still present and unchanged afterwards. |

## Notes

- n8n 2.49 serves an HTML "n8n is starting up. Please wait" body on `/rest/*` after `/healthz` is already ok. Tests waited until `GET /rest/settings` returned JSON.
- Workflow execute used `POST /rest/workflows/{id}/run` and then `GET /rest/executions/{id}?includeData=true`.
- Trigger activate requires a `versionId` (`POST /rest/workflows/{id}/activate`). A PATCH with `{ active: true }` was not enough.
