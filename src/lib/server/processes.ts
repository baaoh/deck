import fs from 'node:fs';
import os from 'node:os';
import { parsePasswd, parseStat, processList, uidFromStatus, type ProcSample, type ProcessList } from '$lib/processes-core';

// Linux exposes CPU time in USER_HZ ticks, 100 on every mainstream build, and
// x86_64 and arm64 use 4 KiB pages; neither is readable from Node without a
// native call.
const CLK_TCK = 100;
const PAGE_SIZE = 4096;
const GAP_MS = 500;
const LIMIT = 40;
const CMD_MAX = 300;

function read(file: string): string | null {
	try {
		return fs.readFileSync(file, 'utf8');
	} catch {
		return null; // the process exited between listing and reading
	}
}

function readProcess(pid: string): ProcSample | null {
	const parsed = parseStat(read(`/proc/${pid}/stat`) ?? '');
	const uid = uidFromStatus(read(`/proc/${pid}/status`) ?? '');
	if (!parsed || uid === null) return null;
	const cmd = (read(`/proc/${pid}/cmdline`) ?? '').replaceAll('\0', ' ').trim().slice(0, CMD_MAX);
	return { ...parsed, uid, cmd };
}

function sample(): ProcSample[] {
	return fs
		.readdirSync('/proc')
		.filter((entry) => /^\d+$/.test(entry))
		.map(readProcess)
		.filter((p) => p !== null);
}

// The busiest processes over a short gap, and the totals per user. Empty
// where /proc is missing (not Linux).
export async function processes(): Promise<ProcessList> {
	if (!fs.existsSync('/proc/self/stat')) return { processes: [], users: [] };
	const before = sample();
	const start = performance.now();
	await new Promise((r) => setTimeout(r, GAP_MS));
	const after = sample();
	return processList(before, after, {
		seconds: (performance.now() - start) / 1000,
		cores: os.cpus().length,
		clkTck: CLK_TCK,
		pageSize: PAGE_SIZE,
		users: parsePasswd(read('/etc/passwd') ?? ''),
		limit: LIMIT
	});
}
