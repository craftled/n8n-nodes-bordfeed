import './setup';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IDataObject, IPollFunctions } from 'n8n-workflow';
import { BordfeedTrigger } from '../nodes/Bordfeed/BordfeedTrigger.node';
import { MAX_SEEN_IDS, mergeSeenIds } from '../nodes/Bordfeed/shared/watermark';
import { feedJobsPage, job, jsonResponse, testNode } from './helpers';

interface MockContext {
	context: IPollFunctions;
	staticData: IDataObject;
	requests: Array<Record<string, unknown>>;
	warn: ReturnType<typeof vi.fn>;
}

function createPollContext(options: {
	parameters?: Record<string, unknown>;
	staticData?: IDataObject;
	mode?: string;
	responder: (request: Record<string, unknown>, callNumber: number) => unknown;
}): MockContext {
	const parameters = {
		feedId: 'feed-12345678-aaaa',
		sinceField: 'first_visible',
		options: {},
		...options.parameters,
	};
	const staticData = options.staticData ?? {};
	const requests: Array<Record<string, unknown>> = [];
	const warn = vi.fn();
	const httpRequestWithAuthentication = vi.fn(async (_credentialsType: string, request: Record<string, unknown>) => {
		requests.push(request);
		return options.responder(request, requests.length);
	});
	const context = {
		getNodeParameter(name: string, fallbackValue?: unknown) {
			return Object.prototype.hasOwnProperty.call(parameters, name) ? parameters[name] : fallbackValue;
		},
		getMode() {
			return options.mode ?? 'trigger';
		},
		getWorkflowStaticData() {
			return staticData;
		},
		getNode() {
			return testNode;
		},
		helpers: {
			httpRequestWithAuthentication,
		},
		logger: {
			warn,
		},
	} as unknown as IPollFunctions;
	return { context, staticData, requests, warn };
}

function ok(body: unknown, statusCode = 200, headers = {}) {
	return jsonResponse(body, statusCode, headers);
}

function state(watermark: string, seen: string[] = [], sinceField = 'first_visible') {
	return {
		feeds: {
			'feed-12345678-aaaa': {
				watermark,
				sinceField,
				seen,
			},
		},
	};
}

function savedState(staticData: IDataObject, feedId = 'feed-12345678-aaaa') {
	return (staticData.feeds as IDataObject)[feedId] as IDataObject;
}

const ACTIVATED_AT = '2026-01-01T12:00:00.000Z';
const SHARED_SINCE = '2026-01-01T11:00:00.000Z';

// Feed snapshots (GET /feeds/{id}) answer with last_poll_at. Jobs pages (URL ends in /jobs) answer from `pages`.
function sharedResponder(lastPollAt: string | null, pages: unknown[]) {
	return (request: Record<string, unknown>) => {
		if (!String(request.url).endsWith('/jobs')) {
			return ok({ data: { id: 'feed-12345678-aaaa', last_poll_at: lastPollAt } });
		}
		return ok(pages.shift() ?? feedJobsPage([]));
	};
}

beforeEach(() => {
	vi.clearAllMocks();
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(new Date(ACTIVATED_AT));
});

afterEach(() => {
	vi.useRealTimers();
});

function ids(result: Array<Array<{ json: IDataObject }>> | null): unknown {
	return result?.[0].map((item) => item.json.id);
}

describe('Bordfeed Trigger', () => {
	it('first poll with emit off records the activation time and emits nothing', async () => {
		const mock = createPollContext({
			responder: () => ok(feedJobsPage([job('job-1', '2025-06-01T00:00:00.000Z')])),
		});
		const result = await new BordfeedTrigger().poll.call(mock.context);
		expect(result).toBeNull();
		expect(mock.requests).toHaveLength(1);
		expect(mock.requests[0].qs).toMatchObject({ limit: 1 });
		expect(mock.requests[0].qs).not.toHaveProperty('since');
		// An old search best match must not become the watermark, or the next poll would emit history.
		expect(savedState(mock.staticData)).toMatchObject({
			watermark: ACTIVATED_AT,
			sinceField: 'first_visible',
			seen: ['job-1'],
		});
	});

	it('first poll with emit on emits capped jobs', async () => {
		const mock = createPollContext({
			parameters: {
				options: { emitOnFirstPoll: true, maxJobsPerPoll: 2 },
			},
			responder: () =>
				ok(feedJobsPage([job('job-1', '2026-01-01T10:00:00.000Z'), job('job-2', '2026-01-01T11:00:00.000Z')], 'cursor-2')),
		});
		const result = await new BordfeedTrigger().poll.call(mock.context);
		expect(result?.[0].map((item) => item.json.id)).toEqual(['job-1', 'job-2']);
		expect(mock.requests).toHaveLength(1);
		expect(mock.requests[0].qs).not.toHaveProperty('since', 'last_poll');
	});

	it('first poll with emit on that hits the cap saves a continuation and keeps the activation watermark', async () => {
		const pages = [
			feedJobsPage([job('hist-1', '2025-06-01T00:00:00.000Z'), job('hist-2', '2025-06-02T00:00:00.000Z')], 'cursor-2'),
			feedJobsPage([job('hist-3', '2025-06-03T00:00:00.000Z')]),
			feedJobsPage([job('new-1', '2026-01-01T12:30:00.000Z')]),
		];
		const mock = createPollContext({
			parameters: {
				options: { emitOnFirstPoll: true, maxJobsPerPoll: 2 },
			},
			responder: () => ok(pages.shift() ?? feedJobsPage([])),
		});
		const trigger = new BordfeedTrigger();

		expect(ids(await trigger.poll.call(mock.context))).toEqual(['hist-1', 'hist-2']);
		expect(mock.requests).toHaveLength(1);
		expect(mock.requests[0].qs).not.toHaveProperty('since');
		expect(savedState(mock.staticData)).toMatchObject({ watermark: ACTIVATED_AT });
		expect(savedState(mock.staticData).continuation).toMatchObject({
			cursor: 'cursor-2',
			emitHistory: true,
			activatedAt: ACTIVATED_AT,
		});
		expect(savedState(mock.staticData).continuation?.since).toBeUndefined();
		expect(mock.warn).toHaveBeenCalledWith(expect.stringContaining('later polls'));

		// The emit window still drains. It sends the saved cursor, no since, and keeps the activation watermark.
		expect(ids(await trigger.poll.call(mock.context))).toEqual(['hist-3']);
		expect(mock.requests[1].qs).toMatchObject({ cursor: 'cursor-2' });
		expect(mock.requests[1].qs).not.toHaveProperty('since');
		expect(savedState(mock.staticData)).toMatchObject({ watermark: ACTIVATED_AT });
		expect(savedState(mock.staticData).continuation).toBeUndefined();

		// The window is exhausted, so the watermark is still the activation time. The next poll is a normal window from activation minus five minutes.
		expect(ids(await trigger.poll.call(mock.context))).toEqual(['new-1']);
		expect(mock.requests[2].qs).toMatchObject({ since: '2026-01-01T11:55:00.000Z', since_field: 'first_visible' });
		expect(mock.requests[2].qs).not.toHaveProperty('cursor');
		expect(mock.requests[2].qs).not.toHaveProperty('offset');
		expect(savedState(mock.staticData).watermark).toBe('2026-01-01T12:30:00.000Z');
	});

	it('first poll with emit on resumes an offset continuation without since', async () => {
		const pages = [
			feedJobsPage([job('hist-1', '2025-06-01T00:00:00.000Z'), job('hist-2', '2025-06-02T00:00:00.000Z')], null, 2),
			feedJobsPage([job('hist-3', '2025-06-03T00:00:00.000Z')]),
		];
		const mock = createPollContext({
			parameters: {
				options: { emitOnFirstPoll: true, maxJobsPerPoll: 2 },
			},
			responder: () => ok(pages.shift() ?? feedJobsPage([])),
		});
		const trigger = new BordfeedTrigger();

		expect(ids(await trigger.poll.call(mock.context))).toEqual(['hist-1', 'hist-2']);
		expect(savedState(mock.staticData).continuation).toMatchObject({ offset: 2, emitHistory: true });
		expect(ids(await trigger.poll.call(mock.context))).toEqual(['hist-3']);
		expect(mock.requests[1].qs).toMatchObject({ offset: 2 });
		expect(mock.requests[1].qs).not.toHaveProperty('since');
		expect(savedState(mock.staticData).watermark).toBe(ACTIVATED_AT);
	});

	it('second poll sends watermark minus five minutes and since_field, never last_poll', async () => {
		const mock = createPollContext({
			staticData: state('2026-01-01T12:00:00.000Z', ['old-job']),
			responder: () => ok(feedJobsPage([])),
		});
		await new BordfeedTrigger().poll.call(mock.context);
		expect(mock.requests[0].qs).toMatchObject({
			since: '2026-01-01T11:55:00.000Z',
			since_field: 'first_visible',
		});
		expect(mock.requests[0].qs?.since).not.toBe('last_poll');
	});

	it('dedupes a same-timestamp job and emits a new same-timestamp id', async () => {
		const timestamp = '2026-01-01T12:00:00.000Z';
		const mock = createPollContext({
			staticData: state(timestamp, ['job-a']),
			responder: () => ok(feedJobsPage([job('job-a', timestamp), job('job-b', timestamp)])),
		});
		const result = await new BordfeedTrigger().poll.call(mock.context);
		expect(result?.[0].map((item) => item.json.id)).toEqual(['job-b']);
		expect(savedState(mock.staticData).seen).toEqual(['job-a', 'job-b']);
		expect(savedState(mock.staticData).watermark).toBe(timestamp);
	});

	it('advances the watermark when paging is exhausted', async () => {
		const mock = createPollContext({
			staticData: state('2026-01-01T12:00:00.000Z'),
			responder: () => ok(feedJobsPage([job('job-new', '2026-01-01T12:10:00.000Z')])),
		});
		await new BordfeedTrigger().poll.call(mock.context);
		expect(savedState(mock.staticData).watermark).toBe('2026-01-01T12:10:00.000Z');
	});

	it('drains a newest-first backlog across polls when the cap stops a poll', async () => {
		const pages = [
			feedJobsPage([job('job-5', '2026-01-01T12:05:00.000Z'), job('job-4', '2026-01-01T12:04:00.000Z')], 'cursor-2'),
			feedJobsPage([job('job-3', '2026-01-01T12:03:00.000Z'), job('job-2', '2026-01-01T12:02:00.000Z')]),
		];
		const mock = createPollContext({
			parameters: {
				options: { maxJobsPerPoll: 2 },
			},
			staticData: state('2026-01-01T12:00:00.000Z'),
			responder: () => ok(pages.shift() ?? feedJobsPage([])),
		});
		const trigger = new BordfeedTrigger();

		const first = await trigger.poll.call(mock.context);
		expect(ids(first)).toEqual(['job-5', 'job-4']);
		expect(savedState(mock.staticData)).toMatchObject({
			watermark: '2026-01-01T12:00:00.000Z',
			continuation: { cursor: 'cursor-2', since: '2026-01-01T11:55:00.000Z' },
		});
		expect(mock.warn).toHaveBeenCalled();

		const second = await trigger.poll.call(mock.context);
		expect(ids(second)).toEqual(['job-3', 'job-2']);
		expect(mock.requests[1].qs).toMatchObject({ cursor: 'cursor-2', since: '2026-01-01T11:55:00.000Z' });
		// The watermark moves to the newest job seen across the whole drained window, not just this poll.
		expect(savedState(mock.staticData).watermark).toBe('2026-01-01T12:05:00.000Z');
		expect(savedState(mock.staticData).continuation).toBeUndefined();
	});

	it('does not count already-emitted jobs toward the cap', async () => {
		const pages = [
			feedJobsPage([job('old-1', '2026-01-01T12:01:00.000Z'), job('old-2', '2026-01-01T12:02:00.000Z')], 'cursor-2'),
			feedJobsPage([job('new-1', '2026-01-01T12:03:00.000Z'), job('new-2', '2026-01-01T12:04:00.000Z')]),
		];
		const mock = createPollContext({
			parameters: {
				options: { maxJobsPerPoll: 2 },
			},
			staticData: state('2026-01-01T12:00:00.000Z', ['old-1', 'old-2']),
			responder: () => ok(pages.shift() ?? feedJobsPage([])),
		});
		const result = await new BordfeedTrigger().poll.call(mock.context);
		expect(ids(result)).toEqual(['new-1', 'new-2']);
		expect(mock.requests).toHaveLength(2);
		expect(mock.requests[1].qs).toMatchObject({ cursor: 'cursor-2' });
		expect(savedState(mock.staticData).continuation).toBeUndefined();
		expect(savedState(mock.staticData).watermark).toBe('2026-01-01T12:04:00.000Z');
	});

	it('useSharedLastPoll snapshots last_poll_at first and sends that since on every jobs page, never last_poll', async () => {
		const pages = [
			feedJobsPage([job('job-1', '2026-01-01T12:01:00.000Z')], 'cursor-2'),
			feedJobsPage([job('job-2', '2026-01-01T12:02:00.000Z')]),
		];
		const mock = createPollContext({
			parameters: {
				options: { useSharedLastPoll: true },
			},
			staticData: state('2026-01-01T12:00:00.000Z'),
			responder: sharedResponder('2026-01-01T11:00:00.000Z', pages),
		});
		const result = await new BordfeedTrigger().poll.call(mock.context);
		expect(result?.[0]).toHaveLength(2);
		expect(mock.requests).toHaveLength(3);
		// The first HTTP call is the feed snapshot, not a jobs poll.
		expect(mock.requests[0]).toMatchObject({ method: 'GET', url: '/feeds/feed-12345678-aaaa' });
		expect(mock.requests[0]).not.toHaveProperty('qs');
		expect(mock.requests[1].url).toBe('/feeds/feed-12345678-aaaa/jobs');
		expect(mock.requests[1].qs).toMatchObject({ since: SHARED_SINCE, since_field: 'first_visible' });
		expect(mock.requests[2].qs).toMatchObject({ cursor: 'cursor-2', since: SHARED_SINCE });
		for (const request of mock.requests.slice(1)) {
			expect((request.qs as IDataObject).since).not.toBe('last_poll');
		}
		// The first jobs page moves the shared marker. The watermark is not used in shared mode.
		expect(savedState(mock.staticData)).not.toHaveProperty('continuation');
	});

	it('useSharedLastPoll keeps the snapshot since on an offset page, so search feeds keep the window', async () => {
		const pages = [
			feedJobsPage([job('job-1', '2026-01-01T12:01:00.000Z')], null, 1),
			feedJobsPage([job('job-2', '2026-01-01T12:02:00.000Z')]),
		];
		const mock = createPollContext({
			parameters: {
				options: { useSharedLastPoll: true },
			},
			staticData: state('2026-01-01T12:00:00.000Z'),
			responder: sharedResponder(SHARED_SINCE, pages),
		});
		const result = await new BordfeedTrigger().poll.call(mock.context);
		expect(ids(result)).toEqual(['job-1', 'job-2']);
		expect(mock.requests[2].qs).toMatchObject({ offset: 1, since: SHARED_SINCE });
		expect(mock.requests[2].qs).not.toHaveProperty('cursor');
		expect(mock.requests.slice(1).some((request) => (request.qs as IDataObject).since === 'last_poll')).toBe(false);
	});

	it('useSharedLastPoll omits since on every page when last_poll_at is null, including an offset page', async () => {
		const pages = [
			feedJobsPage([job('job-1', '2026-01-01T12:01:00.000Z')], null, 1),
			feedJobsPage([job('job-2', '2026-01-01T12:02:00.000Z')]),
		];
		const mock = createPollContext({
			parameters: {
				options: { useSharedLastPoll: true },
			},
			staticData: state('2026-01-01T12:00:00.000Z'),
			responder: sharedResponder(null, pages),
		});
		const result = await new BordfeedTrigger().poll.call(mock.context);
		expect(ids(result)).toEqual(['job-1', 'job-2']);
		expect(mock.requests[0]).toMatchObject({ method: 'GET', url: '/feeds/feed-12345678-aaaa' });
		expect(mock.requests[1].qs).not.toHaveProperty('since');
		expect(mock.requests[2].qs).toMatchObject({ offset: 1 });
		expect(mock.requests[2].qs).not.toHaveProperty('since');
		expect(mock.requests.slice(1).some((request) => (request.qs as IDataObject).since === 'last_poll')).toBe(false);
	});

	it('useSharedLastPoll resumes a capped window from its cursor with the saved since and no second snapshot', async () => {
		const pages = [
			feedJobsPage([job('job-2', '2026-01-01T12:02:00.000Z')], 'cursor-2'),
			feedJobsPage([job('job-1', '2026-01-01T12:01:00.000Z')]),
		];
		const mock = createPollContext({
			parameters: {
				options: { useSharedLastPoll: true, maxJobsPerPoll: 1 },
			},
			staticData: state('2026-01-01T12:00:00.000Z'),
			responder: sharedResponder(SHARED_SINCE, pages),
		});
		const trigger = new BordfeedTrigger();

		expect(ids(await trigger.poll.call(mock.context))).toEqual(['job-2']);
		expect(mock.requests[1].qs).toMatchObject({ since: SHARED_SINCE });
		expect(savedState(mock.staticData)).toMatchObject({
			watermark: '2026-01-01T12:00:00.000Z',
			continuation: { cursor: 'cursor-2', since: SHARED_SINCE },
		});

		// The resumed poll keeps the saved window. It does not read the snapshot again, because the marker has moved.
		expect(ids(await trigger.poll.call(mock.context))).toEqual(['job-1']);
		expect(mock.requests).toHaveLength(3);
		expect(mock.requests[2].qs).toMatchObject({ cursor: 'cursor-2', since: SHARED_SINCE });
		expect(mock.requests.filter((request) => String(request.url).endsWith('/jobs')).every((request) => (request.qs as IDataObject).since !== 'last_poll')).toBe(true);
		expect(savedState(mock.staticData).continuation).toBeUndefined();
	});

	it('ignores a leftover last_poll continuation from an earlier build and starts a fresh shared window', async () => {
		const staticData: IDataObject = {
			feeds: {
				'feed-12345678-aaaa': {
					watermark: '2026-01-01T12:00:00.000Z',
					sinceField: 'first_visible',
					seen: [],
					continuation: { cursor: 'old-cursor', since: 'last_poll' },
				},
			},
		};
		const mock = createPollContext({
			parameters: {
				options: { useSharedLastPoll: true },
			},
			staticData,
			responder: sharedResponder(SHARED_SINCE, [feedJobsPage([])]),
		});
		await new BordfeedTrigger().poll.call(mock.context);
		expect(mock.requests[0]).toMatchObject({ method: 'GET', url: '/feeds/feed-12345678-aaaa' });
		expect(mock.requests[1].qs).toEqual({ limit: 100, since_field: 'first_visible', since: SHARED_SINCE });
	});

	it('restarts the saved window from its first page when the API rejects the saved cursor', async () => {
		const staticData: IDataObject = {
			feeds: {
				'feed-12345678-aaaa': {
					watermark: '2026-01-01T12:00:00.000Z',
					sinceField: 'first_visible',
					seen: ['old'],
					continuation: { cursor: 'stale', since: '2026-01-01T11:55:00.000Z' },
				},
			},
		};
		const mock = createPollContext({
			staticData,
			responder: (request) => {
				const qs = request.qs as IDataObject;
				if (qs.cursor === 'stale') {
					return ok({ error: { code: 'invalid_cursor', message: 'Cursor is no longer valid' } }, 400);
				}
				return ok(feedJobsPage([job('fresh', '2026-01-01T12:03:00.000Z')]));
			},
		});
		const result = await new BordfeedTrigger().poll.call(mock.context);
		expect(ids(result)).toEqual(['fresh']);
		expect(mock.requests).toHaveLength(2);
		expect(mock.requests[1].qs).toMatchObject({ since: '2026-01-01T11:55:00.000Z' });
		expect(mock.requests[1].qs).not.toHaveProperty('cursor');
		expect((mock.requests[1].headers as IDataObject)['Idempotency-Key']).not.toBe(
			(mock.requests[0].headers as IDataObject)['Idempotency-Key'],
		);
		expect(savedState(mock.staticData).continuation).toBeUndefined();
		expect(savedState(mock.staticData).watermark).toBe('2026-01-01T12:03:00.000Z');
		expect(mock.warn).toHaveBeenCalled();
	});

	it('sends a different Idempotency-Key on each successful poll when the watermark does not move', async () => {
		const pages = [
			feedJobsPage([job('job-2', '2026-01-01T12:02:00.000Z')], 'cursor-2'),
			feedJobsPage([job('job-1', '2026-01-01T12:01:00.000Z')]),
			feedJobsPage([]),
		];
		const mock = createPollContext({
			parameters: {
				options: { useSharedLastPoll: true, maxJobsPerPoll: 1 },
			},
			staticData: state('2026-01-01T12:00:00.000Z'),
			responder: sharedResponder(SHARED_SINCE, pages),
		});
		const trigger = new BordfeedTrigger();
		await trigger.poll.call(mock.context);
		await trigger.poll.call(mock.context);
		await trigger.poll.call(mock.context);

		const keys = mock.requests
			.filter((request) => String(request.url).endsWith('/jobs'))
			.map((request) => String((request.headers as IDataObject)['Idempotency-Key']));
		expect(keys).toHaveLength(3);
		expect(new Set(keys).size).toBe(keys.length);
		for (const key of keys) {
			expect(key).toMatch(/^[A-Za-z0-9_.:-]{1,128}$/);
		}
	});

	it('a 402 error leaves state unchanged and exposes the top-up link', async () => {
		const initialState = state('2026-01-01T12:00:00.000Z');
		const before = JSON.stringify(initialState);
		const mock = createPollContext({
			staticData: initialState,
			responder: () =>
				ok(
					{
						error: {
							code: 'insufficient_credits',
							message: 'Not enough job credits',
							balance_jobs: 0,
							price_per_job_usd: 0.02,
							topup_url: 'https://checkout.example/topup',
						},
						docs_url: 'https://bordfeed.com/docs/errors',
						request_id: 'req_402',
					},
					402,
				),
		});
		await expect(new BordfeedTrigger().poll.call(mock.context)).rejects.toThrow('https://checkout.example/topup');
		expect(JSON.stringify(mock.staticData)).toBe(before);
	});

	it('a 429 error exposes retry seconds', async () => {
		const mock = createPollContext({
			staticData: state('2026-01-01T12:00:00.000Z'),
			responder: () =>
				ok(
					{
						error: { code: 'rate_limited', message: 'Too many requests', retry_after: 42 },
						docs_url: 'https://bordfeed.com/docs/errors',
						request_id: 'req_429',
					},
					429,
				),
		});
		await expect(new BordfeedTrigger().poll.call(mock.context)).rejects.toThrow('42 seconds');
	});

	it('changing sinceField resets the saved feed state', async () => {
		const mock = createPollContext({
			parameters: { sinceField: 'updated' },
			staticData: state('2026-01-01T00:00:00.000Z', ['old'], 'created'),
			responder: () => ok(feedJobsPage([job('newest', '2026-01-02T00:00:00.000Z')])),
		});
		const result = await new BordfeedTrigger().poll.call(mock.context);
		expect(result).toBeNull();
		expect(mock.requests[0].qs).toMatchObject({ limit: 1 });
		expect(savedState(mock.staticData)).toMatchObject({ sinceField: 'updated', watermark: ACTIVATED_AT });
	});

	it('manual mode returns sample jobs and does not touch state or use last_poll', async () => {
		const mock = createPollContext({
			mode: 'manual',
			staticData: state('2026-01-01T00:00:00.000Z'),
			responder: () => ok(feedJobsPage([job('manual-job')])),
		});
		const before = JSON.stringify(mock.staticData);
		const result = await new BordfeedTrigger().poll.call(mock.context);
		expect(result?.[0].map((item) => item.json.id)).toEqual(['manual-job']);
		expect(mock.requests[0].qs).toEqual({ limit: 5 });
		expect(JSON.stringify(mock.staticData)).toBe(before);
	});

	it('sinceField updated emits a job again when its updated_at changes', async () => {
		const pages = [
			feedJobsPage([job('job-a', '2026-01-01T12:01:00.000Z')]),
			feedJobsPage([{ ...job('job-a', '2026-01-01T12:01:00.000Z'), updated_at: '2026-01-01T12:02:00.000Z' }]),
		];
		const mock = createPollContext({
			parameters: { sinceField: 'updated' },
			staticData: state('2026-01-01T12:00:00.000Z', [], 'updated'),
			responder: () => ok(pages.shift() ?? feedJobsPage([])),
		});
		const trigger = new BordfeedTrigger();

		expect(ids(await trigger.poll.call(mock.context))).toEqual(['job-a']);
		expect(ids(await trigger.poll.call(mock.context))).toEqual(['job-a']);
		expect(savedState(mock.staticData).seen).toEqual([
			'job-a#2026-01-01T12:01:00.000Z',
			'job-a#2026-01-01T12:02:00.000Z',
		]);
	});

	it('sinceField updated does not emit the same id with the same updated_at twice', async () => {
		const pages = [
			feedJobsPage([job('job-a', '2026-01-01T12:01:00.000Z')]),
			feedJobsPage([job('job-a', '2026-01-01T12:01:00.000Z')]),
		];
		const mock = createPollContext({
			parameters: { sinceField: 'updated' },
			staticData: state('2026-01-01T12:00:00.000Z', [], 'updated'),
			responder: () => ok(pages.shift() ?? feedJobsPage([])),
		});
		const trigger = new BordfeedTrigger();

		expect(ids(await trigger.poll.call(mock.context))).toEqual(['job-a']);
		expect(await trigger.poll.call(mock.context)).toBeNull();
	});

	it('first_visible and created modes suppress a seen id even when its timestamps change', async () => {
		for (const sinceField of ['first_visible', 'created']) {
			const changed = {
				...job('job-a', '2026-01-01T12:01:00.000Z'),
				created_at: '2026-01-01T12:05:00.000Z',
				updated_at: '2026-01-01T12:06:00.000Z',
				first_visible_at: '2026-01-01T12:07:00.000Z',
			};
			const mock = createPollContext({
				parameters: { sinceField },
				staticData: state('2026-01-01T12:00:00.000Z', ['job-a'], sinceField),
				responder: () => ok(feedJobsPage([changed])),
			});
			expect(await new BordfeedTrigger().poll.call(mock.context)).toBeNull();
			expect(savedState(mock.staticData).seen).toEqual(['job-a']);
		}
	});

	it('caps the seen id set at 2000 entries', () => {
		const previous = Array.from({ length: MAX_SEEN_IDS }, (_, index) => `seen-${index}`);
		const merged = mergeSeenIds(previous, ['new-id'], [], 'first_visible', '2026-01-01T00:00:00.000Z');
		expect(merged).toHaveLength(MAX_SEEN_IDS);
		expect(merged[0]).toBe('seen-1');
		expect(merged.at(-1)).toBe('new-id');
	});

	it('prunes updated-mode keys older than the cutoff', () => {
		const merged = mergeSeenIds(
			['job-a#2025-01-01T00:00:00.000Z', 'job-b#2026-01-01T11:59:00.000Z'],
			[],
			[],
			'updated',
			'2026-01-01T11:55:00.000Z',
		);
		expect(merged).toEqual(['job-b#2026-01-01T11:59:00.000Z']);
	});

	it('sends valid page-scoped idempotency keys and client headers', async () => {
		const pages = [feedJobsPage([job('job-1')], 'cursor-2'), feedJobsPage([job('job-2')])];
		const mock = createPollContext({
			parameters: {
				options: { emitOnFirstPoll: true },
			},
			responder: () => ok(pages.shift() ?? feedJobsPage([])),
		});
		await new BordfeedTrigger().poll.call(mock.context);
		for (const [index, request] of mock.requests.entries()) {
			const headers = request.headers as IDataObject;
			expect(headers['X-Bordfeed-Client']).toBe('n8n-bordfeed/0.1.0');
			expect(headers['User-Agent']).toBe('n8n-nodes-bordfeed/0.1.0');
			expect(String(headers['Idempotency-Key'])).toMatch(/^[A-Za-z0-9_.:-]{1,128}$/);
			expect(String(headers['Idempotency-Key'])).toContain(`-p${index + 1}`);
		}
	});
});
