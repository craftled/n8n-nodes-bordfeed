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
	dedupeKey,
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
		emitHistory: value.emitHistory === true ? true : undefined,
		activatedAt: typeof value.activatedAt === 'string' ? value.activatedAt : undefined,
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

function dedupeKeys(jobs: IDataObject[], sinceField: SinceField): string[] {
	return jobs.map((job) => dedupeKey(job, sinceField)).filter((key): key is string => key !== undefined);
}

// A continuation saved with since=last_poll came from an earlier build. Its marker has moved, so it is never resumed.
// Any other saved position keeps its own since, including an omitted one, so the window it belongs to does not move.
function isResumable(continuation: FeedContinuation | undefined): continuation is FeedContinuation {
	return continuation !== undefined && continuation.since !== 'last_poll';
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

		// Reads the feed snapshot. This is not a jobs poll, so it does not move the shared marker.
		const readSharedSince = async (): Promise<string | undefined> => {
			const response = (await this.helpers.httpRequestWithAuthentication.call(this, 'bordfeedApi', {
				baseURL: BASE_URL,
				url: `/feeds/${encodeURIComponent(feedId)}`,
				method: 'GET',
				headers: DEFAULT_HEADERS,
				json: true,
				returnFullResponse: true,
				ignoreHttpStatusErrors: true,
			})) as IN8nHttpFullResponse;
			if (response.statusCode >= 400) {
				throw toBordfeedError(this.getNode(), response);
			}
			const body = isRecord(response.body) ? response.body : {};
			const feed = isRecord(body.data) ? body.data : {};
			return typeof feed.last_poll_at === 'string' ? feed.last_poll_at : undefined;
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
			// The first page only seeds seen keys. Its job timestamps are ignored, so an old search best match cannot become the watermark.
			const page = await requestJobs({ limit: 1 }, 1, watermarkBase, keyScope);
			saveState({
				watermark: watermarkBase,
				sinceField,
				seen: dedupeKeys(page.data, sinceField),
			});
			return null;
		}

		const seenBefore = new Set(previousState?.seen ?? []);
		const savedPosition = previousState?.continuation;
		const continuation = isResumable(savedPosition) ? savedPosition : undefined;
		// Activation time. A draining first-poll emit window keeps it as the watermark until the window is exhausted.
		const activatedAt = continuation?.activatedAt ?? watermarkBase;

		// `window` is the saved position of the window being read. Undefined starts a fresh window.
		// `restart` drops the saved cursor or offset and reads the same window from its first page.
		const runWindow = async (window: FeedContinuation | undefined, restart: boolean) => {
			let since: string | undefined;
			let emitHistory: boolean;
			if (window !== undefined) {
				since = window.since;
				emitHistory = window.emitHistory === true;
			} else {
				// A fresh shared window snapshots last_poll_at once. Every page of the window uses that timestamp.
				since = useSharedLastPoll
					? await readSharedSince()
					: firstPoll && emitOnFirstPoll
						? undefined
						: subtractOverlap(watermarkBase);
				emitHistory = since === undefined && firstPoll && emitOnFirstPoll;
			}
			const windowScope = restart ? `${keyScope}r` : keyScope;
			const start = restart ? {} : { cursor: window?.cursor, offset: window?.offset };
			const countedKeys = new Set<string>();
			let newCount = 0;
			const result = await paginateCursorOrOffset<IDataObject>({
				start,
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
					// Every page uses the window's since. The shared marker is never sent, because page 1 moves it.
					if (since !== undefined) {
						qs.since = since;
					}
					return requestJobs(qs, token.page, watermarkBase, windowScope);
				},
				limit: maxJobsPerPoll,
				// Only new jobs count toward the cap. Already-emitted jobs do not use up the budget.
				countsTowardLimit: (job) => {
					const key = dedupeKey(job, sinceField);
					if (key !== undefined) {
						if (seenBefore.has(key) || countedKeys.has(key)) {
							return false;
						}
						countedKeys.add(key);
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
				emitHistory,
				windowMax: emitHistory ? undefined : laterTimestamp(window?.maxTimestamp, maxJobTimestamp(result.items, sinceField)),
			};
		};

		let fetched: Awaited<ReturnType<typeof runWindow>>;
		try {
			fetched = await runWindow(continuation, false);
		} catch (error) {
			if (continuation === undefined || !isCursorRejected(error)) {
				throw error instanceof NodeApiError ? error : new NodeApiError(this.getNode(), error as JsonObject);
			}
			this.logger.warn('Bordfeed rejected the saved poll position. Reading the same window again from its first page.');
			fetched = await runWindow(continuation, true);
		}
		const { result, since, emitHistory, windowMax } = fetched;

		const emittedSet = new Set<string>();
		const emittedJobs = result.items.filter((job) => {
			const key = dedupeKey(job, sinceField);
			if (key === undefined) {
				return true;
			}
			if (seenBefore.has(key) || emittedSet.has(key)) {
				return false;
			}
			emittedSet.add(key);
			return true;
		});
		const emittedKeys = dedupeKeys(emittedJobs, sinceField);

		// A poll that stopped early keeps its place. Only a drained window moves the watermark.
		let nextWatermark = watermarkBase;
		if (emitHistory) {
			// The emit window reads history, so the watermark stays at activation. When it drains, normal windows start there.
			nextWatermark = activatedAt;
		} else if (!useSharedLastPoll && result.exhausted && windowMax !== undefined) {
			if (new Date(windowMax).getTime() > new Date(nextWatermark).getTime()) {
				nextWatermark = windowMax;
			}
		}
		const stoppedEarly = !result.exhausted && !result.truncated;
		if (stoppedEarly) {
			if (emitHistory) {
				this.logger.warn(
					'Remaining first-poll history will be emitted on later polls, each bounded by Max Jobs Per Poll. Each new full job costs 1 credit.',
				);
			} else {
				this.logger.warn(
					'The poll reached its job or page limit before pagination finished. The next poll resumes from where this one stopped.',
				);
			}
		}
		const nextContinuation: FeedContinuation | undefined = stoppedEarly
			? {
					cursor: result.nextCursor,
					offset: result.nextOffset,
					since,
					maxTimestamp: emitHistory ? undefined : windowMax,
					...(emitHistory ? { emitHistory: true, activatedAt } : {}),
				}
			: undefined;

		// The emit window reads history older than the cutoff, so it does not prune seen keys.
		const nextSeen = mergeSeenIds(
			previousState?.seen ?? [],
			emittedKeys,
			result.items,
			sinceField,
			emitHistory ? undefined : subtractOverlap(nextWatermark),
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
