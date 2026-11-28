# Job-data n8n competitors (28 November 2026)

Study of https://n8n.io/workflows/18648-send-a-scored-daily-jobs-digest-from-apify-hirebase-to-slack-and-gmail/ plus npm and n8n.io workflow search for job/jobs/careers/ATS community nodes.

## Table

| Name | Offers | Auth | Pricing hooks | Versus Bordfeed |
| --- | --- | --- | --- | --- |
| n8n template 18648 (Spencer Rowley) | Daily 08:00 digest of up to 25 Hirebase jobs (last 24 hours) to Slack and Gmail | Apify API token as HTTP Bearer | Hirebase Jobs Feed actor is pay-per-result, $3 per 1,000 jobs | We now ship `templates/daily-jobs-digest.json`: schedule, Bordfeed Feed Get Jobs (limit 25), Slack and Gmail. Cost is Bordfeed's 1 credit per new full job, not $3/1000. We do not add a model-generated "score"; users can add an AI node. |
| n8n-nodes-hirebase 0.1.3 (npm, official-looking Hirebase node, ~276 weekly downloads) | Job Search/Get, Company Search/Get/Get Jobs, Market Insight, Account Get Usage. Usable as an AI tool. | API key `hb_` | Each returned job or company uses plan allowance. Insights billed per call. Return All capped at 10,000 jobs or 1,000 companies. 100 req/min, retries on 429. | Closest direct competitor. We cover Job Search/Get and a polling trigger on saved feeds, plus Feed CRUD, Export, and Billing Get Balance (added to match their usage check). We do not have Company or Market Insight resources. Bordfeed's API has little company-search surface compared to Hirebase. |
| @apify/n8n-nodes-apify 0.9.1 plus templates 21936, 22831, 21906 | Generic Apify node. Templates scrape company ATS career pages (ATS Job Feed / ATS Jobs Scraper) into Slack or Sheets | Apify token | About $0.0015-$0.002 per job (pay-per-result) | Bordfeed is a maintained job index, not an ATS crawler you point at a career URL. No change planned in 0.1.0. |
| n8n template 19322 | Hirebase + GPT outreach to Sheets/Slack | Hirebase / OpenAI / Slack | Hirebase allowance plus model spend | A later "outreach" template could be added after the node is public. Not in 0.1.0. |
| n8n-nodes-coresignal-api 1.2.0 | Company, employee, job, and post data | Coresignal API key | Coresignal B2B pricing | Different product (employee and post graph). Out of scope. |
| Adzuna, TheirStack, Fantastic.jobs, JSearch/RapidAPI | No dedicated n8n community packages found on npm | Their own keys or RapidAPI | Subscription / RapidAPI plans | Users use HTTP Request. No node to match. |

## Recommendations

Already implemented:

- Billing / Get Balance, analogous to Hirebase Account / Get Usage.
- Feed Delete (CRUD completeness).
- `templates/daily-jobs-digest.json`, the Bordfeed counterpart of workflow 18648.
- Simplify, so large job objects can be trimmed for AI tools and light workflows.

Later, after the node is public:

- Publish the digest template on n8n.io/workflows (needs the npm package to exist).
- n8n already adds a Poll Times control to the trigger (default every minute). The README now notes that this interval affects credit spend. Do not add a second Poll Times property.
- Optional outreach or "new jobs to Google Sheets" template, in the spirit of 19322 and the Apify ATS-to-Sheets templates.
- Company Get / company jobs only if Bordfeed's API grows a first-class company search. `/companies/{id}/jobs` exists but is a smaller surface than Hirebase.
