# n8n-nodes-bordfeed

This package adds Bordfeed nodes to n8n. Use them to search job data, manage saved feeds, export feed jobs, and start workflows when new jobs appear in a feed. Learn more at [Bordfeed](https://bordfeed.com) and review current plan details at [Bordfeed pricing](https://bordfeed.com/pricing).

## Installation

Install the package in n8n through the community nodes settings:

```text
n8n-nodes-bordfeed
```

For self-hosted n8n, open **Settings**, then **Community Nodes**, enter the package name, and install it. Restart n8n if your version asks you to.

## Credentials

1. Sign up at [Bordfeed](https://bordfeed.com/?utm_source=n8n).
2. Open the Bordfeed dashboard and create an API key under API Keys.
3. In n8n, create **Bordfeed API** credentials and paste the key.

The credential test calls `GET /billing/balance`. It is an authenticated read and does not charge job credits. Requests authenticate with `Authorization: Bearer <apiKey>`.

## Operations

| Resource | Operation | Endpoint |
| --- | --- | --- |
| Job | Search | `GET /jobs` |
| Job | Get | `GET /jobs/{id}` |
| Feed | List | `GET /feeds` |
| Feed | Get | `GET /feeds/{id}` |
| Feed | Create | `POST /feeds` |
| Feed | Update | `PATCH /feeds/{id}` |
| Feed | Delete | `DELETE /feeds/{id}` |
| Feed | Get Jobs | `GET /feeds/{id}/jobs` |
| Feed | Export | `GET /feeds/{id}/export` |
| Billing | Get Balance | `GET /billing/balance` |

Job Search supports keywords plus company, location, workplace type, country, role family, remote region, salary, and ingestion-time filters. It pages with the cursor or offset returned by the API when **Return All** is enabled.

Feed Create can use common filter fields, a plain-language description, or a template ID. Use Filters JSON for filter fields not shown in the form. Feed Update sends only the fields you select.

Feed Get Jobs honors **Return All** and **Limit**. Feed Export supports JSON, CSV, HTML, and Markdown. JSON exports return one n8n item per job. Other formats return one item with `format` and `content`.

Feed Delete permanently removes a saved feed and returns `{ "deleted": true }`. It cannot be undone.

Billing Get Balance returns your current credit balance, so a workflow can check quota before a run. It does not charge job credits.

**Simplify** is optional and off by default. Turn it on in Job Search, Job Get, the Feed operations, and Feed Export (JSON) to replace each item with up to 10 useful fields. Full job objects have many fields, so Simplify keeps the output short for digests and notifications. Jobs keep `id`, `title`, `company_name`, `listing_url`, `apply_url`, `workplace_type`, `location`, `salary_min_usd`, `salary_max_usd`, and `first_visible_at`. Feeds keep `id`, `name`, `enabled`, `url`, `delivery_mode`, `delivery_frequency`, `last_poll_at`, `since_field`, `created_at`, and `updated_at`. Fields that are empty are left out.

## Usage

**Daily jobs digest.** Use a Schedule Trigger or the Bordfeed Trigger, then optionally a Limit, then Slack and/or Gmail. The ready-made workflow in [`templates/daily-jobs-digest.json`](templates/daily-jobs-digest.json) runs at 08:00 every day, reads up to 25 jobs from a saved feed, builds a text and HTML digest, and sends it to Slack and Gmail. Import it in n8n, pick a feed, connect the accounts you use, and delete the branch you do not need.

**Search then notify.** Use Job Search with a query such as `senior react engineer` and a small Limit, then send the results to Slack. Turn on Simplify to keep each message short.

## Trigger

**Bordfeed Trigger** polls a saved feed for new jobs. By default the first activated poll records a starting point and does not emit the existing feed history. You can enable **Emit on First Poll** if you want that history. Each poll emits at most **Max Jobs Per Poll** jobs, so the history can span several polls. Polls keep reading that history until it is exhausted, then the trigger switches to new jobs from the activation time. Each emitted job costs 1 credit, the same as any other job.

The trigger keeps an ISO timestamp watermark and a bounded set of seen job IDs in n8n workflow static data, keyed by feed ID. Later polls request jobs since shortly before the watermark. The overlap absorbs clock skew and same-timestamp ties, while the seen IDs prevent duplicates. Polling follows `next_cursor` when the API returns one and otherwise follows `next_offset`. If a poll stops at **Max Jobs Per Poll** or the page limit, the trigger saves its place and the next poll resumes there, so a burst larger than the cap drains over later polls. Only new jobs count toward the cap. The watermark moves forward once a window is fully read. With **Since Field** set to **Updated**, a job is emitted again when its `updated_at` changes. Other since fields emit each job ID once.

Polling returns full jobs. Each new job costs 1 credit, charged once per organization. **Max Jobs Per Poll** bounds how much one poll can fetch. n8n adds a Poll Times control to the trigger; the default interval is every minute, so a busy feed can spend credits quickly if you leave the default in place.

**Use Shared Last Poll** is off by default. Every successful first-page poll moves the API `last_poll` marker, whether or not this option is on. The marker is shared by every consumer of a feed, including webhooks, email digests, exports, MCP polling, and other pollers. This option only controls whether this trigger reads jobs since `last_poll`. Turning it on means this trigger and those consumers can take new jobs from each other. Leave it off unless this workflow is the only consumer of the feed. Leaving it off does not stop this trigger from moving the marker. With this option on, the trigger first reads the feed's `last_poll_at` and sends it as `since` on every jobs page of that window, including offset pages and resumed polls, so search feeds keep the same window. The first jobs page still moves the shared marker. If `last_poll_at` is null, the pages send no `since`.

## Errors

The nodes surface the API error message and request ID when available. Insufficient credit errors include the top-up link returned by the API. Rate limit errors include the retry delay returned by the API, so the next scheduled poll or workflow retry can continue later.

## Compatibility

This package uses n8n nodes API version 1 and follows the current `@n8n/node-cli` starter requirements. It has no runtime dependencies.

## Resources

- [Bordfeed documentation](https://bordfeed.com/docs)
- [Bordfeed OpenAPI document](https://bordfeed.com/api/openapi.json)
- [Bordfeed pricing](https://bordfeed.com/pricing)

## License

[MIT](LICENSE.md)
