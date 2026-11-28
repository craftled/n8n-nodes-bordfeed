import './setup';
import { describe, expect, it, vi } from 'vitest';
import { paginateCursorOrOffset, type PageToken } from '../nodes/Bordfeed/shared/paginate';

function page(ids: string[], nextCursor: string | null = null, nextOffset: number | null = null, truncated = false) {
	return {
		data: ids.map((id) => ({ id })),
		pagination: {
			has_more: nextCursor !== null || nextOffset !== null,
			next_cursor: nextCursor,
			next_offset: nextOffset,
			truncated,
		},
	};
}

describe('cursor or offset paginator', () => {
	it('follows a cursor chain and stops when no next token remains', async () => {
		const calls: PageToken[] = [];
		const pages = [page(['1'], 'c2'), page(['2'], 'c3'), page(['3'], null)];
		const result = await paginateCursorOrOffset({
			fetchPage: async (token) => {
				calls.push(token);
				return pages.shift() ?? page([]);
			},
		});
		expect(result.items.map((item) => item.id)).toEqual(['1', '2', '3']);
		expect(result.exhausted).toBe(true);
		expect(calls).toEqual([
			{ page: 1, cursor: undefined, offset: undefined },
			{ page: 2, cursor: 'c2', offset: undefined },
			{ page: 3, cursor: 'c3', offset: undefined },
		]);
	});

	it('follows an offset chain', async () => {
		const calls: PageToken[] = [];
		const pages = [page(['1'], null, 20), page(['2'], null, 40), page(['3'], null, null)];
		const result = await paginateCursorOrOffset({
			fetchPage: async (token) => {
				calls.push(token);
				return pages.shift() ?? page([]);
			},
		});
		expect(result.items).toHaveLength(3);
		expect(calls.map((call) => call.offset)).toEqual([undefined, 20, 40]);
		expect(calls.map((call) => call.cursor)).toEqual([undefined, undefined, undefined]);
	});

	it('honors a total limit across pages', async () => {
		const pages = [page(Array.from({ length: 20 }, (_, index) => `a${index}`), null, 20), page(Array.from({ length: 20 }, (_, index) => `b${index}`), null, 40)];
		const result = await paginateCursorOrOffset({
			limit: 30,
			fetchPage: async () => pages.shift() ?? page([]),
		});
		expect(result.items).toHaveLength(30);
		expect(result.stoppedAtLimit).toBe(true);
		expect(result.exhausted).toBe(false);
	});

	it('is exhausted when the final page exactly reaches the limit', async () => {
		const result = await paginateCursorOrOffset({
			limit: 2,
			fetchPage: async () => page(['1', '2'], null, null),
		});
		expect(result.items).toHaveLength(2);
		expect(result.stoppedAtLimit).toBe(false);
		expect(result.exhausted).toBe(true);
	});

	it('warns and stops when the API truncates a search feed', async () => {
		const onTruncated = vi.fn();
		const result = await paginateCursorOrOffset({
			fetchPage: async () => page(['1'], null, null, true),
			onTruncated,
		});
		expect(onTruncated).toHaveBeenCalledOnce();
		expect(result.truncated).toBe(true);
		expect(result.exhausted).toBe(false);
	});

	it('never sends cursor and offset together', async () => {
		const calls: PageToken[] = [];
		const pages = [page(['1'], 'cursor-2', 20), page(['2'], null, null)];
		await paginateCursorOrOffset({
			fetchPage: async (token) => {
				calls.push(token);
				expect(token.cursor === undefined || token.offset === undefined).toBe(true);
				return pages.shift() ?? page([]);
			},
		});
		expect(calls[1]).toMatchObject({ cursor: 'cursor-2', offset: undefined });
	});

	it('stops at the safety page cap', async () => {
		let count = 0;
		const result = await paginateCursorOrOffset({
			maxPages: 2,
			fetchPage: async () => {
				count += 1;
				return page([String(count)], `c${count}`);
			},
		});
		expect(result.hitPageCap).toBe(true);
		expect(result.pageCount).toBe(2);
	});
});
