import type { INodeProperties } from 'n8n-workflow';
import { checkError, maybeSimplify, prepareJobGetRequest, prepareJobSearchRequest, unwrapData } from '../shared/hooks';
import { bordfeedPagination } from '../shared/paginate';
import { REMOTE_REGION_VALUES, ROLE_FAMILY_VALUES } from '../shared/constants';
import { simplifyProperty } from '../shared/simplify';

const showOnlyForJob = {
	resource: ['job'],
};

const showOnlyForJobSearch = {
	operation: ['search'],
	resource: ['job'],
};

const showOnlyForJobGet = {
	operation: ['get'],
	resource: ['job'],
};

const roleFamilyOptions = ROLE_FAMILY_VALUES.map((value) => ({
	name: value
		.split('_')
		.map((part) => part.charAt(0).toUpperCase() + part.slice(1))
		.join(' '),
	value,
}));

const remoteRegionOptions = REMOTE_REGION_VALUES.map((value) => ({ name: value, value }));

export const jobDescription: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: {
			show: showOnlyForJob,
		},
		options: [
			{
				name: 'Search',
				value: 'search',
				action: 'Search jobs',
				description: 'Search jobs across Bordfeed',
				routing: {
					request: {
						method: 'GET',
						url: '/jobs',
					},
					send: {
						preSend: [prepareJobSearchRequest],
					},
					output: {
						postReceive: [checkError, unwrapData, maybeSimplify],
					},
				},
			},
			{
				name: 'Get',
				value: 'get',
				action: 'Get job',
				description: 'Get a job by ID. Fetching a new full job costs 1 credit, charged once per organization.',
				routing: {
					request: {
						method: 'GET',
						url: '=/jobs/{{ toPathSegment($parameter.jobId) }}',
					},
					send: {
						preSend: [prepareJobGetRequest],
					},
					output: {
						postReceive: [checkError, unwrapData, maybeSimplify],
					},
				},
			},
		],
		default: 'search',
	},
	{
		displayName: 'Query',
		name: 'query',
		type: 'string',
		default: '',
		displayOptions: {
			show: showOnlyForJobSearch,
		},
		placeholder: 'e.g. senior react engineer',
		description: 'Keywords to search for, for example senior react engineer',
	},
	{
		displayName: 'Job ID',
		name: 'jobId',
		type: 'string',
		default: '',
		required: true,
		placeholder: 'e.g. 11111111-1111-4111-8111-111111111111',
		displayOptions: {
			show: showOnlyForJobGet,
		},
		description: 'The job ID or slug to retrieve',
	},
	{
		displayName: 'Return All',
		name: 'returnAll',
		type: 'boolean',
		default: false,
		displayOptions: {
			show: showOnlyForJobSearch,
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
				...showOnlyForJobSearch,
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
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: {
			show: showOnlyForJobSearch,
		},
		options: [
			{
				displayName: 'Added Since',
				name: 'addedSince',
				type: 'dateTime',
				default: '',
				description: 'Only jobs Bordfeed first added after this time',
			},
			{
				displayName: 'Company',
				name: 'company',
				type: 'string',
				default: '',
				description: 'Employer name',
			},
			{
				displayName: 'Country Codes',
				name: 'countryCode',
				type: 'string',
				default: '',
				description: 'Comma-separated ISO 3166-1 alpha-2 country codes, for example US,DE',
			},
			{
				displayName: 'Has Salary',
				name: 'hasSalary',
				type: 'boolean',
				default: false,
				description: 'Whether to only return jobs that list a salary',
			},
			{
				displayName: 'Location',
				name: 'location',
				type: 'string',
				default: '',
				description: 'City, region, or state text',
			},
			{
				displayName: 'Minimum Salary USD',
				name: 'minSalaryUsd',
				type: 'number',
				default: 0,
				typeOptions: {
					minValue: 0,
				},
				description: 'Minimum annual pay converted to USD',
			},
			{
				displayName: 'Remote Region',
				name: 'remoteRegion',
				type: 'options',
				default: 'Worldwide',
				options: remoteRegionOptions,
				description: 'Remote candidate region',
			},
			{
				displayName: 'Role Families',
				name: 'roleFamily',
				type: 'multiOptions',
				default: [],
				options: roleFamilyOptions,
				description: 'Role families to match',
			},
			{
				displayName: 'Salary Currency',
				name: 'salaryCurrency',
				type: 'string',
				default: '',
				placeholder: 'e.g. USD',
				description: 'ISO 4217 currency code of the posted pay',
			},
			{
				displayName: 'Salary Unit',
				name: 'salaryUnit',
				type: 'options',
				default: 'year',
				options: [
					{ name: 'Day', value: 'day' },
					{ name: 'Hour', value: 'hour' },
					{ name: 'Month', value: 'month' },
					{ name: 'Project', value: 'project' },
					{ name: 'Week', value: 'week' },
					{ name: 'Year', value: 'year' },
				],
				description: 'Salary period',
			},
			{
				displayName: 'Workplace Type',
				name: 'workplaceType',
				type: 'multiOptions',
				default: [],
				options: [
					{ name: 'Remote', value: 'remote' },
					{ name: 'Hybrid', value: 'hybrid' },
					{ name: 'On-Site', value: 'on-site' },
				],
				description: 'Workplace modes to match',
			},
		],
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: {
			show: showOnlyForJobGet,
		},
		options: [
			{
				displayName: 'Include',
				name: 'include',
				type: 'multiOptions',
				default: [],
				options: [{ name: 'Description HTML', value: 'description_html' }],
				description: 'Extra job fields to include',
			},
		],
	},
	simplifyProperty({
		show: {
			resource: ['job'],
			operation: ['search', 'get'],
		},
	}),
];
