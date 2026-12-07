import { describe, expect, it } from 'vitest';
import { estimatedPct, lastHourPoints, paceView, recentSlope, type UsageWeek } from './usage-core';

const H = 3600;
const start = 1_000_000;
const reset = start + 7 * 24 * H;

function week(hist: [number, number][]): UsageWeek {
	return {
		updated: hist.at(-1)![0],
		reset: new Date(reset * 1000).toISOString(),
		start,
		pct: hist.at(-1)![1],
		hist,
		hourCost: 0,
		sessions: []
	};
}

describe('recentSlope', () => {
	it('fits a straight line through the readings', () => {
		expect(recentSlope([[0, 10], [H, 12], [2 * H, 14]], 2 * H)).toBeCloseTo(2 / H);
	});
	it('ignores readings older than the window', () => {
		expect(recentSlope([[0, 0], [30 * H, 50], [31 * H, 51]], 31 * H)).toBeCloseTo(1 / H);
	});
	it('is flat with fewer than two readings', () => {
		expect(recentSlope([[0, 10]], 0)).toBe(0);
	});
});

describe('paceView', () => {
	it('is under pace when usage trails the clock and the projection stays below 100% before the reset', () => {
		const now = start + 84 * H; // half the week
		const v = paceView(week([[now - 2 * H, 30], [now, 30.2]]), now)!;
		expect(v.pace).toBeCloseTo(50);
		expect(v.status).toBe('under');
	});
	it('is ahead when usage is above even pace but the projection reaches 100% only after the reset', () => {
		const now = start + 84 * H;
		const v = paceView(week([[now - 2 * H, 60], [now, 60]]), now)!;
		expect(v.status).toBe('ahead');
		expect(v.hitAt).toBeNull();
	});
	it('is over when the current rate hits 100% before the reset, and says when', () => {
		const now = start + 84 * H;
		const v = paceView(week([[now - 10 * H, 40], [now, 50]]), now)!; // 1%/h, 50 left
		expect(v.status).toBe('over');
		expect(v.hitAt).toBeCloseTo(now + 50 * H);
	});
	it('is over once the limit is reached', () => {
		const now = start + 100 * H;
		expect(paceView(week([[now, 100]]), now)!.status).toBe('over');
	});
	it('needs a reading and a reset', () => {
		expect(paceView({ ...week([[start, 1]]), pct: null }, start)).toBeNull();
	});
});

describe('estimatedPct', () => {
	it('splits the week percent by cost share', () => {
		expect(estimatedPct(25, 100, 80)).toBe(20);
		expect(estimatedPct(5, 0, 80)).toBe(0);
	});
});

describe('lastHourPoints', () => {
	it('compares the last reading with the newest one at least 50 minutes old', () => {
		expect(lastHourPoints([[0, 10], [600, 11], [H, 12], [H + 600, 13]], H + 600)).toBeCloseTo(2);
	});
	it('is null without a reading that old', () => {
		expect(lastHourPoints([[0, 10], [600, 11]], 600)).toBeNull();
	});
});
