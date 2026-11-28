import './setup';
import { describe, expect, it } from 'vitest';
import type { INodePropertyOptions } from 'n8n-workflow';
import { Bordfeed } from '../nodes/Bordfeed/Bordfeed.node';
import {
	exportOutput,
	prepareFeedCreateRequest,
	prepareFeedExportRequest,
	prepareFeedUpdateRequest,
} from '../nodes/Bordfeed/shared/hooks';
import { jsonResponse, preSendContext } from './helpers';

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

describe('Feed operations', () => {
	it('maps all seven feed operations to the right methods and paths', () => {
		const expected = {
			list: ['GET', '/feeds'],
			get: ['GET', '/feeds/'],
			create: ['POST', '/feeds'],
			update: ['PATCH', '/feeds/'],
			delete: ['DELETE', '/feeds/'],
			getJobs: ['GET', '/jobs'],
			export: ['GET', '/export'],
		};
		for (const [value, [method, pathPart]] of Object.entries(expected)) {
			const feedOperation = operation('feed', value);
			expect(feedOperation.routing?.request?.method).toBe(method);
			expect(String(feedOperation.routing?.request?.url)).toContain(pathPart);
		}
	});

	it('creates a filters feed and merges Filters JSON last', async () => {
		const request = await prepareFeedCreateRequest.call(
			preSendContext({
				mode: 'filters',
				name: 'Remote frontend',
				search: 'react',
				workplaceType: ['Remote'],
				countryCode: 'US,DE',
				roleFamily: ['frontend_engineering'],
				category: 'Computer & IT',
				salaryMin: 100000,
				salaryCurrency: 'USD',
				hasSalary: true,
				filtersJson: '{"search":"typescript","exclude_agencies":true}',
			}) as never,
			{ url: '/feeds', body: {} },
		);
		expect(request.body).toMatchObject({
			name: 'Remote frontend',
			filters: {
				search: 'typescript',
				workplace_type: ['Remote'],
				country_code: ['US', 'DE'],
				role_family: ['frontend_engineering'],
				category: ['Computer & IT'],
				salary_min: 100000,
				salary_currency: 'USD',
				has_salary: true,
				exclude_agencies: true,
			},
		});
	});

	it('creates description and template feeds with the right body shape', async () => {
		const descriptionRequest = await prepareFeedCreateRequest.call(
			preSendContext({ mode: 'description', name: 'Described', description: 'Remote React jobs' }) as never,
			{ url: '/feeds', body: {} },
		);
		expect(descriptionRequest.body).toEqual({ name: 'Described', description: 'Remote React jobs' });

		const templateRequest = await prepareFeedCreateRequest.call(
			preSendContext({ mode: 'template', name: 'Template', templateId: 'tpl_123' }) as never,
			{ url: '/feeds', body: {} },
		);
		expect(templateRequest.body).toEqual({ name: 'Template', template_id: 'tpl_123' });
	});

	it('updates only selected fields with PATCH body semantics', async () => {
		const request = await prepareFeedUpdateRequest.call(
			preSendContext({
				updateFields: {
					enabled: false,
					sinceField: 'updated',
					filtersJson: '{"search":"react"}',
				},
			}) as never,
			{ url: '/feeds/feed-1', body: {} },
		);
		expect(request.body).toEqual({
			enabled: false,
			since_field: 'updated',
			filters: { search: 'react' },
		});
	});

	it('sets the export accept header and wraps csv output', async () => {
		const context = preSendContext({ format: 'csv', options: { limit: 500 } });
		const request = await prepareFeedExportRequest.call(context as never, { url: '/export', qs: {}, headers: {} });
		expect(request.qs).toMatchObject({ format: 'csv', limit: 500 });
		expect(request.headers?.Accept).toBe('text/csv');
		expect(request.encoding).toBe('text');

		const output = await exportOutput.call(
			context as never,
			[{ json: {} }],
			jsonResponse('id,title\n1,Engineer\n') as never,
		);
		expect(output).toEqual([{ json: { format: 'csv', content: 'id,title\n1,Engineer\n' } }]);
	});

	it('returns json exports as one item per job', async () => {
		const context = preSendContext({ format: 'json', options: {} });
		const output = await exportOutput.call(
			context as never,
			[{ json: {} }],
			jsonResponse({ data: [{ id: 'job-1' }, { id: 'job-2' }] }) as never,
		);
		expect(output.map((item) => item.json)).toEqual([{ id: 'job-1' }, { id: 'job-2' }]);
	});

	it('creates a description feed when templateId is absent from the parameters', async () => {
		const request = await prepareFeedCreateRequest.call(
			preSendContext({
				mode: 'description',
				name: 'Remote engineers',
				description: 'remote software engineer jobs',
			}) as never,
			{ url: '/feeds' },
		);
		expect(request.body).toMatchObject({
			name: 'Remote engineers',
			description: 'remote software engineer jobs',
		});
		expect(request.body).not.toHaveProperty('template_id');
	});


	it('propagates non-missing parameter errors from getNodeParameter', async () => {
		const context = preSendContext({
			mode: 'description',
			name: 'Remote engineers',
			description: 'remote software engineer jobs',
		});
		const original = context.getNodeParameter;
		context.getNodeParameter = (name: string, fallbackValue?: unknown) => {
			if (name === 'filtersJson') {
				throw new Error('Invalid expression');
			}
			return original.call(context, name, fallbackValue);
		};
		await expect(
			prepareFeedCreateRequest.call(context as never, { url: '/feeds' }),
		).rejects.toThrow('Invalid expression');
	});

});
