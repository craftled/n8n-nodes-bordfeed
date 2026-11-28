import type {
	DeclarativeRestApiSettings,
	IDataObject,
	IExecutePaginationFunctions,
	INodeExecutionData,
} from 'n8n-workflow';
import { unwrapData } from './hooks';

export interface PageToken {
	cursor?: string;
	offset?: number;
	page: number;
}

export interface BordfeedPage<T> {
	data: T[];
	pagination?: {
		has_more?: boolean;
		next_cursor?: string | null;
		next_offset?: number | null;
		truncated?: boolean;
	};
}

export interface BordfeedPaginationResult<T> {
	items: T[];
	pageCount: number;
	exhausted: boolean;
	truncated: boolean;
	stoppedAtLimit: boolean;
	hitPageCap: boolean;
}

interface PaginateOptions<T> {
	fetchPage: (token: PageToken) => Promise<BordfeedPage<T>>;
	limit?: number;
	maxPages?: number;
	onTruncated?: () => void;
}

// TODO(sort=newest): once PR #1712 ships, search feeds can page by next_cursor with sort=newest. Adopt it here and in the trigger. Not live as of 28 Nov 2026.
export async function paginateCursorOrOffset<T>(options: PaginateOptions<T>): Promise<BordfeedPaginationResult<T>> {
	const maxPages = options.maxPages ?? 200;
	const items: T[] = [];
	let cursor: string | undefined;
	let offset: number | undefined;
	let page = 1;
	let truncated = false;
	let stoppedAtLimit = false;

	while (page <= maxPages) {
		const response = await options.fetchPage({ page, cursor, offset });
		const remaining = options.limit === undefined ? undefined : Math.max(options.limit - items.length, 0);
		if (remaining === undefined) {
			items.push(...response.data);
		} else {
			items.push(...response.data.slice(0, remaining));
		}

		const pagination = response.pagination;
		if (pagination?.truncated) {
			truncated = true;
			options.onTruncated?.();
			return {
				items,
				pageCount: page,
				exhausted: false,
				truncated,
				stoppedAtLimit,
				hitPageCap: false,
			};
		}

		const hasNextCursor = typeof pagination?.next_cursor === 'string' && pagination.next_cursor.length > 0;
		const hasNextOffset = typeof pagination?.next_offset === 'number';
		if ((hasNextCursor || hasNextOffset) && options.limit !== undefined && items.length >= options.limit) {
			stoppedAtLimit = true;
			return {
				items,
				pageCount: page,
				exhausted: false,
				truncated,
				stoppedAtLimit,
				hitPageCap: false,
			};
		}

		if (hasNextCursor) {
			cursor = pagination?.next_cursor as string;
			offset = undefined;
			page += 1;
			continue;
		}

		if (hasNextOffset) {
			offset = pagination?.next_offset as number;
			cursor = undefined;
			page += 1;
			continue;
		}

		return {
			items,
			pageCount: page,
			exhausted: true,
			truncated,
			stoppedAtLimit,
			hitPageCap: false,
		};
	}

	return {
		items,
		pageCount: maxPages,
		exhausted: false,
		truncated,
		stoppedAtLimit,
		hitPageCap: true,
	};
}

function pageFromBody(body: unknown): BordfeedPage<IDataObject> {
	if (typeof body !== 'object' || body === null || Array.isArray(body)) {
		return { data: [] };
	}
	const value = body as IDataObject;
	return {
		data: Array.isArray(value.data) ? (value.data as IDataObject[]) : [],
		pagination: typeof value.pagination === 'object' && value.pagination !== null
			? (value.pagination as BordfeedPage<IDataObject>['pagination'])
			: undefined,
	};
}

export async function bordfeedPagination(
	this: IExecutePaginationFunctions,
	requestOptions: DeclarativeRestApiSettings.ResultOptions,
): Promise<INodeExecutionData[]> {
	requestOptions.postReceive = requestOptions.postReceive
		.map((group) => ({
			...group,
			actions: group.actions.filter((action) => (action as unknown) !== unwrapData),
		}))
		.filter((group) => group.actions.length > 0);

	const baseQs: IDataObject = { ...(requestOptions.options.qs ?? {}), limit: 100 };
	delete baseQs.cursor;
	delete baseQs.offset;

	const result = await paginateCursorOrOffset<IDataObject>({
		fetchPage: async (token) => {
			const qs: IDataObject = { ...baseQs };
			if (token.cursor !== undefined) {
				qs.cursor = token.cursor;
			} else if (token.offset !== undefined) {
				qs.offset = token.offset;
			}
			const pageItems = await this.makeRoutingRequest({
				...requestOptions,
				options: {
					...requestOptions.options,
					qs,
				},
			});
			return pageFromBody(pageItems[0]?.json);
		},
		maxPages: 200,
		onTruncated: () => {
			this.logger.warn('Search feeds stop at offset 10000; narrow the feed filters to see more.');
		},
	});

	return result.items.map((json) => ({ json }));
}
