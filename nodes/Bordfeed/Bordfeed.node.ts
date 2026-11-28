import { NodeConnectionTypes, type INodeType, type INodeTypeDescription } from 'n8n-workflow';
import { jobDescription } from './resources/job';
import { feedDescription } from './resources/feed';
import { billingDescription } from './resources/billing';
import { BASE_URL, DEFAULT_HEADERS } from './shared/constants';
import { searchFeeds } from './shared/listSearch';

export class Bordfeed implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Bordfeed',
		name: 'bordfeed',
		icon: { light: 'file:bordfeed.svg', dark: 'file:bordfeed.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Search jobs, manage feeds, and export jobs with the Bordfeed API',
		defaults: {
			name: 'Bordfeed',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'bordfeedApi', required: true }],
		requestDefaults: {
			baseURL: BASE_URL,
			headers: { ...DEFAULT_HEADERS },
			ignoreHttpStatusErrors: true,
			arrayFormat: 'repeat',
			json: true,
		},
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'Job',
						value: 'job',
					},
					{
						name: 'Feed',
						value: 'feed',
					},
					{
						name: 'Billing',
						value: 'billing',
					},
				],
				default: 'job',
			},
			...jobDescription,
			...feedDescription,
			...billingDescription,
		],
	};

	methods = {
		listSearch: {
			searchFeeds,
		},
	};
}
