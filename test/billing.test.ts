import './setup';
import { describe, expect, it } from 'vitest';
import type { INodePropertyOptions } from 'n8n-workflow';
import { Bordfeed } from '../nodes/Bordfeed/Bordfeed.node';
import { unwrapData } from '../nodes/Bordfeed/shared/hooks';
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

describe('Billing operations', () => {
	it('registers the Billing resource alongside Job and Feed', () => {
		const resource = new Bordfeed().description.properties.find((property) => property.name === 'resource');
		const values = (resource?.options as INodePropertyOptions[]).map((entry) => entry.value);
		expect(values).toEqual(['job', 'feed', 'billing']);
	});

	it('maps Get Balance to GET /billing/balance and unwraps the balance', async () => {
		const getBalance = operation('billing', 'getBalance');
		expect(getBalance.routing?.request).toMatchObject({ method: 'GET', url: '/billing/balance' });
		expect(getBalance.action).toBe('Get balance');

		const output = await unwrapData.call(
			preSendContext({}) as never,
			[],
			jsonResponse({ data: { balance_jobs: 42, plan: 'pay_as_you_go', price_per_job_usd: 0.1, topup_url: null } }) as never,
		);
		expect(output).toEqual([
			{ json: { balance_jobs: 42, plan: 'pay_as_you_go', price_per_job_usd: 0.1, topup_url: null } },
		]);
	});
});
