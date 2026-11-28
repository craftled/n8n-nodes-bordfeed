import './setup';
import { describe, expect, it } from 'vitest';
import type { INodeProperties } from 'n8n-workflow';
import { Bordfeed } from '../nodes/Bordfeed/Bordfeed.node';
import { maybeSimplify } from '../nodes/Bordfeed/shared/hooks';
import { jsonResponse, preSendContext } from './helpers';

const fullJob = {
	id: 'job-1',
	title: 'Senior React Engineer',
	company: { id: 'co-1', name: 'Acme' },
	listing_url: 'https://bordfeed.com/jobs/job-1',
	apply_url: 'https://acme.example/apply',
	workplace_type: 'Remote',
	workplace_city: 'Berlin',
	workplace_country: 'Germany',
	workplace_country_code: 'DE',
	locations: [{ name: 'Berlin, Germany' }],
	salary_min_usd: 90000,
	salary_max_usd: null,
	first_visible_at: '2026-01-01T00:00:00.000Z',
	description_html: '<p>Long description</p>',
	extra_field_1: 'x',
	extra_field_2: 'y',
};

const fullFeed = {
	id: 'feed-1',
	name: 'Remote frontend',
	enabled: true,
	url: 'https://bordfeed.com/feeds/feed-1.json',
	delivery_mode: 'webhook',
	delivery_frequency: 'hourly',
	last_poll_at: null,
	since_field: 'first_visible',
	created_at: '2026-01-01T00:00:00.000Z',
	updated_at: '2026-01-02T00:00:00.000Z',
	filters: { search: 'react' },
	owner_note: 'internal',
};

function simplifyContext(parameters: Record<string, unknown>) {
	return preSendContext(parameters) as never;
}

describe('Simplify', () => {
	it('is shown only on the operations that return jobs or feeds', () => {
		const description = new Bordfeed().description;
		const simplify = description.properties.filter(
			(property): property is INodeProperties => property.name === 'simplify',
		);
		expect(simplify.length).toBeGreaterThan(0);
		for (const property of simplify) {
			expect(property.type).toBe('boolean');
			expect(property.default).toBe(false);
			expect(property.description).toBe(
				'Whether to return a simplified version of the response instead of the raw data',
			);
		}
		const exportProperty = simplify.find((property) => property.displayOptions?.show?.operation?.includes('export'));
		expect(exportProperty?.displayOptions?.show?.format).toEqual(['json']);
	});

	it('leaves items unchanged when simplify is false', async () => {
		const items = [{ json: fullJob }];
		const output = await maybeSimplify.call(
			simplifyContext({ resource: 'job', operation: 'search', simplify: false }),
			items,
			jsonResponse({}) as never,
		);
		expect(output).toBe(items);
	});

	it('flattens a job to at most ten useful fields and omits nulls', async () => {
		const output = await maybeSimplify.call(
			simplifyContext({ resource: 'job', operation: 'get', simplify: true }),
			[{ json: fullJob }],
			jsonResponse({}) as never,
		);
		expect(output).toEqual([
			{
				json: {
					id: 'job-1',
					title: 'Senior React Engineer',
					company_name: 'Acme',
					listing_url: 'https://bordfeed.com/jobs/job-1',
					apply_url: 'https://acme.example/apply',
					workplace_type: 'Remote',
					location: 'Berlin, Germany',
					salary_min_usd: 90000,
					first_visible_at: '2026-01-01T00:00:00.000Z',
				},
			},
		]);
	});

	it('falls back to a string company and the first named location', async () => {
		const output = await maybeSimplify.call(
			simplifyContext({ resource: 'feed', operation: 'getJobs', simplify: true }),
			[{ json: { id: 'job-2', title: 'Engineer', company: 'Globex', locations: [{ city: 'Lisbon' }] } }],
			jsonResponse({}) as never,
		);
		expect(output).toEqual([
			{ json: { id: 'job-2', title: 'Engineer', company_name: 'Globex', location: 'Lisbon' } },
		]);
	});

	it('flattens a feed to the feed fields and omits nulls', async () => {
		const output = await maybeSimplify.call(
			simplifyContext({ resource: 'feed', operation: 'list', simplify: true }),
			[{ json: fullFeed }],
			jsonResponse({}) as never,
		);
		expect(output).toEqual([
			{
				json: {
					id: 'feed-1',
					name: 'Remote frontend',
					enabled: true,
					url: 'https://bordfeed.com/feeds/feed-1.json',
					delivery_mode: 'webhook',
					delivery_frequency: 'hourly',
					since_field: 'first_visible',
					created_at: '2026-01-01T00:00:00.000Z',
					updated_at: '2026-01-02T00:00:00.000Z',
				},
			},
		]);
	});

	it('ignores a stale simplify flag on a non-JSON feed export', async () => {
		const items = [{ json: { format: 'csv', content: 'id\n1\n' } }];
		const output = await maybeSimplify.call(
			simplifyContext({ resource: 'feed', operation: 'export', format: 'csv', simplify: true }),
			items,
			jsonResponse({}) as never,
		);
		expect(output).toBe(items);
	});

	it('does not simplify billing output', async () => {
		const items = [{ json: { balance_jobs: 3 } }];
		const output = await maybeSimplify.call(
			simplifyContext({ resource: 'billing', operation: 'getBalance', simplify: true }),
			items,
			jsonResponse({}) as never,
		);
		expect(output).toBe(items);
	});
});
