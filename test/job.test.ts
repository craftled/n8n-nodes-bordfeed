import './setup';
import { describe, expect, it } from 'vitest';
import type { INodePropertyOptions } from 'n8n-workflow';
import { Bordfeed } from '../nodes/Bordfeed/Bordfeed.node';
import { prepareJobGetRequest, prepareJobSearchRequest } from '../nodes/Bordfeed/shared/hooks';
import { preSendContext } from './helpers';

function operation(resource: string, value: string): INodePropertyOptions {
	const description = new Bordfeed().description;
	const operationProperty = description.properties.find(
		(property) =>
			property.name === 'operation' &&
			(property.displayOptions?.show?.resource as string[] | undefined)?.includes(resource),
	);
	const option = (operationProperty?.options as INodePropertyOptions[]).find((entry) => entry.value === value);
	expect(option, `${resource}.${value}`).toBeDefined();
	return option as INodePropertyOptions;
}

describe('Job operations', () => {
	it('maps Search to GET /jobs', () => {
		const search = operation('job', 'search');
		expect(search.routing?.request).toMatchObject({ method: 'GET', url: '/jobs' });
	});

	it('maps Get to GET /jobs/{id}', () => {
		const get = operation('job', 'get');
		expect(get.routing?.request?.method).toBe('GET');
		expect(String(get.routing?.request?.url)).toContain('/jobs/');
	});

	it('builds search query params with arrays for repeated-key serialization', async () => {
		const request = await prepareJobSearchRequest.call(
			preSendContext({
				query: 'react engineer',
				limit: 30,
				returnAll: false,
				additionalFields: {
					company: 'Example Co',
					workplaceType: ['remote', 'hybrid'],
					countryCode: 'US,DE',
					roleFamily: ['frontend_engineering'],
					hasSalary: true,
					minSalaryUsd: 100000,
				},
			}) as never,
			{ url: '/jobs', qs: {} },
		);
		expect(request.qs).toMatchObject({
			query: 'react engineer',
			company: 'Example Co',
			workplace_type: ['remote', 'hybrid'],
			country_code: ['US', 'DE'],
			role_family: ['frontend_engineering'],
			has_salary: true,
			min_salary_usd: 100000,
			limit: 30,
		});
		expect(new Bordfeed().description.requestDefaults?.arrayFormat).toBe('repeat');
	});

	it('uses page size 100 when returnAll is enabled', async () => {
		const request = await prepareJobSearchRequest.call(
			preSendContext({ query: 'react', limit: 30, returnAll: true, additionalFields: {} }) as never,
			{ url: '/jobs', qs: {} },
		);
		expect(request.qs?.limit).toBe(100);
	});

	it('builds Get include query params', async () => {
		const request = await prepareJobGetRequest.call(
			preSendContext({ options: { include: ['description_html'] } }) as never,
			{ url: '/jobs/job-1', qs: {} },
		);
		expect(request.qs).toEqual({ include: 'description_html' });
	});
});
