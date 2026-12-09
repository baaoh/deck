// The Usage page's numbers: where the weekly limit stands against an even pace,
// and when the current rate would hit 100%. The readings come from an outside
// usage watcher (week.json, see routes/api/agent/usage); this file only does
// the arithmetic, Node-free so it is tested without a browser.

export interface UsageRow {
	// The claude session id; null for a row that sums ended sessions per project.
	uuid: string | null;
	dir: string;
	label: string;
	cost: number;
	sessions: number;
	deckId?: string;
}

export interface UsageWeek {
	updated: number; // seconds
	reset: string | null; // ISO
	start: number | null; // seconds
	pct: number | null;
	hist: [number, number][]; // [seconds, percent]
	hourCost: number;
	sessions: UsageRow[];
	hourSessions?: UsageRow[]; // the same rows, for the last hour's cost
	// Cost per project: a Run's worktree counts toward its repo, and every
	// session is summed, also those too small to be listed one by one.
	projects?: UsageRow[];
	hourProjects?: UsageRow[];
}

export type PaceStatus = 'under' | 'ahead' | 'over';

export interface PaceView {
	pace: number; // percent of the week gone
	status: PaceStatus;
	hitAt: number | null; // seconds; when the projection reaches 100%, if before it flattens out
	slope: number; // percent per second over the projection window
}

// The projection follows the last day's readings, so a busy afternoon moves it
// but a quiet start to the week doesn't hold it down.
const PROJECTION_WINDOW_S = 24 * 3600;

// Least-squares slope of percent over time for the readings in the window.
export function recentSlope(hist: [number, number][], now: number, windowS = PROJECTION_WINDOW_S): number {
	const pts = hist.filter(([t]) => now - t <= windowS);
	if (pts.length < 2) return 0;
	const mt = pts.reduce((s, [t]) => s + t, 0) / pts.length;
	const mp = pts.reduce((s, [, p]) => s + p, 0) / pts.length;
	let num = 0;
	let den = 0;
	for (const [t, p] of pts) {
		num += (t - mt) * (p - mp);
		den += (t - mt) ** 2;
	}
	return den ? num / den : 0;
}

export function paceView(week: UsageWeek, now: number): PaceView | null {
	if (week.pct == null || week.start == null || !week.reset) return null;
	const reset = Date.parse(week.reset) / 1000;
	const span = reset - week.start;
	const pace = span > 0 ? Math.min(100, Math.max(0, (100 * (now - week.start)) / span)) : 0;
	const slope = recentSlope(week.hist, now);
	const last = week.hist.at(-1) ?? [now, week.pct];
	const hitAt = week.pct >= 100 ? last[0] : slope > 0 ? last[0] + (100 - last[1]) / slope : null;
	const status: PaceStatus =
		hitAt != null && hitAt < reset ? 'over' : week.pct > pace ? 'ahead' : 'under';
	return { pace, status, hitAt, slope };
}

// Weekly percent points used in the last hour: now against the newest reading
// at least 50 minutes old (the watcher reads every 10). Null until there is one.
export function lastHourPoints(hist: [number, number][], now: number): number | null {
	const last = hist.at(-1);
	const before = hist.findLast(([t]) => now - t >= 50 * 60);
	return last && before ? Math.max(0, last[1] - before[1]) : null;
}

// A session's share of the weekly limit, estimated: the API reports only the
// total, so each session gets the part its cost is of all the week's cost.
export function estimatedPct(cost: number, totalCost: number, weekPct: number): number {
	return totalCost > 0 ? (cost / totalCost) * weekPct : 0;
}
