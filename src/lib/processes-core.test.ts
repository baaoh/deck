import { describe, expect, it } from 'vitest';
import { parsePasswd, parseStat, processList, uidFromStatus, type ProcSample } from './processes-core';

// 52 fields as the kernel writes them; utime 14, stime 15, rss 24 (1-based).
const stat = (pid: number, name: string, utime: number, stime: number, rss: number) =>
	`${pid} (${name}) S 1 1 1 0 -1 4194560 100 0 0 0 ${utime} ${stime} 0 0 20 0 1 0 100 1000000 ${rss} 18446744073709551615 0 0 0 0 0 0 0 0 0 0 0 0 17 3 0 0 0 0 0 0 0 0 0 0 0 0 0`;

describe('parseStat', () => {
	it('reads the CPU ticks and resident pages', () => {
		expect(parseStat(stat(42, 'node', 300, 50, 2048))).toEqual({ pid: 42, name: 'node', ticks: 350, rssPages: 2048 });
	});

	it('keeps a name with spaces and parentheses', () => {
		expect(parseStat(stat(7, 'Web Content (x)', 1, 2, 3))?.name).toBe('Web Content (x)');
	});

	it('rejects a truncated line', () => {
		expect(parseStat('12 (sh) S 1')).toBeNull();
	});
});

describe('uid and user names', () => {
	it('takes the real uid from status', () => {
		expect(uidFromStatus('Name:\tnode\nUid:\t1001\t1001\t1001\t1001\n')).toBe(1001);
		expect(uidFromStatus('Name:\tnode\n')).toBeNull();
	});

	it('maps uids to names', () => {
		const users = parsePasswd('root:x:0:0:root:/root:/bin/bash\nrunner:x:1001:1001::/home/runner:/bin/sh\n');
		expect(users.get(1001)).toBe('runner');
		expect(users.get(0)).toBe('root');
	});
});

describe('processList', () => {
	const p = (pid: number, uid: number, ticks: number, rssPages = 1): ProcSample => ({ pid, name: `p${pid}`, uid, ticks, rssPages, cmd: '' });
	const opts = { seconds: 1, cores: 4, clkTck: 100, pageSize: 4096, users: new Map([[1, 'alice'], [2, 'runner']]), limit: 2 };

	it('turns ticks into a share of the whole machine, busiest first', () => {
		// 4 cores for 1 s = 400 ticks of budget.
		const list = processList([p(1, 1, 0), p(2, 2, 100)], [p(1, 1, 40), p(2, 2, 300), p(3, 2, 20)], opts);
		expect(list.processes.map((r) => [r.pid, r.cpu])).toEqual([
			[2, 50],
			[1, 10]
		]);
		expect(list.processes[0]).toMatchObject({ user: 'runner', cmd: '[p2]', mem: 4096 });
	});

	it('totals every process per user, not just the listed ones', () => {
		const list = processList([], [p(1, 1, 40), p(2, 2, 200), p(3, 2, 20), p(4, 9, 0)], opts);
		expect(list.users).toEqual([
			{ user: 'runner', cpu: 55, mem: 8192, count: 2 },
			{ user: 'alice', cpu: 10, mem: 4096, count: 1 },
			{ user: '9', cpu: 0, mem: 4096, count: 1 }
		]);
	});
});
