import './setup';
import { describe, expect, it } from 'vitest';
import { BordfeedApi } from '../credentials/BordfeedApi.credentials';
import { BASE_URL } from '../nodes/Bordfeed/shared/constants';

describe('BordfeedApi credential', () => {
	it('uses only the Bearer authorization header', () => {
		const credential = new BordfeedApi();
		expect(credential.authenticate).toEqual({
			type: 'generic',
			properties: {
				headers: {
					Authorization: '=Bearer {{$credentials.apiKey}}',
				},
			},
		});
		expect(JSON.stringify(credential.authenticate)).not.toContain('x-api-key');
	});

	it('tests with GET billing balance on the fixed base URL', () => {
		const credential = new BordfeedApi();
		expect(credential.test.request).toMatchObject({
			baseURL: BASE_URL,
			url: '/billing/balance',
			method: 'GET',
			headers: {
				'X-Bordfeed-Client': 'n8n-bordfeed/0.1.0',
				'User-Agent': 'n8n-nodes-bordfeed/0.1.0',
			},
		});
	});

	it('stores the API key in a password field', () => {
		const credential = new BordfeedApi();
		const apiKey = credential.properties.find((property) => property.name === 'apiKey');
		expect(apiKey).toMatchObject({
			type: 'string',
			required: true,
			typeOptions: { password: true },
		});
	});
});
