import type { IDataObject } from 'n8n-workflow';

class BordfeedValidationError extends Error {}

function isPresent(value: unknown): boolean {
	return value !== undefined && value !== null && value !== '' && !(Array.isArray(value) && value.length === 0);
}

function firstValue(input: IDataObject, snakeKey: string, camelKey: string): unknown {
	return input[snakeKey] ?? input[camelKey];
}

export function commaList(value: unknown): string[] {
	if (Array.isArray(value)) {
		return value.map((entry) => String(entry).trim()).filter(Boolean);
	}
	if (typeof value === 'string') {
		return value.split(',').map((entry) => entry.trim()).filter(Boolean);
	}
	return [];
}

function assign(target: IDataObject, key: string, value: unknown): void {
	if (isPresent(value)) {
		target[key] = value as IDataObject[string];
	}
}

export function parseJsonObject(value: unknown, fieldName: string): IDataObject {
	if (!isPresent(value)) {
		return {};
	}
	if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
		return value as IDataObject;
	}
	if (typeof value === 'string') {
		let parsed: unknown;
		let invalid = false;
		try {
			parsed = JSON.parse(value);
		} catch {
			invalid = true;
		}
		if (!invalid && typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
			return parsed as IDataObject;
		}
		throw new BordfeedValidationError(`${fieldName} must be valid JSON`);
	}
	throw new BordfeedValidationError(`${fieldName} must be a JSON object`);
}

export function buildJobSearchQuery(input: IDataObject): IDataObject {
	const query: IDataObject = {};
	assign(query, 'query', input.query);
	assign(query, 'company', input.company);
	assign(query, 'location', input.location);
	assign(query, 'remote_region', firstValue(input, 'remote_region', 'remoteRegion'));
	assign(query, 'salary_currency', firstValue(input, 'salary_currency', 'salaryCurrency'));
	assign(query, 'salary_unit', firstValue(input, 'salary_unit', 'salaryUnit'));
	assign(query, 'added_since', firstValue(input, 'added_since', 'addedSince'));

	const workplaceTypes = commaList(firstValue(input, 'workplace_type', 'workplaceType'));
	assign(query, 'workplace_type', workplaceTypes);
	const countryCodes = commaList(firstValue(input, 'country_code', 'countryCode'));
	assign(query, 'country_code', countryCodes);
	const roleFamilies = commaList(firstValue(input, 'role_family', 'roleFamily'));
	assign(query, 'role_family', roleFamilies);

	if (typeof firstValue(input, 'has_salary', 'hasSalary') === 'boolean') {
		query.has_salary = firstValue(input, 'has_salary', 'hasSalary') as boolean;
	}
	const minSalary = firstValue(input, 'min_salary_usd', 'minSalaryUsd');
	if (typeof minSalary === 'number') {
		query.min_salary_usd = minSalary;
	}
	const limit = input.returnAll === true ? 100 : input.limit;
	if (typeof limit === 'number') {
		query.limit = Math.min(Math.max(Math.floor(limit), 1), 100);
	}
	return query;
}

export function buildJobGetQuery(input: IDataObject): IDataObject {
	const query: IDataObject = {};
	const include = commaList(input.include);
	if (include.length > 0) {
		query.include = include.join(',');
	}
	return query;
}

export function buildFeedCreateBody(input: IDataObject): IDataObject {
	const body: IDataObject = {
		name: input.name as string,
	};
	const sinceField = firstValue(input, 'since_field', 'sinceField');
	if (isPresent(sinceField)) {
		body.since_field = sinceField as string;
	}

	if (input.mode === 'description') {
		body.description = input.description as string;
		return body;
	}
	if (input.mode === 'template') {
		body.template_id = firstValue(input, 'template_id', 'templateId') as string;
		return body;
	}

	const filters: IDataObject = {};
	assign(filters, 'search', input.search);
	assign(filters, 'location', input.location);
	assign(filters, 'category', commaList(input.category));
	assign(filters, 'workplace_type', commaList(firstValue(input, 'workplace_type', 'workplaceType')));
	assign(filters, 'country_code', commaList(firstValue(input, 'country_code', 'countryCode')));
	assign(filters, 'role_family', commaList(firstValue(input, 'role_family', 'roleFamily')));
	if (typeof firstValue(input, 'salary_min', 'salaryMin') === 'number') {
		filters.salary_min = firstValue(input, 'salary_min', 'salaryMin') as number;
	}
	if (typeof firstValue(input, 'salary_max', 'salaryMax') === 'number') {
		filters.salary_max = firstValue(input, 'salary_max', 'salaryMax') as number;
	}
	assign(filters, 'salary_currency', firstValue(input, 'salary_currency', 'salaryCurrency'));
	if (typeof firstValue(input, 'min_salary_usd', 'minSalaryUsd') === 'number') {
		filters.min_salary_usd = firstValue(input, 'min_salary_usd', 'minSalaryUsd') as number;
	}
	if (typeof firstValue(input, 'has_salary', 'hasSalary') === 'boolean') {
		filters.has_salary = firstValue(input, 'has_salary', 'hasSalary') as boolean;
	}

	Object.assign(filters, parseJsonObject(firstValue(input, 'filters_json', 'filtersJson'), 'Filters JSON'));
	body.filters = filters;
	return body;
}

export function buildFeedUpdateBody(input: IDataObject): IDataObject {
	const body: IDataObject = {};
	if (typeof input.name === 'string' && input.name.length > 0) {
		body.name = input.name;
	}
	if (typeof input.description === 'string' && input.description.length > 0) {
		body.description = input.description;
	}
	if (typeof input.enabled === 'boolean') {
		body.enabled = input.enabled;
	}
	const sinceField = firstValue(input, 'since_field', 'sinceField');
	if (typeof sinceField === 'string' && sinceField.length > 0) {
		body.since_field = sinceField;
	}
	const filters = parseJsonObject(firstValue(input, 'filters_json', 'filtersJson'), 'Filters JSON');
	if (Object.keys(filters).length > 0) {
		body.filters = filters;
	}
	return body;
}

export function buildFeedJobsQuery(input: IDataObject): IDataObject {
	const query: IDataObject = {};
	assign(query, 'since', input.since);
	assign(query, 'since_field', firstValue(input, 'since_field', 'sinceField'));
	assign(query, 'status', input.status);
	const include = commaList(input.include);
	if (include.length > 0) {
		query.include = include.join(',');
	}
	const limit = input.returnAll === true ? 100 : input.limit;
	if (typeof limit === 'number') {
		query.limit = Math.min(Math.max(Math.floor(limit), 1), 100);
	}
	return query;
}

export function buildFeedExportQuery(input: IDataObject): IDataObject {
	const query: IDataObject = {};
	assign(query, 'format', input.format);
	assign(query, 'since', input.since);
	assign(query, 'since_field', firstValue(input, 'since_field', 'sinceField'));
	assign(query, 'status', input.status);
	if (typeof input.limit === 'number') {
		query.limit = Math.min(Math.max(Math.floor(input.limit), 1), 1000);
	}
	return query;
}
