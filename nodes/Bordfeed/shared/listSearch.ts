import type { IDataObject, ILoadOptionsFunctions, IN8nHttpFullResponse, INodeListSearchResult } from 'n8n-workflow';
import { BASE_URL, DEFAULT_HEADERS } from './constants';
import { toBordfeedError } from './errors';

interface FeedListItem {
	id?: string;
	name?: string;
}

export function locatorValue(value: unknown): string {
	if (typeof value === 'object' && value !== null && 'value' in value) {
		return String((value as { value?: unknown }).value ?? '');
	}
	return String(value ?? '');
}

export async function searchFeeds(
	this: ILoadOptionsFunctions,
	filter?: string,
): Promise<INodeListSearchResult> {
	const response = (await this.helpers.httpRequestWithAuthentication.call(this, 'bordfeedApi', {
		baseURL: BASE_URL,
		url: '/feeds',
		method: 'GET',
		headers: { ...DEFAULT_HEADERS },
		json: true,
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
	})) as IN8nHttpFullResponse;
	if (response.statusCode >= 400) {
		throw toBordfeedError(this.getNode(), response);
	}
	const body = response.body as IDataObject;
	const feeds = Array.isArray(body.data) ? (body.data as FeedListItem[]) : [];
	const normalizedFilter = filter?.toLowerCase();
	return {
		results: feeds
			.filter((feed) => feed.id !== undefined && feed.name !== undefined)
			.filter((feed) => normalizedFilter === undefined || normalizedFilter === '' || feed.name?.toLowerCase().includes(normalizedFilter))
			.map((feed) => ({
				name: feed.name as string,
				value: feed.id as string,
			})),
	};
}
