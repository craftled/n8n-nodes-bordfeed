import type { IDataObject, INodeProperties } from 'n8n-workflow';

export const MAX_SIMPLIFIED_FIELDS = 10;

export type SimplifyShape = 'job' | 'feed';

// Operations that expose the Simplify toggle, keyed by `resource:operation`.
// Feed export is only simplified for JSON, which is checked separately.
export const SIMPLIFY_TARGETS: Record<string, SimplifyShape> = {
	'job:search': 'job',
	'job:get': 'job',
	'feed:list': 'feed',
	'feed:get': 'feed',
	'feed:create': 'feed',
	'feed:update': 'feed',
	'feed:getJobs': 'job',
	'feed:export': 'job',
};

export function simplifyProperty(displayOptions: INodeProperties['displayOptions']): INodeProperties {
	return {
		displayName: 'Simplify',
		name: 'simplify',
		type: 'boolean',
		default: false,
		displayOptions,
		description: 'Whether to return a simplified version of the response instead of the raw data',
	};
}

function isRecord(value: unknown): value is IDataObject {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | undefined {
	return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

function companyName(job: IDataObject): string | undefined {
	if (isRecord(job.company)) {
		return typeof job.company.name === 'string' ? job.company.name : undefined;
	}
	return typeof job.company === 'string' ? job.company : undefined;
}

function jobLocation(job: IDataObject): string | undefined {
	const city = nonEmptyString(job.workplace_city);
	const country = nonEmptyString(job.workplace_country) ?? nonEmptyString(job.workplace_country_code);
	const parts = [city, country].filter((part): part is string => part !== undefined);
	if (parts.length > 0) {
		return parts.join(', ');
	}
	const first = Array.isArray(job.locations) ? job.locations[0] : undefined;
	if (typeof first === 'string') {
		return first;
	}
	if (isRecord(first)) {
		const name = first.name ?? first.city;
		return typeof name === 'string' ? name : undefined;
	}
	return undefined;
}

// Keeps the listed fields in order, drops null or undefined values, and caps the count.
function pickFields(entries: Array<[string, unknown]>): IDataObject {
	const result: IDataObject = {};
	let count = 0;
	for (const [key, value] of entries) {
		if (count >= MAX_SIMPLIFIED_FIELDS) {
			break;
		}
		if (value === null || value === undefined) {
			continue;
		}
		result[key] = value as IDataObject[string];
		count++;
	}
	return result;
}

export function simplifyJob(job: IDataObject): IDataObject {
	return pickFields([
		['id', job.id],
		['title', job.title],
		['company_name', companyName(job)],
		['listing_url', job.listing_url],
		['apply_url', job.apply_url],
		['workplace_type', job.workplace_type],
		['location', jobLocation(job)],
		['salary_min_usd', job.salary_min_usd],
		['salary_max_usd', job.salary_max_usd],
		['first_visible_at', job.first_visible_at],
	]);
}

export function simplifyFeed(feed: IDataObject): IDataObject {
	return pickFields([
		['id', feed.id],
		['name', feed.name],
		['enabled', feed.enabled],
		['url', feed.url],
		['delivery_mode', feed.delivery_mode],
		['delivery_frequency', feed.delivery_frequency],
		['last_poll_at', feed.last_poll_at],
		['since_field', feed.since_field],
		['created_at', feed.created_at],
		['updated_at', feed.updated_at],
	]);
}
