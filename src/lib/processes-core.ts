// The machine's busiest processes for the meter's process list, from two reads
// of /proc a moment apart. Pure parsing and arithmetic; reading is in
// server/processes.ts.

export interface ProcSample {
	pid: number;
	name: string;
	uid: number;
	ticks: number; // user + system CPU time so far, in clock ticks
	rssPages: number;
	cmd: string;
}

export interface ProcessRow {
	pid: number;
	user: string;
	name: string;
	cmd: string;
	cpu: number; // percent of the whole machine, so the rows add up to the meter's CPU
	mem: number; // resident bytes
}

export interface ProcessList {
	processes: ProcessRow[];
	users: { user: string; cpu: number; mem: number; count: number }[];
}

// /proc/<pid>/stat: "pid (comm) state ppid ...". The name may hold spaces and
// parentheses, so the fields are counted from the last ')'.
export function parseStat(text: string): { pid: number; name: string; ticks: number; rssPages: number } | null {
	const open = text.indexOf('(');
	const close = text.lastIndexOf(')');
	if (open < 0 || close < open) return null;
	const f = text.slice(close + 2).split(' ');
	// After the name: state is f[0], utime f[11], stime f[12], rss f[21].
	const utime = Number(f[11]);
	const stime = Number(f[12]);
	const rss = Number(f[21]);
	if (![utime, stime, rss].every(Number.isFinite)) return null;
	return { pid: Number(text.slice(0, open)), name: text.slice(open + 1, close), ticks: utime + stime, rssPages: rss };
}

// The real uid from /proc/<pid>/status.
export function uidFromStatus(text: string): number | null {
	const m = /^Uid:\s+(\d+)/m.exec(text);
	return m ? Number(m[1]) : null;
}

// uid -> name from /etc/passwd.
export function parsePasswd(text: string): Map<number, string> {
	const users = new Map<number, string>();
	for (const line of text.split('\n')) {
		const [name, , uid] = line.split(':');
		if (name && uid && /^\d+$/.test(uid)) users.set(Number(uid), name);
	}
	return users;
}

// CPU per process over the gap between two samples, busiest first. A process
// that started in between is measured from zero.
export function processList(
	before: ProcSample[],
	after: ProcSample[],
	opts: { seconds: number; cores: number; clkTck: number; pageSize: number; users: Map<number, string>; limit: number }
): ProcessList {
	const prev = new Map(before.map((p) => [p.pid, p.ticks]));
	const budget = opts.seconds * opts.clkTck * opts.cores;
	const rows: ProcessRow[] = after.map((p) => ({
		pid: p.pid,
		user: opts.users.get(p.uid) ?? String(p.uid),
		name: p.name,
		cmd: p.cmd || `[${p.name}]`,
		cpu: budget > 0 ? (Math.max(0, p.ticks - (prev.get(p.pid) ?? 0)) / budget) * 100 : 0,
		mem: p.rssPages * opts.pageSize
	}));
	const byUser = new Map<string, ProcessList['users'][number]>();
	for (const r of rows) {
		const u = byUser.get(r.user) ?? { user: r.user, cpu: 0, mem: 0, count: 0 };
		u.cpu += r.cpu;
		u.mem += r.mem;
		u.count++;
		byUser.set(r.user, u);
	}
	rows.sort((a, b) => b.cpu - a.cpu || b.mem - a.mem);
	return {
		processes: rows.slice(0, opts.limit),
		users: [...byUser.values()].sort((a, b) => b.cpu - a.cpu || b.mem - a.mem)
	};
}
