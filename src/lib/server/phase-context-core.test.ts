import { describe, expect, it } from 'vitest';
import { keptSkills, leanSettings } from './phase-context-core';

const skills = new Map([
	['run-review', 'Run the `dev-review` skill with the arguments you were given.'],
	['dev-review', 'Review the branch. Then run /tidy now.'],
	['tidy', 'Clean up.'],
	['marketing', 'Write copy.'],
	['other', 'Unrelated.']
]);

describe('keptSkills', () => {
	it('keeps step skills and the skills they reference, transitively', () => {
		expect([...keptSkills(skills, ['run-review'])].sort()).toEqual(['dev-review', 'run-review', 'tidy']);
	});

	it('keeps a step skill that is not a user skill (a project or built-in one)', () => {
		expect([...keptSkills(skills, ['address-feedback'])]).toEqual(['address-feedback']);
	});
});

describe('leanSettings', () => {
	it('turns off every plugin, the global CLAUDE.md and the unused user skills', () => {
		expect(
			leanSettings({ plugins: ['a@x', 'b@y'], skills, stepSkills: ['run-review'], claudeMd: '/home/me/.claude/CLAUDE.md' })
		).toEqual({
			enabledPlugins: { 'a@x': false, 'b@y': false },
			claudeMdExcludes: ['/home/me/.claude/CLAUDE.md'],
			skillOverrides: { marketing: 'off', other: 'off' }
		});
	});
});
