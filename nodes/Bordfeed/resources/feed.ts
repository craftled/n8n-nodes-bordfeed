import type { INodeProperties } from 'n8n-workflow';
import {
	checkError,
	exportOutput,
	mapDeleted,
	maybeSimplify,
	prepareFeedCreateRequest,
	prepareFeedExportRequest,
	prepareFeedJobsRequest,
	prepareFeedUpdateRequest,
	unwrapData,
} from '../shared/hooks';
import { bordfeedPagination } from '../shared/paginate';
import { ROLE_FAMILY_VALUES } from '../shared/constants';
import { simplifyProperty } from '../shared/simplify';

const showOnlyForFeed = {
	resource: ['feed'],
};

const roleFamilyOptions = ROLE_FAMILY_VALUES.map((value) => ({
	name: value
		.split('_')
		.map((part) => part.charAt(0).toUpperCase() + part.slice(1))
		.join(' '),
	value,
}));

const sinceFieldOptions = [
	{ name: 'First Visible', value: 'first_visible' },
	{ name: 'Updated', value: 'updated' },
	{ name: 'Created', value: 'created' },
];

const feedIdProperty: INodeProperties = {
	displayName: 'Feed',
	name: 'feedId',
	type: 'resourceLocator',
	default: { mode: 'list', value: '' },
	required: true,
	description: 'The saved feed to use',
	displayOptions: {
		show: {
			resource: ['feed'],
			operation: ['get', 'update', 'delete', 'getJobs', 'export'],
		},
	},
	modes: [
		{
			displayName: 'From List',
			name: 'list',
			type: 'list',
			default: '',
			typeOptions: {
				searchListMethod: 'searchFeeds',
				searchable: true,
			},
		},
		{
			displayName: 'By ID',
			name: 'id',
			type: 'string',
			default: '',
			placeholder: 'e.g. 11111111-1111-4111-8111-111111111111',
		},
		] as unknown as INodeProperties['modes'],
};

export const feedDescription: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: {
			show: showOnlyForFeed,
		},
		options: [
			{
				name: 'List',
				value: 'list',
				action: 'List feeds',
				description: 'List saved feeds',
				routing: {
					request: {
						method: 'GET',
						url: '/feeds',
					},
					output: {
						postReceive: [checkError, unwrapData, maybeSimplify],
					},
				},
			},
			{
				name: 'Get',
				value: 'get',
				action: 'Get feed',
				description: 'Get feed details',
				routing: {
					request: {
						method: 'GET',
						url: '=/feeds/{{ toPathSegment($parameter.feedId.value || $parameter.feedId) }}',
					},
					output: {
						postReceive: [checkError, unwrapData, maybeSimplify],
					},
				},
			},
			{
				name: 'Create',
				value: 'create',
				action: 'Create feed',
				description: 'Create a saved feed',
				routing: {
					request: {
						method: 'POST',
						url: '/feeds',
					},
					send: {
						preSend: [prepareFeedCreateRequest],
					},
					output: {
						postReceive: [checkError, unwrapData, maybeSimplify],
					},
				},
			},
			{
				name: 'Update',
				value: 'update',
				action: 'Update feed',
				description: 'Update selected fields on a saved feed',
				routing: {
					request: {
						method: 'PATCH',
						url: '=/feeds/{{ toPathSegment($parameter.feedId.value || $parameter.feedId) }}',
					},
					send: {
						preSend: [prepareFeedUpdateRequest],
					},
					output: {
						postReceive: [checkError, unwrapData, maybeSimplify],
					},
				},
			},
			{
				name: 'Delete',
				value: 'delete',
				action: 'Delete feed',
				description: 'Delete a saved feed permanently',
				routing: {
					request: {
						method: 'DELETE',
						url: '=/feeds/{{ toPathSegment($parameter.feedId.value || $parameter.feedId) }}',
					},
					output: {
						postReceive: [checkError, mapDeleted],
					},
				},
			},
			{
				name: 'Get Jobs',
				value: 'getJobs',
				action: 'Get feed jobs',
				description: 'Get jobs from a saved feed. New full jobs cost credits as described in the Bordfeed pricing.',
				routing: {
					request: {
						method: 'GET',
						url: '=/feeds/{{ toPathSegment($parameter.feedId.value || $parameter.feedId) }}/jobs',
					},
					send: {
						preSend: [prepareFeedJobsRequest],
					},
					output: {
						postReceive: [checkError, unwrapData, maybeSimplify],
					},
				},
			},
			{
				name: 'Export',
				value: 'export',
				action: 'Export feed',
				description: 'Export jobs from a saved feed. Export moves the feed shared last_poll marker.',
				routing: {
					request: {
						method: 'GET',
						url: '=/feeds/{{ toPathSegment($parameter.feedId.value || $parameter.feedId) }}/export',
					},
					send: {
						preSend: [prepareFeedExportRequest],
					},
					output: {
						postReceive: [checkError, exportOutput, maybeSimplify],
					},
				},
			},
		],
		default: 'list',
	},
	feedIdProperty,
	{
		displayName: 'Mode',
		name: 'mode',
		type: 'options',
		default: 'filters',
		displayOptions: {
			show: {
				resource: ['feed'],
				operation: ['create'],
			},
		},
		options: [
			{ name: 'Filters', value: 'filters' },
			{ name: 'Description', value: 'description' },
			{ name: 'Template', value: 'template' },
		],
		description: 'How to define the jobs in the new feed',
	},
	{
		displayName: 'Name',
		name: 'name',
		type: 'string',
		default: '',
		required: true,
		displayOptions: {
			show: {
				resource: ['feed'],
				operation: ['create'],
			},
		},
		description: 'Feed name',
	},
	{
		displayName: 'Description',
		name: 'description',
		type: 'string',
		default: '',
		required: true,
		typeOptions: {
			rows: 4,
		},
		displayOptions: {
			show: {
				resource: ['feed'],
				operation: ['create'],
				mode: ['description'],
			},
		},
		description: 'Describe the jobs you want in plain language',
	},
	{
		displayName: 'Template ID',
		name: 'templateId',
		type: 'string',
		default: '',
		required: true,
		displayOptions: {
			show: {
				resource: ['feed'],
				operation: ['create'],
				mode: ['template'],
			},
		},
		description: 'Template whose filters the feed starts from',
	},
	{
		displayName: 'Search',
		name: 'search',
		type: 'string',
		default: '',
		displayOptions: {
			show: {
				resource: ['feed'],
				operation: ['create'],
				mode: ['filters'],
			},
		},
		description: 'Searches job titles plus location and workplace type',
	},
	{
		displayName: 'Location',
		name: 'location',
		type: 'string',
		default: '',
		displayOptions: {
			show: {
				resource: ['feed'],
				operation: ['create'],
				mode: ['filters'],
			},
		},
		description: 'City, state, or region to match',
	},
	{
		displayName: 'Categories',
		name: 'category',
		type: 'string',
		default: '',
		displayOptions: {
			show: {
				resource: ['feed'],
				operation: ['create'],
				mode: ['filters'],
			},
		},
		description: 'Comma-separated Bordfeed category names',
	},
	{
		displayName: 'Workplace Type',
		name: 'workplaceType',
		type: 'multiOptions',
		default: [],
		options: [
			{ name: 'Remote', value: 'Remote' },
			{ name: 'Hybrid', value: 'Hybrid' },
			{ name: 'On-Site', value: 'On-site' },
		],
		displayOptions: {
			show: {
				resource: ['feed'],
				operation: ['create'],
				mode: ['filters'],
			},
		},
		description: 'Workplace modes to match',
	},
	{
		displayName: 'Country Codes',
		name: 'countryCode',
		type: 'string',
		default: '',
		displayOptions: {
			show: {
				resource: ['feed'],
				operation: ['create'],
				mode: ['filters'],
			},
		},
		description: 'Comma-separated ISO country codes or country names',
	},
	{
		displayName: 'Role Families',
		name: 'roleFamily',
		type: 'multiOptions',
		default: [],
		options: roleFamilyOptions,
		displayOptions: {
			show: {
				resource: ['feed'],
				operation: ['create'],
				mode: ['filters'],
			},
		},
		description: 'Role families to match',
	},
	{
		displayName: 'Salary Minimum',
		name: 'salaryMin',
		type: 'number',
		default: 0,
		displayOptions: {
			show: {
				resource: ['feed'],
				operation: ['create'],
				mode: ['filters'],
			},
		},
		description: 'Minimum posted pay in the job currency and period',
	},
	{
		displayName: 'Salary Maximum',
		name: 'salaryMax',
		type: 'number',
		default: 0,
		displayOptions: {
			show: {
				resource: ['feed'],
				operation: ['create'],
				mode: ['filters'],
			},
		},
		description: 'Maximum posted pay in the job currency and period',
	},
	{
		displayName: 'Salary Currency',
		name: 'salaryCurrency',
		type: 'string',
		default: '',
		placeholder: 'e.g. USD',
		displayOptions: {
			show: {
				resource: ['feed'],
				operation: ['create'],
				mode: ['filters'],
			},
		},
		description: 'ISO 4217 currency code',
	},
	{
		displayName: 'Minimum Salary USD',
		name: 'minSalaryUsd',
		type: 'number',
		default: 0,
		displayOptions: {
			show: {
				resource: ['feed'],
				operation: ['create'],
				mode: ['filters'],
			},
		},
		description: 'Minimum annual pay converted to USD',
	},
	{
		displayName: 'Has Salary',
		name: 'hasSalary',
		type: 'boolean',
		default: false,
		displayOptions: {
			show: {
				resource: ['feed'],
				operation: ['create'],
				mode: ['filters'],
			},
		},
		description: 'Whether to only include jobs that show pay',
	},
	{
		displayName: 'Filters JSON',
		name: 'filtersJson',
		type: 'json',
		default: '{}',
		displayOptions: {
			show: {
				resource: ['feed'],
				operation: ['create'],
				mode: ['filters'],
			},
		},
		description: 'Additional feed filters as a JSON object. These values are merged last.',
	},
	{
		displayName: 'Since Field',
		name: 'sinceField',
		type: 'options',
		default: 'first_visible',
		options: sinceFieldOptions,
		displayOptions: {
			show: {
				resource: ['feed'],
				operation: ['create'],
			},
		},
		description: 'Job timestamp that shared poll markers compare',
	},
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: {
			show: {
				resource: ['feed'],
				operation: ['update'],
			},
		},
		options: [
			{
				displayName: 'Description',
				name: 'description',
				type: 'string',
				default: '',
				typeOptions: {
					rows: 4,
				},
				description: 'Plain-language description compiled into replacement filters',
			},
			{
				displayName: 'Enabled',
				name: 'enabled',
				type: 'boolean',
				default: true,
				description: 'Whether scheduled webhook delivery is enabled',
			},
			{
				displayName: 'Filters JSON',
				name: 'filtersJson',
				type: 'json',
				default: '{}',
				description: 'Replacement filters as a JSON object',
			},
			{
				displayName: 'Name',
				name: 'name',
				type: 'string',
				default: '',
				description: 'Feed name',
			},
			{
				displayName: 'Since Field',
				name: 'sinceField',
				type: 'options',
				default: 'first_visible',
				options: sinceFieldOptions,
				description: 'Job timestamp that shared poll markers compare',
			},
		],
	},
	{
		displayName: 'Return All',
		name: 'returnAll',
		type: 'boolean',
		default: false,
		displayOptions: {
			show: {
				resource: ['feed'],
				operation: ['getJobs'],
			},
		},
		description: 'Whether to return all results or only up to a given limit',
		routing: {
			send: {
				paginate: '={{ $value }}',
			},
			operations: {
				pagination: bordfeedPagination,
			},
		},
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		default: 50,
		displayOptions: {
			show: {
				resource: ['feed'],
				operation: ['getJobs'],
				returnAll: [false],
			},
		},
		typeOptions: {
			minValue: 1,
			maxValue: 100,
		},
		description: 'Max number of results to return',
		routing: {
			output: {
				maxResults: '={{ $value }}',
			},
		},
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: {
			show: {
				resource: ['feed'],
				operation: ['getJobs'],
			},
		},
		options: [
			{
				displayName: 'Since',
				name: 'since',
				type: 'dateTime',
				default: '',
				description: 'Only jobs newer than this ISO timestamp. The first page of any Get Jobs request moves the feed shared last_poll marker, even when since is set.',
			},
			{
				displayName: 'Since Field',
				name: 'sinceField',
				type: 'options',
				default: 'first_visible',
				options: sinceFieldOptions,
				description: 'Which job timestamp the since filter compares',
			},
			{
				displayName: 'Status',
				name: 'status',
				type: 'options',
				default: 'closed',
				options: [
					{ name: 'Closed', value: 'closed' },
					{ name: 'Expired', value: 'expired' },
				],
				description: 'Whether to return closed or expired jobs instead of active ones',
			},
			{
				displayName: 'Include',
				name: 'include',
				type: 'multiOptions',
				default: [],
				options: [
					{ name: 'Highlights', value: 'highlights' },
					{ name: 'HTML Snippet', value: 'html_snippet' },
					{ name: 'Description HTML', value: 'description_html' },
				],
				description: 'Extra job fields to include',
			},
		],
	},
	{
		displayName: 'Format',
		name: 'format',
		type: 'options',
		default: 'json',
		displayOptions: {
			show: {
				resource: ['feed'],
				operation: ['export'],
			},
		},
		options: [
			{ name: 'JSON', value: 'json' },
			{ name: 'CSV', value: 'csv' },
			{ name: 'HTML', value: 'html' },
			{ name: 'Markdown', value: 'markdown' },
		],
		description: 'Export format',
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: {
			show: {
				resource: ['feed'],
				operation: ['export'],
			},
		},
		options: [
			{
				displayName: 'Since',
				name: 'since',
				type: 'dateTime',
				default: '',
				description: 'Only jobs newer than this ISO timestamp. Export moves the feed shared last_poll marker.',
			},
			{
				displayName: 'Since Field',
				name: 'sinceField',
				type: 'options',
				default: 'first_visible',
				options: sinceFieldOptions,
				description: 'Which job timestamp the since filter compares',
			},
			{
				displayName: 'Status',
				name: 'status',
				type: 'options',
				default: 'closed',
				options: [
					{ name: 'Closed', value: 'closed' },
					{ name: 'Expired', value: 'expired' },
				],
				description: 'Whether to export closed or expired jobs instead of active ones',
			},
			{
				displayName: 'Limit',
				name: 'limit',
				type: 'number',
				default: 50,
				typeOptions: {
					minValue: 1,
					maxValue: 1000,
				},
				description: 'Max number of results to return',
			},
		],
	},
	simplifyProperty({
		show: {
			resource: ['feed'],
			operation: ['list', 'get', 'create', 'update', 'getJobs'],
		},
	}),
	simplifyProperty({
		show: {
			resource: ['feed'],
			operation: ['export'],
			format: ['json'],
		},
	}),
];
