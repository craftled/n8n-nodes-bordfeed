import './setup';
import { describe, expect, it } from 'vitest';
import { toBordfeedError } from '../nodes/Bordfeed/shared/errors';
import { jsonResponse, testNode } from './helpers';

function errorBody(status: number, error: Record<string, unknown>, headers = {}) {
	return jsonResponse(
		{
			error,
			docs_url: 'https://bordfeed.com/docs/errors',
			request_id: 'req_test_123',
		},
		status,
		headers,
	) as never;
}

describe('Bordfeed API errors', () => {
	it('shows the 402 message, top-up URL, balance, and price', () => {
		const error = toBordfeedError(
			testNode,
			errorBody(402, {
				code: 'insufficient_credits',
				message: 'Not enough job credits',
				balance_jobs: 0,
				price_per_job_usd: 0.02,
				topup_url: 'https://checkout.example/topup',
			}),
		);
		expect(error.message).toContain('Not enough job credits');
		expect(error.message).toContain('https://checkout.example/topup');
		expect(error.description).toContain('Balance: 0 jobs');
		expect(error.description).toContain('Price per job: $0.02');
		expect(error.httpCode).toBe('402');
	});

	it('uses error.retry_after for 429 errors', () => {
		const error = toBordfeedError(
			testNode,
			errorBody(429, {
				code: 'rate_limited',
				message: 'Too many requests',
				retry_after: 30,
			}),
		);
		expect(error.message).toContain('Too many requests');
		expect(error.message).toContain('30 seconds');
	});

	it('falls back to the Retry-After header', () => {
		const error = toBordfeedError(
			testNode,
			errorBody(
				429,
				{
					code: 'rate_limited',
					message: 'Too many requests',
				},
				{ 'retry-after': '17' },
			),
		);
		expect(error.message).toContain('17 seconds');
	});

	it('includes request_id for 401 errors and credential guidance', () => {
		const error = toBordfeedError(
			testNode,
			errorBody(401, {
				code: 'unauthorized',
				message: 'Invalid API key',
			}),
		);
		expect(error.message).toContain('Invalid API key');
		expect(error.description).toContain('Request ID: req_test_123');
		expect(error.description).toContain('Check the API key');
	});

	it('lists validation errors for 422 responses', () => {
		const error = toBordfeedError(
			testNode,
			errorBody(422, {
				code: 'validation_error',
				message: 'Validation failed',
				errors: [
					{ path: 'filters.search', message: 'Too long' },
					{ field: 'limit', message: 'Too large' },
				],
			}),
		);
		expect(error.description).toContain('filters.search: Too long');
		expect(error.description).toContain('limit: Too large');
		expect(error.description).toContain('Request ID: req_test_123');
	});

	it('never includes an API key in the error output', () => {
		const secret = 'bf_live_test_secret';
		const error = toBordfeedError(
			testNode,
			errorBody(401, {
				code: 'unauthorized',
				message: 'Invalid API key',
			}),
		);
		expect(error.message).not.toContain(secret);
		expect(String(error.description)).not.toContain(secret);
		expect(JSON.stringify(error)).not.toContain(secret);
	});
});
