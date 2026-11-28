import type {
	IDataObject,
	IExecuteSingleFunctions,
	IHttpRequestOptions,
	INodeExecutionData,
	IN8nHttpFullResponse,
} from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import {
	buildFeedCreateBody,
	buildFeedExportQuery,
	buildFeedJobsQuery,
	buildFeedUpdateBody,
	buildJobGetQuery,
	buildJobSearchQuery,
} from './payloads';
import { toBordfeedError } from './errors';
import { SIMPLIFY_TARGETS, simplifyFeed, simplifyJob } from './simplify';

function asDataObject(value: unknown): IDataObject {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
		? (value as IDataObject)
		: {};
}

function isMissingParameterError(error: unknown): boolean {
	const message = error instanceof Error ? error.message : String(error);
	return message.startsWith('Could not get parameter');
}

function parameter(context: IExecuteSingleFunctions, name: string, fallback: unknown = undefined): unknown {
	// n8n throws if the parameter is absent and the fallback is undefined, including
	// fields hidden by displayOptions. Only that missing-parameter throw is optional.
	try {
		return context.getNodeParameter(name, fallback);
	} catch (error) {
		if (isMissingParameterError(error)) {
			return fallback;
		}
		throw new NodeOperationError(
			context.getNode(),
			error instanceof Error ? error.message : String(error),
		);
	}
}

export async function prepareJobSearchRequest(
	this: IExecuteSingleFunctions,
	requestOptions: IHttpRequestOptions,
): Promise<IHttpRequestOptions> {
	const additionalFields = asDataObject(parameter(this, 'additionalFields', {}));
	const input: IDataObject = {
		...additionalFields,
		query: parameter(this, 'query', '') as IDataObject[string],
		limit: parameter(this, 'limit', 50) as IDataObject[string],
		returnAll: parameter(this, 'returnAll', false) as IDataObject[string],
	};
	requestOptions.qs = {
		...(requestOptions.qs ?? {}),
		...buildJobSearchQuery(input),
	};
	return requestOptions;
}

export async function prepareJobGetRequest(
	this: IExecuteSingleFunctions,
	requestOptions: IHttpRequestOptions,
): Promise<IHttpRequestOptions> {
	const options = asDataObject(parameter(this, 'options', {}));
	requestOptions.qs = {
		...(requestOptions.qs ?? {}),
		...buildJobGetQuery(options),
	};
	return requestOptions;
}

function collectParameters(context: IExecuteSingleFunctions, names: string[]): IDataObject {
	const input: IDataObject = {};
	for (const name of names) {
		const value = parameter(context, name, undefined);
		if (value !== undefined) {
			input[name] = value as IDataObject[string];
		}
	}
	return input;
}

export async function prepareFeedCreateRequest(
	this: IExecuteSingleFunctions,
	requestOptions: IHttpRequestOptions,
): Promise<IHttpRequestOptions> {
	const input = collectParameters(this, [
		'mode',
		'name',
		'description',
		'templateId',
		'sinceField',
		'search',
		'location',
		'category',
		'workplaceType',
		'countryCode',
		'roleFamily',
		'salaryMin',
		'salaryMax',
		'salaryCurrency',
		'minSalaryUsd',
		'hasSalary',
		'filtersJson',
	]);
	requestOptions.body = buildFeedCreateBody(input);
	return requestOptions;
}

export async function prepareFeedUpdateRequest(
	this: IExecuteSingleFunctions,
	requestOptions: IHttpRequestOptions,
): Promise<IHttpRequestOptions> {
	const updateFields = asDataObject(parameter(this, 'updateFields', {}));
	requestOptions.body = buildFeedUpdateBody(updateFields);
	return requestOptions;
}

export async function prepareFeedJobsRequest(
	this: IExecuteSingleFunctions,
	requestOptions: IHttpRequestOptions,
): Promise<IHttpRequestOptions> {
	const options = asDataObject(parameter(this, 'options', {}));
	const input: IDataObject = {
		...options,
		limit: parameter(this, 'limit', 50) as IDataObject[string],
		returnAll: parameter(this, 'returnAll', false) as IDataObject[string],
	};
	requestOptions.qs = {
		...(requestOptions.qs ?? {}),
		...buildFeedJobsQuery(input),
	};
	return requestOptions;
}

export async function prepareFeedExportRequest(
	this: IExecuteSingleFunctions,
	requestOptions: IHttpRequestOptions,
): Promise<IHttpRequestOptions> {
	const format = String(parameter(this, 'format', 'json'));
	const options = asDataObject(parameter(this, 'options', {}));
	requestOptions.qs = {
		...(requestOptions.qs ?? {}),
		...buildFeedExportQuery({ ...options, format }),
	};
	requestOptions.headers = {
		...(requestOptions.headers ?? {}),
		Accept:
			format === 'csv'
				? 'text/csv'
				: format === 'html'
					? 'text/html'
					: format === 'markdown'
						? 'text/markdown'
						: 'application/json',
	};
	if (format === 'json') {
		requestOptions.json = true;
		delete requestOptions.encoding;
	} else {
		requestOptions.json = false;
		requestOptions.encoding = 'text';
	}
	return requestOptions;
}

export async function checkError(
	this: IExecuteSingleFunctions,
	items: INodeExecutionData[],
	response: IN8nHttpFullResponse,
): Promise<INodeExecutionData[]> {
	if (response.statusCode >= 400) {
		throw toBordfeedError(this.getNode(), response);
	}
	return items;
}

export async function unwrapData(
	this: IExecuteSingleFunctions,
	items: INodeExecutionData[],
	response: IN8nHttpFullResponse,
): Promise<INodeExecutionData[]> {
	const body = response.body;
	if (typeof body === 'object' && body !== null && !Array.isArray(body) && 'data' in body) {
		const data = (body as IDataObject).data;
		if (Array.isArray(data)) {
			return data.map((json) => ({ json: json as IDataObject }));
		}
		if (typeof data === 'object' && data !== null) {
			return [{ json: data as IDataObject }];
		}
	}
	return items;
}

export async function exportOutput(
	this: IExecuteSingleFunctions,
	items: INodeExecutionData[],
	response: IN8nHttpFullResponse,
): Promise<INodeExecutionData[]> {
	const format = String(this.getNodeParameter('format', 'json'));
	let body = response.body;
	if (typeof body === 'string') {
		if (format !== 'json') {
			return [{ json: { format, content: body } }];
		}
		try {
			body = JSON.parse(body) as IDataObject;
		} catch {
			return items;
		}
	}
	if (typeof body === 'object' && body !== null && !Array.isArray(body) && 'data' in body) {
		const data = (body as IDataObject).data;
		if (Array.isArray(data)) {
			return data.map((json) => ({ json: json as IDataObject }));
		}
	}
	return items;
}

export async function mapDeleted(this: IExecuteSingleFunctions): Promise<INodeExecutionData[]> {
	return [{ json: { deleted: true } }];
}

export async function maybeSimplify(
	this: IExecuteSingleFunctions,
	items: INodeExecutionData[],
): Promise<INodeExecutionData[]> {
	const resource = String(this.getNodeParameter('resource', ''));
	const operation = String(this.getNodeParameter('operation', ''));
	const shape = SIMPLIFY_TARGETS[`${resource}:${operation}`];
	if (shape === undefined || this.getNodeParameter('simplify', false) !== true) {
		return items;
	}
	if (resource === 'feed' && operation === 'export' && String(this.getNodeParameter('format', 'json')) !== 'json') {
		return items;
	}
	return items.map((item) => ({
		json: shape === 'job' ? simplifyJob(item.json) : simplifyFeed(item.json),
	}));
}
