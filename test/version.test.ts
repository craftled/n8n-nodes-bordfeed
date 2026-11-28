/* eslint-disable @n8n/community-nodes/no-restricted-imports -- Unit tests inspect local package files and are not runtime code. */
import './setup';
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
	CLIENT_HEADER,
	DEFAULT_HEADERS,
	PACKAGE_VERSION,
	USER_AGENT,
} from '../nodes/Bordfeed/shared/constants';

function readRecursive(directory: string): string[] {
	const entries = fs.readdirSync(directory, { withFileTypes: true });
	const files: string[] = [];
	for (const entry of entries) {
		const fullPath = path.join(directory, entry.name);
		if (entry.isDirectory()) {
			files.push(...readRecursive(fullPath));
		} else if (/\.(ts|json|svg)$/.test(entry.name)) {
			files.push(fullPath);
		}
	}
	return files;
}

describe('package version and policy strings', () => {
	it('keeps the runtime version constant in sync with package.json', () => {
		const packageJson = JSON.parse(fs.readFileSync('package.json', 'utf8')) as { version: string };
		expect(PACKAGE_VERSION).toBe(packageJson.version);
	});

	it('uses a valid client header and honest user agent', () => {
		expect(CLIENT_HEADER).toMatch(/^[a-z0-9][a-z0-9._-]{0,31}\/[0-9A-Za-z.+-]{1,32}$/);
		expect(CLIENT_HEADER).toBe(`n8n-bordfeed/${PACKAGE_VERSION}`);
		expect(USER_AGENT).toBe(`n8n-nodes-bordfeed/${PACKAGE_VERSION}`);
		expect(DEFAULT_HEADERS['X-Bordfeed-Client']).toBe(CLIENT_HEADER);
		expect(DEFAULT_HEADERS['User-Agent']).toBe(USER_AGENT);
	});

	it('has no forbidden wording or em dashes in shipped source and metadata', () => {
		const files = [
			'README.md',
			'package.json',
			...readRecursive('credentials'),
			...readRecursive('nodes'),
		];
		for (const file of files) {
			const content = fs.readFileSync(file, 'utf8');
			expect(content.toLowerCase(), `${file} contains forbidden wording`).not.toContain('beta');
			expect(content, `${file} contains an em dash`).not.toContain('\u2014');
		}
	});

	it('keeps the sort newest adoption TODO in code', () => {
		const paginate = fs.readFileSync('nodes/Bordfeed/shared/paginate.ts', 'utf8');
		const trigger = fs.readFileSync('nodes/Bordfeed/BordfeedTrigger.node.ts', 'utf8');
		expect(paginate).toContain('TODO(sort=newest)');
		expect(trigger + paginate).toContain('PR #1712');
	});

	it('has no runtime dependencies and required package metadata', () => {
		const packageJson = JSON.parse(fs.readFileSync('package.json', 'utf8')) as {
			dependencies?: Record<string, string>;
			keywords: string[];
			license: string;
		};
		expect(packageJson.dependencies ?? {}).toEqual({});
		expect(packageJson.keywords).toContain('n8n-community-node-package');
		expect(packageJson.license).toBe('MIT');
	});
});
