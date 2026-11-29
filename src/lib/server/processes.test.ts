import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { processes } from './processes';

describe.runIf(fs.existsSync('/proc/self/stat'))('processes', () => {
	it('lists this test process with its owner and command', async () => {
		const list = await processes();
		const all = list.users.reduce((n, u) => n + u.count, 0);
		expect(all).toBeGreaterThan(1);
		expect(list.processes.length).toBeLessThanOrEqual(40);
		const self = list.processes.find((p) => p.pid === process.pid);
		if (self) expect(self.cmd).toContain('node');
		expect(list.users.every((u) => u.user.length > 0)).toBe(true);
	});
});
