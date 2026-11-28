import { NodeApiError } from 'n8n-workflow';
import type { IN8nHttpFullResponse, INode, JsonObject } from 'n8n-workflow';

interface BordfeedApiErrorDetail {
	code?: string;
	message?: string;
	errors?: unknown[];
	retry_after?: number;
	balance_jobs?: number;
	price_per_job_usd?: number;
	topup_url?: string;
}

interface BordfeedErrorBody {
	error?: BordfeedApiErrorDetail;
	docs_url?: string;
	request_id?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseBody(body: unknown): BordfeedErrorBody {
	if (typeof body === 'string') {
		try {
			const parsed: unknown = JSON.parse(body);
			return isRecord(parsed) ? (parsed as BordfeedErrorBody) : {};
		} catch {
			return {};
		}
	}
	return isRecord(body) ? (body as BordfeedErrorBody) : {};
}

function retryAfterSeconds(response: IN8nHttpFullResponse, detail: BordfeedApiErrorDetail): number | undefined {
	if (typeof detail.retry_after === 'number') {
		return detail.retry_after;
	}
	const headerValue = response.headers['retry-after'] ?? response.headers['Retry-After'];
	const parsed = Number(headerValue);
	return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function validationSummary(errors: unknown[]): string[] {
	return errors.slice(0, 5).map((entry) => {
		if (isRecord(entry)) {
			const location = entry.path ?? entry.field ?? entry.param ?? entry.location;
			const message = entry.message ?? entry.msg ?? entry.reason;
			if (location !== undefined && message !== undefined) {
				return `${String(location)}: ${String(message)}`;
			}
			if (message !== undefined) {
				return String(message);
			}
		}
		return String(entry);
	});
}

export function toBordfeedError(node: INode, response: IN8nHttpFullResponse): NodeApiError {
	const status = response.statusCode;
	const body = parseBody(response.body);
	const detail = body.error ?? {};
	const descriptionParts: string[] = [];
	let message = detail.message ?? `Bordfeed API error ${status}`;

	if (status === 401) {
		descriptionParts.push('Check the API key in the Bordfeed credential.');
	}

	if (status === 402 && detail.topup_url) {
		message = `${message} Top up: ${detail.topup_url}`;
		if (typeof detail.balance_jobs === 'number') {
			descriptionParts.push(`Balance: ${detail.balance_jobs} jobs`);
		}
		if (typeof detail.price_per_job_usd === 'number') {
			descriptionParts.push(`Price per job: $${detail.price_per_job_usd}`);
		}
	}

	if ((status === 429 || status === 503) && detail.retry_after !== undefined) {
		const retrySeconds = retryAfterSeconds(response, detail);
		if (retrySeconds !== undefined) {
			message = `${message} Retry after ${retrySeconds} seconds.`;
		}
	} else if ((status === 429 || status === 503) && response.headers['retry-after'] !== undefined) {
		const retrySeconds = retryAfterSeconds(response, detail);
		if (retrySeconds !== undefined) {
			message = `${message} Retry after ${retrySeconds} seconds.`;
		}
	}

	if (body.request_id) {
		descriptionParts.push(`Request ID: ${body.request_id}`);
	}
	if (body.docs_url) {
		descriptionParts.push(`Docs: ${body.docs_url}`);
	}
	if (Array.isArray(detail.errors) && detail.errors.length > 0) {
		descriptionParts.push(...validationSummary(detail.errors));
	}

	return new NodeApiError(node, body as JsonObject, {
		message,
		description: descriptionParts.join('\n'),
		httpCode: String(status),
	});
}
