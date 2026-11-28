import './setup';
import { describe, expect, it } from 'vitest';
import type { INodePropertyOptions } from 'n8n-workflow';
import { Bordfeed } from '../nodes/Bordfeed/Bordfeed.node';
import { mapDeleted } from '../nodes/Bordfeed/shared/hooks';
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

describe('Feed delete', () => {
	it('maps Delete to DELETE /feeds/{id}', () => {
		const deleteOperation = operation('feed', 'delete');
		expect(deleteOperation.name).toBe('Delete');
		expect(deleteOperation.action).toBe('Delete feed');
		expect(deleteOperation.routing?.request?.method).toBe('DELETE');
		expect(String(deleteOperation.routing?.request?.url)).toContain('/feeds/');
	});

	it('returns one deleted marker even when the body is empty', async () => {
		const context = preSendContext({ resource: 'feed', operation: 'delete' });
		const empty = await mapDeleted.call(context as never, [], jsonResponse('', 204) as never);
		expect(empty).toEqual([{ json: { deleted: true } }]);

		const withBody = await mapDeleted.call(
			context as never,
			[{ json: { id: 'feed-1', name: 'Old feed' } }],
			jsonResponse({ id: 'feed-1' }, 200) as never,
		);
		expect(withBody).toEqual([{ json: { deleted: true } }]);
	});
});
