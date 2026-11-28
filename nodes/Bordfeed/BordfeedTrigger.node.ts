import {
	NodeConnectionTypes,
	type IDataObject,
	type INodeExecutionData,
	type INodeType,
	type INodeTypeDescription,
	type IPollFunctions,
	type IN8nHttpFullResponse,
} from 'n8n-workflow';
import { BASE_URL, DEFAULT_HEADERS } from './shared/constants';
import { toBordfeedError } from './shared/errors';
import { locatorValue, searchFeeds } from './shared/listSearch';
import { paginateCursorOrOffset, type BordfeedPage } from './shared/paginate';
import {
	idempotencyKey,
	maxJobTimestamp,
	mergeSeenIds,
	subtractOverlap,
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

function readState(value: unknown, sinceField: SinceField): FeedTriggerState | undefined {
	if (!isRecord(value)) {
		return undefined;
	}
	if (value.sinceField !== sinceField || typeof value.watermark !== 'string') {
		return undefined;
	}
	return {
		watermark: value.watermark,
		sinceField,
		seen: Array.isArray(value.seen) ? value.seen.map(String) : [],
	};
}

function jobIds(jobs: IDataObject[]): string[] {
	return jobs.map((job) => job.id).filter((id): id is string => typeof id === 'string');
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
						description: 'Whether to ask Bordfeed for jobs since the feed shared last_poll marker',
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
						description: 'since=last_poll is shared by every consumer of this feed (webhooks, email digests, exports, MCP poll_feed, other pollers). Turning this on means this trigger and those consumers take new jobs from each other. Leave off unless this workflow is the only consumer.',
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
		): Promise<BordfeedPage<IDataObject>> => {
			const response = (await this.helpers.httpRequestWithAuthentication.call(this, 'bordfeedApi', {
				baseURL: BASE_URL,
				url: `/feeds/${encodeURIComponent(feedId)}/jobs`,
				method: 'GET',
				qs,
				headers: {
					...DEFAULT_HEADERS,
					'Idempotency-Key': idempotencyKey(feedId, keyWatermark, page),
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
			const page = await requestJobs({ limit: 5 }, 1, keyWatermark);
			if (page.data.length === 0) {
				return null;
			}
			return [page.data.map((json) => ({ json }))];
		}

		const staticData = this.getWorkflowStaticData('node');
		const currentFeeds = isRecord(staticData.feeds) ? staticData.feeds : {};
		const previousState = readState(currentFeeds[feedId], sinceField);
		const firstPoll = previousState === undefined;
		const watermarkBase = previousState?.watermark ?? new Date().toISOString();

		if (firstPoll && !emitOnFirstPoll) {
			const page = await requestJobs({ limit: 1 }, 1, watermarkBase);
			const watermark = maxJobTimestamp(page.data, sinceField) ?? watermarkBase;
			const nextState: FeedTriggerState = {
				watermark,
				sinceField,
				seen: jobIds(page.data),
			};
			staticData.feeds = {
				...currentFeeds,
				[feedId]: nextState,
			};
			return null;
		}

		let fetchedCount = 0;
		const since = firstPoll ? undefined : subtractOverlap(watermarkBase);
		const result = await paginateCursorOrOffset<IDataObject>({
			fetchPage: async (token) => {
				const remaining = Math.max(maxJobsPerPoll - fetchedCount, 1);
				const qs: IDataObject = {
					limit: Math.min(100, remaining),
					since_field: sinceField,
				};
				if (useSharedLastPoll) {
					if (token.page === 1) {
						qs.since = 'last_poll';
					}
				} else if (since !== undefined) {
					qs.since = since;
				}
				const page = await requestJobs(qs, token.page, watermarkBase);
				fetchedCount += page.data.length;
				return page;
			},
			limit: maxJobsPerPoll,
			maxPages: 200,
			onTruncated: () => {
				this.logger.warn('Search feeds stop at offset 10000; narrow the feed filters to see more.');
			},
		});

		const seenBefore = new Set(previousState?.seen ?? []);
		const emittedJobs = result.items.filter((job) => {
			const id = job.id;
			return typeof id !== 'string' || !seenBefore.has(id);
		});
		const emittedIds = jobIds(emittedJobs);

		let nextWatermark = watermarkBase;
		if (!useSharedLastPoll && result.exhausted) {
			const maxTimestamp = maxJobTimestamp(result.items, sinceField);
			if (maxTimestamp !== undefined && new Date(maxTimestamp).getTime() > new Date(nextWatermark).getTime()) {
				nextWatermark = maxTimestamp;
			}
		}
		if (!result.exhausted) {
			this.logger.warn(
				'The poll reached its job or page limit before pagination finished. The watermark was kept so the next poll re-reads the window. Use a shorter poll interval or a higher cap.',
			);
		}

		const nextSeen = mergeSeenIds(
			previousState?.seen ?? [],
			emittedIds,
			result.items,
			sinceField,
			subtractOverlap(nextWatermark),
		);
		const nextState: FeedTriggerState = {
			watermark: nextWatermark,
			sinceField,
			seen: nextSeen,
		};
		staticData.feeds = {
			...currentFeeds,
			[feedId]: nextState,
		};

		if (emittedJobs.length === 0) {
			return null;
		}
		return [emittedJobs.map((json) => ({ json }))];
	}
}
