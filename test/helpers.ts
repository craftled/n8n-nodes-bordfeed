import type { IDataObject, INode } from 'n8n-workflow';

export const testNode = {
	id: 'test-node-id',
	name: 'Bordfeed',
	type: 'n8n-nodes-bordfeed.bordfeed',
	typeVersion: 1,
	position: [0, 0],
	parameters: {},
} as INode;

export function jsonResponse(body: unknown, statusCode = 200, headers: IDataObject = {}) {
	return {
		body,
		headers,
		statusCode,
	};
}

export function preSendContext(parameters: Record<string, unknown>) {
	return {
		getNodeParameter(name: string, fallbackValue?: unknown) {
			if (Object.prototype.hasOwnProperty.call(parameters, name)) {
				return parameters[name];
			}
			if (arguments.length < 2 || fallbackValue === undefined) {
				throw new Error(`Could not get parameter "${name}"`);
			}
			return fallbackValue;
		},
		getNode() {
			return testNode;
		},
	};
}

export function job(id: string, timestamp = '2026-01-01T00:00:00.000Z'): IDataObject {
	return {
		id,
		created_at: timestamp,
		updated_at: timestamp,
		first_visible_at: timestamp,
		title: `Job ${id}`,
	};
}

export function feedJobsPage(
	data: IDataObject[],
	nextCursor: string | null = null,
	nextOffset: number | null = null,
	truncated = false,
) {
	return {
		data,
		pagination: {
			limit: data.length,
			has_more: nextCursor !== null || nextOffset !== null,
			next_cursor: nextCursor,
			next_offset: nextOffset,
			truncated,
		},
	};
}
