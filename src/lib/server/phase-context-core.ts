// What a workflow phase session loads beyond deck's own prompt. A phase runs one
// skill on one issue, so the user's plugins (their skills, agents and
// SessionStart hooks), the rest of their skill listing and their global
// CLAUDE.md are tens of thousands of tokens it never uses. The user's settings
// source stays on, so their hooks, env and permissions still apply; a --settings
// layer on top turns the rest off.

export interface LeanInput {
	// Plugin ids from the user's enabledPlugins.
	plugins: string[];
	// The user's skills, by directory name, with their SKILL.md text.
	skills: Map<string, string>;
	// Skills the workflows name on their steps.
	stepSkills: string[];
	// The global CLAUDE.md, replaced by the phase brief.
	claudeMd: string;
}

// The step skills plus every user skill they reference, transitively: a
// `name` in backticks or a /name command in a kept skill's text.
export function keptSkills(skills: Map<string, string>, stepSkills: string[]): Set<string> {
	const kept = new Set<string>();
	const queue = [...stepSkills];
	while (queue.length) {
		const name = queue.pop()!;
		if (kept.has(name)) continue;
		kept.add(name);
		const text = skills.get(name) ?? '';
		for (const other of skills.keys()) {
			if (!kept.has(other) && (text.includes(`\`${other}\``) || text.includes(`/${other} `))) queue.push(other);
		}
	}
	return kept;
}

export function leanSettings(input: LeanInput): Record<string, unknown> {
	const kept = keptSkills(input.skills, input.stepSkills);
	return {
		enabledPlugins: Object.fromEntries(input.plugins.map((p) => [p, false])),
		claudeMdExcludes: [input.claudeMd],
		skillOverrides: Object.fromEntries([...input.skills.keys()].filter((s) => !kept.has(s)).map((s) => [s, 'off']))
	};
}
