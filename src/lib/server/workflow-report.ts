// Tells the session that started a run when the run ends (issue #413), in one
// message. A busy session is told when its turn finishes, so the message never
// interrupts it; an idle one is woken.
import { agentFeed, type AgentFeedEvent } from './agent-feed';
import { agentTurnRunning } from './agents/dispatch';
import { sendAgentMessage } from './send-agent-message';
import { baseUrl } from './config';
import { getStoredSession } from './store';
import { isFinished, lastVisit, runReport, slowPhases } from './workflow-core';
import { listRuns, overseerId, saveRun } from './workflow-store';
import { starterSession } from '$lib/workflow-view';
import type { WorkflowRun } from '$lib/workflows';

const starter = (run: WorkflowRun) => starterSession(run)?.sessionId;

// A phase running longer than this also tells the starting session, again every
// PATIENCE_MS while it stays there, so a session driving a queue of runs never
// sleeps through a stuck one.
const PATIENCE_MS = Number(process.env.DECK_RUN_PATIENCE_MS) || 20 * 60_000;
const QUIET_MAX = 30;

const g = globalThis as {
	__deckReportsWired?: boolean;
	__deckSlowNotes?: Map<string, string[]>;
	__deckQuietDone?: Map<string, string[]>;
	__deckSlowNudged?: Map<string, number>;
};
// Per session: slow-phase notes, and one line per quiet finish, both sent with
// its next message. In memory: a restart drops them, and the next poll notices
// a still-slow phase again.
const slowNotes = (g.__deckSlowNotes ??= new Map());
const quietDone = (g.__deckQuietDone ??= new Map());
// When each slow phase visit was last mentioned, by run and visit start.
const nudged = (g.__deckSlowNudged ??= new Map());

// The runs a session started.
export function runsStartedBy(sessionId: string): WorkflowRun[] {
	return listRuns().filter((r) => starter(r) === sessionId);
}

// The run just blocked or finished: owe its starting session a message. The
// overseer already gets its own note.
export function reportRun(run: WorkflowRun): void {
	const id = starter(run);
	if (!id || id === overseerId()) return;
	if (run.status === 'done' && run.quietDone) {
		quietDone.set(id, [...(quietDone.get(id) ?? []), `- ${run.id} (${run.title})`].slice(-QUIET_MAX));
		return;
	}
	run.reportDue = true;
	saveRun(run);
	flushReports();
}

function settled(run: WorkflowRun): void {
	run.reportDue = undefined;
	saveRun(run);
}

async function deliver(sessionId: string, runs: WorkflowRun[]): Promise<void> {
	const session = getStoredSession(sessionId);
	const finished = quietDone.get(sessionId);
	const parts = [
		finished && `Runs you started that finished since deck last reported (no action needed):\n${finished.join('\n')}`,
		...runs.map((r) => runReport(r, baseUrl)),
		...(slowNotes.get(sessionId) ?? [])
	].filter(Boolean);
	quietDone.delete(sessionId);
	slowNotes.delete(sessionId);
	const sent = session && sendAgentMessage(session, { text: parts.join('\n\n') });
	// After the send starts, so a crash before it can't lose the report; in the
	// same tick, so a flush landing meanwhile can't send it twice.
	runs.forEach(settled);
	await sent;
}

// Mid-turn, or a phase session of a live run: a message there would start a turn
// in a worktree the run is still working in, and reviewers are never messaged.
function held(sessionId: string): boolean {
	return agentTurnRunning(sessionId) || listRuns().some((r) => !isFinished(r) && r.visits.some((v) => v.sessionId === sessionId));
}

// Send every report whose session is free, one message per session.
export function flushReports(): void {
	const due = new Map<string, WorkflowRun[]>();
	for (const run of listRuns()) {
		if (!run.reportDue) continue;
		const id = starter(run);
		// Resumed or taken over before anyone could be told: no longer an end.
		if (!id || (run.status !== 'blocked' && run.status !== 'done')) settled(run);
		else if (!held(id)) due.set(id, [...(due.get(id) ?? []), run]);
	}
	for (const id of slowNotes.keys()) if (!due.has(id) && !held(id)) due.set(id, []);
	for (const [id, runs] of due) {
		void deliver(id, runs).catch((e) => console.error(`[deck] run report to ${id} failed:`, e));
	}
}

// Queue a note for each started run whose phase has run past the patience.
export function noteSlowPhases(runs: WorkflowRun[], now: number): void {
	const watched = runs.filter((r) => starter(r) && starter(r) !== overseerId());
	for (const { run, key, minutes } of slowPhases(watched, now, nudged, PATIENCE_MS)) {
		nudged.set(key, now);
		const id = starter(run)!;
		const phase = lastVisit(run)?.sessionId;
		const check = phase ? `Check the phase session (GET /api/agent/sessions/${phase})` : 'Check the run';
		const note = `${runReport(run, baseUrl)}\nIts ${run.phase} phase has been running for ${minutes} min. ${check}: if it is stuck or looping, retry the run or block it with a question; if it is just working, end your turn and deck tells you again in ${Math.round(PATIENCE_MS / 60_000)} min.`;
		slowNotes.set(id, [...(slowNotes.get(id) ?? []), note]);
	}
	// Forget visits that ended.
	const live = new Set(runs.map((r) => `${r.id}:${lastVisit(r)?.startedAt}`));
	for (const key of nudged.keys()) if (!live.has(key)) nudged.delete(key);
}

if (!g.__deckReportsWired) {
	g.__deckReportsWired = true;
	agentFeed.on('event', (event: AgentFeedEvent) => {
		// Also on status: a non-claude turn can still count as running when its
		// turn-finished lands. And a run ending frees its phase sessions.
		if (event.type === 'turn-finished' || event.type === 'status' || event.type === 'run-updated') flushReports();
	});
}
