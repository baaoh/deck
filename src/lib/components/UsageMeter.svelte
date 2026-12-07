<script lang="ts">
	import { onMount } from 'svelte';
	import { api, pollWhileVisible } from '$lib/workflow-view';
	import { paceView, type UsageWeek } from '$lib/usage-core';

	// The weekly plan limit beside the server meters: the percent and the week's
	// line so far, coloured by pace like the Usage page it opens. Hidden when no
	// usage watcher is set up.
	let week = $state<UsageWeek | null>(null);
	onMount(() =>
		pollWhileVisible(async () => {
			try {
				week = (await api<{ week?: UsageWeek | null }>('/api/agent/usage')).week ?? null;
			} catch {
				week = null;
			}
		}, 300_000)
	);

	const W = 36;
	const H = 12;
	const CLASS = { under: '', ahead: 'text-warning', over: 'text-error' };
	const view = $derived(week ? paceView(week, Date.now() / 1000) : null);
	const line = $derived.by(() => {
		if (!week?.start || !week.reset) return '';
		const start = week.start;
		const span = Date.parse(week.reset) / 1000 - start;
		return week.hist
			.map(([t, p]) => `${(((t - start) / span) * W).toFixed(1)},${(H - (Math.min(100, Math.max(0, p)) / 100) * H).toFixed(1)}`)
			.join(' ');
	});
</script>

{#if week?.pct != null && view}
	{@const title = `Weekly plan limit ${Math.round(week.pct)}%, even pace ${Math.round(view.pace)}%`}
	<a href="/usage" class="flex shrink-0 snap-start flex-col gap-0.5 text-[0.625rem] leading-none hover:opacity-80 {CLASS[view.status]}" {title} aria-label={title}>
		<span class="flex justify-between gap-1 tabular-nums">
			<span class="opacity-60"><span class="compact:hidden">WEEK</span><span class="roomy:hidden">W</span></span>
			<span class="font-semibold">{Math.round(week.pct)}%</span>
		</span>
		<svg viewBox="0 0 {W} {H}" preserveAspectRatio="none" class="h-3 w-9 overflow-visible compact:w-6" aria-hidden="true">
			<line x1="0" y1={H} x2={W} y2={H} stroke="currentColor" stroke-opacity="0.15" vector-effect="non-scaling-stroke" />
			<line x1="0" y1={H} x2={W} y2="0" stroke="currentColor" stroke-opacity="0.3" stroke-dasharray="2 2" vector-effect="non-scaling-stroke" />
			<polyline
				points={line}
				fill="none"
				stroke="currentColor"
				stroke-width="1.25"
				vector-effect="non-scaling-stroke"
				stroke-linejoin="round"
				stroke-linecap="round"
				opacity="0.85"
			/>
		</svg>
	</a>
{/if}
