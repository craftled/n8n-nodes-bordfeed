import './setup';
import { describe, expect, it } from 'vitest';
import type { INodeProperties, INodePropertyOptions } from 'n8n-workflow';
import { Bordfeed } from '../nodes/Bordfeed/Bordfeed.node';

describe('Action copy', () => {
	it('uses sentence case without leading articles', () => {
		const operations = new Bordfeed().description.properties.filter(
			(property) => property.name === 'operation',
		);
		const actions = operations.flatMap((property) =>
			((property.options ?? []) as INodePropertyOptions[]).map((option) => option.action),
		);
		expect(actions).toContain('Get job');
		expect(actions).toContain('Delete feed');
		for (const action of actions) {
			expect(action).toBeDefined();
			expect(action).not.toMatch(/^(a|an|the) /i);
			expect(action).not.toMatch(/^(Get|Create|Update|Export) a /);
		}
	});

	it('starts every boolean description with Whether', () => {
		const booleans = new Bordfeed().description.properties.filter(
			(property): property is INodeProperties => property.type === 'boolean',
		);
		for (const property of booleans) {
			expect(property.description ?? '', property.name).toMatch(/^Whether/);
		}
	});
});
