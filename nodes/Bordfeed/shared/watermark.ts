import type { IDataObject } from 'n8n-workflow';

export type SinceField = 'first_visible' | 'updated' | 'created';

export interface FeedContinuation {
	cursor?: string;
	offset?: number;
	since?: string;
	maxTimestamp?: string;
	// Set while the first-poll emit window (history read with no since) is still draining.
	emitHistory?: boolean;
	// The activation time saved by the first emit poll. The watermark moves to it when that window is exhausted.
	activatedAt?: string;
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

// Dedupe key for a job. In updated mode a job is new again when its timestamp changes, so the key is id#timestamp.
// Other since fields dedupe by id alone.
export function dedupeKey(job: IDataObject, sinceField: SinceField): string | undefined {
	const id = job.id;
	if (typeof id !== 'string') {
		return undefined;
	}
	if (sinceField !== 'updated') {
		return id;
	}
	const timestamp = jobTimestamp(job, sinceField);
	return timestamp === undefined ? id : `${id}#${timestamp}`;
}

// Timestamp part of an updated-mode key, or undefined for an id-only key.
function keyTimestamp(key: string): number | undefined {
	const separator = key.lastIndexOf('#');
	if (separator < 0) {
		return undefined;
	}
	const time = new Date(key.slice(separator + 1)).getTime();
	return Number.isNaN(time) ? undefined : time;
}

// cutoffIso undefined skips pruning. Used for the first-poll emit window, which reads history older than the cutoff.
export function mergeSeenIds(
	previousSeen: string[],
	emittedKeys: string[],
	fetchedJobs: IDataObject[],
	sinceField: SinceField,
	cutoffIso: string | undefined,
): string[] {
	const staleKeys = new Set<string>();
	const cutoff = cutoffIso === undefined ? undefined : new Date(cutoffIso).getTime();
	if (cutoff !== undefined) {
		for (const job of fetchedJobs) {
			const key = dedupeKey(job, sinceField);
			const timestamp = jobTimestamp(job, sinceField);
			if (key !== undefined && timestamp !== undefined && new Date(timestamp).getTime() < cutoff) {
				staleKeys.add(key);
			}
		}
	}
	const merged: string[] = [];
	const present = new Set<string>();
	for (const key of [...previousSeen, ...emittedKeys]) {
		if (present.has(key) || staleKeys.has(key)) {
			continue;
		}
		if (cutoff !== undefined && sinceField === 'updated') {
			const time = keyTimestamp(key);
			if (time !== undefined && time < cutoff) {
				continue;
			}
		}
		present.add(key);
		merged.push(key);
	}
	return merged.slice(-MAX_SEEN_IDS);
}

export function idempotencyKey(feedId: string, watermark: string, scope: string, page: number): string {
	const safeFeed = feedId.slice(0, 8).replace(/[^A-Za-z0-9_.:-]/g, '') || 'feed';
	const safeWatermark = watermark.replace(/[^A-Za-z0-9_.:-]/g, '') || 'initial';
	const safeScope = scope.replace(/[^A-Za-z0-9_.:-]/g, '') || 'poll';
	return `n8n-${safeFeed}-${safeWatermark}-${safeScope}-p${page}`.slice(0, 128);
}
