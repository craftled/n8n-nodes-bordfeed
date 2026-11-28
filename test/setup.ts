/* eslint-disable @n8n/community-nodes/no-restricted-imports -- Unit tests guard against accidental network use and are not runtime code. */
import http from 'node:http';
import https from 'node:https';
import { vi } from 'vitest';

vi.stubGlobal(
	'fetch',
	vi.fn(() => {
		throw new Error('Network access is disabled in unit tests');
	}),
);

vi.spyOn(http, 'request').mockImplementation(() => {
	throw new Error('Network access is disabled in unit tests');
});
vi.spyOn(https, 'request').mockImplementation(() => {
	throw new Error('Network access is disabled in unit tests');
});
