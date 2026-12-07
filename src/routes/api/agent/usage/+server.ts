import fs from 'node:fs';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { objectBody } from '$lib/server/http';
import { listStoredSessions } from '$lib/server/store';
import { notify } from '$lib/server/push';
import type { UsageWeek } from '$lib/usage-core';

// The Usage page's data. An outside usage watcher writes the week's readings to
// the JSON file named by DECK_USAGE_FILE (it is the only thing that can ask the
// plan API); deck adds which deck session each row belongs to. Unset, there is
// no data and the page says so.
export const GET: RequestHandler = async () => {
	const file = process.env.DECK_USAGE_FILE;
	if (!file) return json({ configured: false });
	let week: UsageWeek;
	try {
		week = JSON.parse(fs.readFileSync(file, 'utf8'));
	} catch {
		return json({ configured: true, week: null });
	}
	const byClaude = new Map(listStoredSessions().flatMap((s) => (s.claudeSessionId ? [[s.claudeSessionId, s.id]] : [])));
	week.sessions = week.sessions.map((r) => {
		const deckId = r.uuid ? byClaude.get(r.uuid) : undefined;
		return deckId ? { ...r, deckId } : r;
	});
	return json({ configured: true, week });
};

// The watcher's alerts, sent to the phone as a push that opens the Usage page.
export const POST: RequestHandler = async ({ request }) => {
	const body = await objectBody(request);
	if (typeof body.title !== 'string' || !body.title.trim()) error(400, 'title is required');
	notify({
		reason: 'needs-you',
		title: body.title.slice(0, 120),
		body: typeof body.body === 'string' ? body.body.slice(0, 1000) : undefined,
		url: '/usage',
		tag: 'usage'
	});
	return json({ ok: true });
};
