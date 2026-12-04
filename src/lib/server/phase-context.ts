import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dataDir } from './config';
import { loadWorkflows } from './workflow-store';
import { leanSettings } from './phase-context-core';

// The --settings layer and the brief for a lean (workflow phase) session; see
// phase-context-core.ts. Read at each spawn, so an installed plugin or an edited
// workflow applies to the next phase without a restart.

function readText(file: string): string {
	try {
		return fs.readFileSync(file, 'utf8');
	} catch {
		return '';
	}
}

function userSkills(dir: string): Map<string, string> {
	const skills = new Map<string, string>();
	let names: string[] = [];
	try {
		names = fs.readdirSync(dir);
	} catch {
		return skills;
	}
	for (const name of names) {
		const file = path.join(dir, name, 'SKILL.md');
		if (fs.existsSync(file)) skills.set(name, readText(file));
	}
	return skills;
}

// `configDir`: the session account's CLAUDE_CONFIG_DIR, when it has one.
export function leanSettingsJson(configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')): string {
	let plugins: string[] = [];
	try {
		const user = JSON.parse(readText(path.join(configDir, 'settings.json')) || '{}');
		plugins = Object.keys(user.enabledPlugins ?? {});
	} catch {
		// unreadable settings: nothing to turn off
	}
	const stepSkills = loadWorkflows().workflows.flatMap((w) => (w.steps ?? []).flatMap((s) => (s.skill ? [s.skill] : [])));
	return JSON.stringify(
		leanSettings({
			plugins,
			skills: userSkills(path.join(configDir, 'skills')),
			stepSkills,
			claudeMd: path.join(configDir, 'CLAUDE.md')
		})
	);
}

// The user's short brief for phase sessions, in place of their global CLAUDE.md.
export function phaseBrief(): string {
	return readText(path.join(dataDir, 'phase-instructions.md')).trim();
}
