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

export interface PageStart {
	cursor?: string;
	offset?: number;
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
	// Set when paging stopped early. Pass them as `start` to resume.
	nextCursor?: string;
	nextOffset?: number;
}

interface PaginateOptions<T> {
	fetchPage: (token: PageToken) => Promise<BordfeedPage<T>>;
	start?: PageStart;
	limit?: number;
	countsTowardLimit?: (item: T) => boolean;
	maxPages?: number;
	onTruncated?: () => void;
}

// TODO(sort=newest): once PR #1712 ships, search feeds can page by next_cursor with sort=newest. Adopt it here and in the trigger. Not live as of 28 Nov 2026.
export async function paginateCursorOrOffset<T>(options: PaginateOptions<T>): Promise<BordfeedPaginationResult<T>> {
	const maxPages = options.maxPages ?? 200;
	const items: T[] = [];
	let cursor = options.start?.cursor;
	let offset = options.start?.offset;
	let counted = 0;
	let page = 1;

	for (;;) {
		const response = await options.fetchPage({ page, cursor, offset });
		let overflow = false;
		for (const item of response.data) {
			if (options.limit !== undefined && counted >= options.limit) {
				overflow = true;
				break;
			}
			items.push(item);
			if (options.countsTowardLimit?.(item) ?? true) {
				counted += 1;
			}
		}

		const pagination = response.pagination;
		if (pagination?.truncated) {
			options.onTruncated?.();
			return {
				items,
				pageCount: page,
				exhausted: false,
				truncated: true,
				stoppedAtLimit: false,
				hitPageCap: false,
			};
		}

		// The cap cut this page short. Resume at this page so the dropped jobs are fetched again.
		if (overflow) {
			return {
				items,
				pageCount: page,
				exhausted: false,
				truncated: false,
				stoppedAtLimit: true,
				hitPageCap: false,
				nextCursor: cursor,
				nextOffset: offset,
			};
		}

		const nextCursor = typeof pagination?.next_cursor === 'string' && pagination.next_cursor.length > 0 ? pagination.next_cursor : undefined;
		const nextOffset = typeof pagination?.next_offset === 'number' ? pagination.next_offset : undefined;
		if (nextCursor === undefined && nextOffset === undefined) {
			return {
				items,
				pageCount: page,
				exhausted: true,
				truncated: false,
				stoppedAtLimit: false,
				hitPageCap: false,
			};
		}

		if (options.limit !== undefined && counted >= options.limit) {
			return {
				items,
				pageCount: page,
				exhausted: false,
				truncated: false,
				stoppedAtLimit: true,
				hitPageCap: false,
				nextCursor,
				nextOffset,
			};
		}

		if (page >= maxPages) {
			return {
				items,
				pageCount: page,
				exhausted: false,
				truncated: false,
				stoppedAtLimit: false,
				hitPageCap: true,
				nextCursor,
				nextOffset,
			};
		}

		cursor = nextCursor;
		offset = nextCursor === undefined ? nextOffset : undefined;
		page += 1;
	}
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
