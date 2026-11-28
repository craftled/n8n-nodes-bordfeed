import {
	NodeApiError,
	NodeConnectionTypes,
	type IDataObject,
	type INodeExecutionData,
	type INodeType,
	type INodeTypeDescription,
	type IPollFunctions,
	type IN8nHttpFullResponse,
	type JsonObject,
} from 'n8n-workflow';
import { BASE_URL, DEFAULT_HEADERS } from './shared/constants';
import { toBordfeedError } from './shared/errors';
import { locatorValue, searchFeeds } from './shared/listSearch';
import { paginateCursorOrOffset, type BordfeedPage } from './shared/paginate';
import {
	idempotencyKey,
	laterTimestamp,
	maxJobTimestamp,
	mergeSeenIds,
	subtractOverlap,
	type FeedContinuation,
	type FeedTriggerState,
	type SinceField,
} from './shared/watermark';

interface TriggerOptions {
	emitOnFirstPoll?: boolean;
	maxJobsPerPoll?: number;
	useSharedLastPoll?: boolean;
}

function isRecord(value: unknown): value is IDataObject {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readContinuation(value: unknown): FeedContinuation | undefined {
	if (!isRecord(value)) {
		return undefined;
	}
	return {
		cursor: typeof value.cursor === 'string' && value.cursor.length > 0 ? value.cursor : undefined,
		offset: typeof value.offset === 'number' ? value.offset : undefined,
		since: typeof value.since === 'string' ? value.since : undefined,
		maxTimestamp: typeof value.maxTimestamp === 'string' ? value.maxTimestamp : undefined,
	};
}

function readState(value: unknown, sinceField: SinceField): FeedTriggerState | undefined {
	if (!isRecord(value)) {
		return undefined;
	}
	if (value.sinceField !== sinceField || typeof value.watermark !== 'string') {
		return undefined;
	}
	const continuation = readContinuation(value.continuation);
	return {
		watermark: value.watermark,
		sinceField,
		seen: Array.isArray(value.seen) ? value.seen.map(String) : [],
		...(continuation ? { continuation } : {}),
	};
}

function jobIds(jobs: IDataObject[]): string[] {
	return jobs.map((job) => job.id).filter((id): id is string => typeof id === 'string');
}

// A saved position that relies on the shared marker is only valid with a cursor or offset, because the marker has moved.
function isResumable(continuation: FeedContinuation | undefined): continuation is FeedContinuation {
	if (continuation === undefined) {
		return false;
	}
	return continuation.since !== 'last_poll' || continuation.cursor !== undefined || continuation.offset !== undefined;
}

function isCursorRejected(error: unknown): boolean {
	const httpCode = isRecord(error) ? error.httpCode : undefined;
	return httpCode === '400' || httpCode === '422';
}

// TODO(sort=newest): when sort=newest with next_cursor is live for search feeds (PR #1712), use it so search-feed polls page in time order. Until then search feeds page by offset and stop at 10000.
export class BordfeedTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Bordfeed Trigger',
		name: 'bordfeedTrigger',
		icon: { light: 'file:bordfeed.svg', dark: 'file:bordfeed.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: 'New jobs in feed',
		description: 'Poll a saved Bordfeed feed for new jobs',
		eventTriggerDescription: 'When new jobs appear in a Bordfeed feed',
		defaults: {
			name: 'Bordfeed Trigger',
		},
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'bordfeedApi', required: true }],
		polling: true,
		properties: [
			{
				displayName: 'Feed',
				name: 'feedId',
				type: 'resourceLocator',
				default: { mode: 'list', value: '' },
				required: true,
				description: 'The saved feed to poll',
				modes: [
					{
						displayName: 'From List',
						name: 'list',
						type: 'list',
						typeOptions: {
							searchListMethod: 'searchFeeds',
							searchable: true,
						},
					},
					{
						displayName: 'By ID',
						name: 'id',
						type: 'string',
						placeholder: 'Feed ID',
					},
				],
			},
			{
				displayName: 'Since Field',
				name: 'sinceField',
				type: 'options',
				default: 'first_visible',
				options: [
					{ name: 'First Visible', value: 'first_visible' },
					{ name: 'Updated', value: 'updated' },
					{ name: 'Created', value: 'created' },
				],
				description: 'Which job timestamp counts as new. Matches the API default.',
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				options: [
					{
						displayName: 'Emit on First Poll',
						name: 'emitOnFirstPoll',
						type: 'boolean',
						default: false,
						// eslint-disable-next-line n8n-nodes-base/node-param-description-boolean-without-whether -- Keep the exact option copy required for this package.
						description: 'Emit jobs already in the feed on the first poll. Off: the first poll only records a starting point.',
					},
					{
						displayName: 'Max Jobs Per Poll',
						name: 'maxJobsPerPoll',
						type: 'number',
						default: 100,
						typeOptions: {
							minValue: 1,
							maxValue: 1000,
						},
						description: 'Maximum jobs to fetch in one poll. This bounds credit spend.',
					},
					{
						displayName: 'Use Shared Last Poll',
						name: 'useSharedLastPoll',
						type: 'boolean',
						default: false,
						description: 'Whether this trigger reads jobs since the feed shared last_poll marker. Either way, every successful first-page poll moves the marker.',
					},
					{
						displayName: 'Shared Marker Warning',
						name: 'useSharedLastPollNotice',
						type: 'notice',
						default: '',
						displayOptions: {
							show: {
								useSharedLastPoll: [true],
							},
						},
						// eslint-disable-next-line n8n-nodes-base/node-param-description-lowercase-first-char -- Keep the exact API parameter name lowercase.
						description: 'since=last_poll is shared by every consumer of this feed (webhooks, email digests, exports, MCP poll_feed, other pollers). Every successful first-page poll moves the marker, with this option on or off. This option only controls whether this trigger reads from the marker. Turning it on means this trigger and those consumers take new jobs from each other. Leave it off unless this workflow is the only consumer. Leaving it off does not stop this trigger from moving the marker.',
					},
				],
			},
			{
				displayName: 'Polling returns full jobs. Each new job costs 1 credit, charged once per organization.',
				name: 'creditsNotice',
				type: 'notice',
				default: '',
			},
		],
	};

	methods = {
		listSearch: {
			searchFeeds,
		},
	};

	async poll(this: IPollFunctions): Promise<INodeExecutionData[][] | null> {
		const feedId = locatorValue(this.getNodeParameter('feedId', '', { extractValue: true }));
		const sinceField = this.getNodeParameter('sinceField', 'first_visible') as SinceField;
		const options = this.getNodeParameter('options', {}) as TriggerOptions;
		const emitOnFirstPoll = options.emitOnFirstPoll === true;
		const useSharedLastPoll = options.useSharedLastPoll === true;
		const maxJobsPerPoll = Math.min(Math.max(Math.floor(options.maxJobsPerPoll ?? 100), 1), 1000);

		const requestJobs = async (
			qs: IDataObject,
			page: number,
			keyWatermark: string,
			keyScope: string,
		): Promise<BordfeedPage<IDataObject>> => {
			const response = (await this.helpers.httpRequestWithAuthentication.call(this, 'bordfeedApi', {
				baseURL: BASE_URL,
				url: `/feeds/${encodeURIComponent(feedId)}/jobs`,
				method: 'GET',
				qs,
				headers: {
					...DEFAULT_HEADERS,
					'Idempotency-Key': idempotencyKey(feedId, keyWatermark, keyScope, page),
				},
				arrayFormat: 'repeat',
				json: true,
				returnFullResponse: true,
				ignoreHttpStatusErrors: true,
			})) as IN8nHttpFullResponse;
			if (response.statusCode >= 400) {
				throw toBordfeedError(this.getNode(), response);
			}
			const body = isRecord(response.body) ? response.body : {};
			return {
				data: Array.isArray(body.data) ? (body.data as IDataObject[]) : [],
				pagination: isRecord(body.pagination)
					? (body.pagination as BordfeedPage<IDataObject>['pagination'])
					: undefined,
			};
		};

		if (this.getMode() === 'manual') {
			const keyWatermark = new Date().toISOString();
			const page = await requestJobs({ limit: 5 }, 1, keyWatermark, 'manual');
			if (page.data.length === 0) {
				return null;
			}
			return [page.data.map((json) => ({ json }))];
		}

		const staticData = this.getWorkflowStaticData('node');
		const currentFeeds = isRecord(staticData.feeds) ? staticData.feeds : {};
		const previousState = readState(currentFeeds[feedId], sinceField);
		const firstPoll = previousState === undefined;
		const pollStartedAt = new Date().toISOString();
		// On the first poll this is the activation time. Later polls keep the saved watermark.
		const watermarkBase = previousState?.watermark ?? pollStartedAt;
		// The sequence changes Idempotency-Key between successful polls, so a watermark that stays put does not replay a cached response.
		const pollSequence = typeof staticData.pollSequence === 'number' ? staticData.pollSequence : 0;
		const keyScope = `s${pollSequence}`;
		const saveState = (nextState: FeedTriggerState): void => {
			staticData.feeds = {
				...currentFeeds,
				[feedId]: nextState,
			};
			staticData.pollSequence = pollSequence + 1;
		};

		if (firstPoll && !emitOnFirstPoll) {
			// The first page only seeds seen ids. Its job timestamps are ignored, so an old search best match cannot become the watermark.
			const page = await requestJobs({ limit: 1 }, 1, watermarkBase, keyScope);
			saveState({
				watermark: watermarkBase,
				sinceField,
				seen: jobIds(page.data),
			});
			return null;
		}

		const seenBefore = new Set(previousState?.seen ?? []);
		const savedPosition = previousState?.continuation;
		const continuation = isResumable(savedPosition) ? savedPosition : undefined;

		const runWindow = async (resume: FeedContinuation | undefined, restart: boolean) => {
			const since = resume !== undefined
				? resume.since
				: useSharedLastPoll
					? 'last_poll'
					: firstPoll
						? undefined
						: subtractOverlap(watermarkBase);
			const sharedSince = since === 'last_poll';
			const windowScope = restart ? `${keyScope}r` : keyScope;
			const countedIds = new Set<string>();
			let newCount = 0;
			const result = await paginateCursorOrOffset<IDataObject>({
				start: { cursor: resume?.cursor, offset: resume?.offset },
				fetchPage: async (token) => {
					const remaining = Math.max(maxJobsPerPoll - newCount, 1);
					const qs: IDataObject = {
						limit: Math.min(100, remaining),
						since_field: sinceField,
					};
					if (token.cursor !== undefined) {
						qs.cursor = token.cursor;
					} else if (token.offset !== undefined) {
						qs.offset = token.offset;
					}
					if (sharedSince) {
						// The shared marker moves on the first page, so only a fresh window sends since=last_poll.
						if (token.page === 1 && resume === undefined) {
							qs.since = 'last_poll';
						}
					} else if (since !== undefined) {
						qs.since = since;
					}
					return requestJobs(qs, token.page, watermarkBase, windowScope);
				},
				limit: maxJobsPerPoll,
				// Only new jobs count toward the cap. Already-emitted jobs do not use up the budget.
				countsTowardLimit: (job) => {
					const id = job.id;
					if (typeof id === 'string') {
						if (seenBefore.has(id) || countedIds.has(id)) {
							return false;
						}
						countedIds.add(id);
					}
					newCount += 1;
					return true;
				},
				maxPages: 200,
				onTruncated: () => {
					this.logger.warn('Search feeds stop at offset 10000; narrow the feed filters to see more.');
				},
			});
			return {
				result,
				since,
				windowMax: laterTimestamp(resume?.maxTimestamp, maxJobTimestamp(result.items, sinceField)),
			};
		};

		let fetched: Awaited<ReturnType<typeof runWindow>>;
		try {
			fetched = await runWindow(continuation, false);
		} catch (error) {
			if (continuation === undefined || !isCursorRejected(error)) {
				throw error instanceof NodeApiError ? error : new NodeApiError(this.getNode(), error as JsonObject);
			}
			this.logger.warn('Bordfeed rejected the saved poll position. Starting a new window from the watermark.');
			fetched = await runWindow(undefined, true);
		}
		const { result, since, windowMax } = fetched;
		// A window with no since is the first-poll emit window. It reads history with no saved position, so it must not be resumed.
		const firstEmitWindow = since === undefined;

		const emittedSet = new Set<string>();
		const emittedJobs = result.items.filter((job) => {
			const id = job.id;
			if (typeof id !== 'string') {
				return true;
			}
			if (seenBefore.has(id) || emittedSet.has(id)) {
				return false;
			}
			emittedSet.add(id);
			return true;
		});
		const emittedIds = jobIds(emittedJobs);

		// A poll that stopped early keeps the watermark and saves its place. Only a drained window moves the watermark.
		let nextWatermark = watermarkBase;
		if (firstEmitWindow) {
			// Jobs older than activation were emitted up to the cap. Start normal windows at activation, not at the history.
			nextWatermark = pollStartedAt;
		} else if (!useSharedLastPoll && result.exhausted && windowMax !== undefined) {
			if (new Date(windowMax).getTime() > new Date(nextWatermark).getTime()) {
				nextWatermark = windowMax;
			}
		}
		const stoppedEarly = !firstEmitWindow && !result.exhausted && !result.truncated;
		if (stoppedEarly) {
			this.logger.warn(
				'The poll reached its job or page limit before pagination finished. The next poll resumes from where this one stopped.',
			);
		}
		const nextContinuation: FeedContinuation | undefined = stoppedEarly
			? {
					cursor: result.nextCursor,
					offset: result.nextOffset,
					since,
					maxTimestamp: windowMax,
				}
			: undefined;

		const nextSeen = mergeSeenIds(
			previousState?.seen ?? [],
			emittedIds,
			result.items,
			sinceField,
			subtractOverlap(nextWatermark),
		);
		saveState({
			watermark: nextWatermark,
			sinceField,
			seen: nextSeen,
			...(nextContinuation ? { continuation: nextContinuation } : {}),
		});

		if (emittedJobs.length === 0) {
			return null;
		}
		return [emittedJobs.map((json) => ({ json }))];
	}
}
