import type { IDataObject } from 'n8n-workflow';

export type SinceField = 'first_visible' | 'updated' | 'created';

export interface FeedContinuation {
	cursor?: string;
	offset?: number;
	since?: string;
	maxTimestamp?: string;
}

export interface FeedTriggerState {
	watermark: string;
	sinceField: SinceField;
	seen: string[];
	continuation?: FeedContinuation;
}

export const OVERLAP_MS = 5 * 60 * 1000;
export const MAX_SEEN_IDS = 2000;

const timestampFields: Record<SinceField, string> = {
	first_visible: 'first_visible_at',
	updated: 'updated_at',
	created: 'created_at',
};

export function subtractOverlap(isoTimestamp: string): string {
	return new Date(new Date(isoTimestamp).getTime() - OVERLAP_MS).toISOString();
}

export function jobTimestamp(job: IDataObject, sinceField: SinceField): string | undefined {
	const configured = job[timestampFields[sinceField]];
	const fallback = job.created_at;
	const value = typeof configured === 'string' && configured.length > 0 ? configured : fallback;
	return typeof value === 'string' && value.length > 0 ? value : undefined;
}

export function laterTimestamp(a: string | undefined, b: string | undefined): string | undefined {
	if (a === undefined) {
		return b;
	}
	if (b === undefined) {
		return a;
	}
	return new Date(b).getTime() > new Date(a).getTime() ? b : a;
}

export function maxJobTimestamp(jobs: IDataObject[], sinceField: SinceField): string | undefined {
	let max: string | undefined;
	for (const job of jobs) {
		const timestamp = jobTimestamp(job, sinceField);
		if (timestamp !== undefined && (max === undefined || new Date(timestamp).getTime() > new Date(max).getTime())) {
			max = timestamp;
		}
	}
	return max;
}

export function mergeSeenIds(
	previousSeen: string[],
	emittedIds: string[],
	fetchedJobs: IDataObject[],
	sinceField: SinceField,
	cutoffIso: string,
): string[] {
	const cutoff = new Date(cutoffIso).getTime();
	const staleIds = new Set<string>();
	for (const job of fetchedJobs) {
		const id = typeof job.id === 'string' ? job.id : undefined;
		const timestamp = jobTimestamp(job, sinceField);
		if (id !== undefined && timestamp !== undefined && new Date(timestamp).getTime() < cutoff) {
			staleIds.add(id);
		}
	}
	const merged: string[] = [];
	const present = new Set<string>();
	for (const id of [...previousSeen, ...emittedIds]) {
		if (!staleIds.has(id) && !present.has(id)) {
			present.add(id);
			merged.push(id);
		}
	}
	return merged.slice(-MAX_SEEN_IDS);
}

export function idempotencyKey(feedId: string, watermark: string, scope: string, page: number): string {
	const safeFeed = feedId.slice(0, 8).replace(/[^A-Za-z0-9_.:-]/g, '') || 'feed';
	const safeWatermark = watermark.replace(/[^A-Za-z0-9_.:-]/g, '') || 'initial';
	const safeScope = scope.replace(/[^A-Za-z0-9_.:-]/g, '') || 'poll';
	return `n8n-${safeFeed}-${safeWatermark}-${safeScope}-p${page}`.slice(0, 128);
}
