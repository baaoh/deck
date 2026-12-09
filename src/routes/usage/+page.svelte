<script lang="ts">
	// The weekly plan limit at a glance: a line of the week's readings against
	// an even pace, where the last day's rate would take it, and which sessions
	// spent it. The data comes from an outside watcher (see api/agent/usage).
	import { onMount } from 'svelte';
	import { api, pollWhileVisible } from '$lib/workflow-view';
	import { estimatedPct, lastHourPoints, paceView, type UsageWeek } from '$lib/usage-core';
	import { CircleCheck, Gauge, OctagonAlert, TriangleAlert } from '@lucide/svelte';

	let week = $state<UsageWeek | null>(null);
	let configured = $state(true);
	let loaded = $state(false);
	let loadError = $state('');
	let showAll = $state(false);
	let scope = $state<'week' | 'hour'>('week');
	let group = $state<'session' | 'project'>('session');
	let now = $state(Date.now() / 1000);

	async function load() {
		try {
			const res = await api<{ configured: boolean; week?: UsageWeek | null }>('/api/agent/usage');
			configured = res.configured;
			week = res.week ?? null;
			now = Date.now() / 1000;
			loadError = '';
		} catch (e) {
			loadError = e instanceof Error ? e.message : String(e);
		} finally {
			loaded = true;
		}
	}
	onMount(() => pollWhileVisible(load, 60_000));

	const view = $derived(week ? paceView(week, now) : null);
	const resetS = $derived(week?.reset ? Date.parse(week.reset) / 1000 : 0);
	const hourPts = $derived(week ? lastHourPoints(week.hist, now) : null);
	// The list shows the week or the last hour; the last hour's % splits the
	// points used in that hour, and is left out until there is a reading that old.
	const allRows = $derived.by(() => {
		if (!week) return [];
		if (group === 'project') return (scope === 'hour' ? week.hourProjects : week.projects) ?? [];
		return scope === 'hour' ? (week.hourSessions ?? []) : week.sessions;
	});
	const totalCost = $derived(allRows.reduce((s, r) => s + r.cost, 0));
	const scopePct = $derived(scope === 'hour' ? hourPts : (week?.pct ?? 0));
	const rows = $derived(showAll ? allRows : allRows.slice(0, 12));
	const topCost = $derived(allRows[0]?.cost ?? 1);

	function when(s: number): string {
		return new Date(s * 1000).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
	}
	function untilText(s: number): string {
		const m = Math.max(0, Math.round((s - now) / 60));
		const d = Math.floor(m / 1440);
		const h = Math.floor((m % 1440) / 60);
		return d ? `${d}d ${h}h` : h ? `${h}h ${m % 60}m` : `${m}m`;
	}
	const money = (n: number) => (n >= 100 ? `$${n.toFixed(0)}` : `$${n.toFixed(2)}`);

	const STATUS = {
		under: { label: 'On pace', icon: CircleCheck },
		ahead: { label: 'Ahead of pace', icon: TriangleAlert },
		over: { label: 'Will hit the limit', icon: OctagonAlert }
	} as const;

	// Chart geometry, in viewBox units.
	const W = 360;
	const H = 210;
	const PAD = { l: 34, r: 12, t: 14, b: 26 };
	const pw = W - PAD.l - PAD.r;
	const ph = H - PAD.t - PAD.b;
	const x = (t: number) => PAD.l + (week?.start != null && resetS > week.start ? ((t - week.start) / (resetS - week.start)) * pw : 0);
	const y = (p: number) => PAD.t + ph - (Math.min(100, Math.max(0, p)) / 100) * ph;

	const linePath = $derived(week ? week.hist.map(([t, p], i) => `${i ? 'L' : 'M'}${x(t).toFixed(1)},${y(p).toFixed(1)}`).join('') : '');
	const last = $derived(week?.hist.at(-1) ?? null);
	// The projection runs from the last reading at the last day's rate, to the
	// limit or the reset, whichever comes first.
	const proj = $derived.by(() => {
		if (!last || !view || view.slope <= 0 || (week?.pct ?? 0) >= 100) return null;
		const end = Math.min(resetS, view.hitAt ?? resetS);
		return { x1: x(last[0]), y1: y(last[1]), x2: x(end), y2: y(last[1] + view.slope * (end - last[0])) };
	});
	const dayTicks = $derived.by(() => {
		if (!week?.start || !resetS) return [];
		const ticks: { x: number; label: string }[] = [];
		const d = new Date(week.start * 1000);
		d.setHours(24, 0, 0, 0);
		for (; d.getTime() / 1000 < resetS; d.setDate(d.getDate() + 1))
			ticks.push({ x: x(d.getTime() / 1000), label: d.toLocaleDateString(undefined, { weekday: 'short' }) });
		return ticks;
	});

	// Hover: the reading nearest the pointer.
	let hover = $state<{ t: number; p: number } | null>(null);
	function onMove(e: PointerEvent) {
		if (!week?.hist.length) return;
		const svg = e.currentTarget as SVGSVGElement;
		const r = svg.getBoundingClientRect();
		const vx = ((e.clientX - r.left) / r.width) * W;
		let best = week.hist[0];
		for (const h of week.hist) if (Math.abs(x(h[0]) - vx) < Math.abs(x(best[0]) - vx)) best = h;
		hover = { t: best[0], p: best[1] };
	}
</script>

<svelte:head><title>Usage · deck</title></svelte:head>

<div class="usage">
	<div class="mb-4 flex items-center gap-2">
		<h1 class="text-lg font-semibold">Usage</h1>
	</div>

	{#if loadError}
		<div class="alert alert-error mb-4 py-2 text-sm">{loadError}</div>
	{/if}

	{#if !loaded}
		<div class="flex justify-center py-12"><span class="loading loading-spinner"></span></div>
	{:else if !configured || !week || !view}
		<div class="flex flex-col items-center gap-2 py-16 text-center opacity-60">
			<Gauge size={28} />
			<p>{configured ? 'No usage readings yet' : 'No usage watcher is set up (DECK_USAGE_FILE)'}</p>
		</div>
	{:else}
		{@const st = STATUS[view.status]}
		<section class="card-surface mb-6 p-4" data-status={view.status}>
			<div class="flex flex-wrap items-end justify-between gap-3">
				<div>
					<div class="hero-num">{week.pct?.toFixed(0)}<span class="hero-unit">%</span></div>
					<div class="text-sm opacity-70">of the weekly limit · resets {when(resetS)} (in {untilText(resetS)})</div>
				</div>
				<div class="status-pill">
					<st.icon size={16} />
					<span>
						{st.label}{#if view.status === 'over' && view.hitAt}{' '}{view.hitAt <= now ? 'now' : when(view.hitAt)}{/if}
					</span>
				</div>
			</div>
			<dl class="stats mt-3">
				<div><dt>Even pace</dt><dd>{view.pace.toFixed(0)}%</dd></div>
				<div><dt>Last 24h rate</dt><dd>{(view.slope * 86400).toFixed(1)}%/day</dd></div>
				<div>
					<dt>Last hour</dt>
					<dd>{hourPts != null ? `+${hourPts.toFixed(1)}% · ` : ''}{money(week.hourCost)}</dd>
				</div>
			</dl>

			<svg
				class="chart mt-3"
				viewBox="0 0 {W} {H}"
				role="img"
				aria-label="Weekly usage {week.pct?.toFixed(0)}% against an even pace of {view.pace.toFixed(0)}%"
				onpointermove={onMove}
				onpointerleave={() => (hover = null)}
			>
				{#each [25, 50, 75] as g (g)}
					<line class="grid" x1={PAD.l} x2={W - PAD.r} y1={y(g)} y2={y(g)} />
				{/each}
				{#each [0, 50, 100] as g (g)}
					<text class="axis" x={PAD.l - 6} y={y(g) + 3} text-anchor="end">{g}%</text>
				{/each}
				{#each dayTicks as d (d.x)}
					<line class="grid" x1={d.x} x2={d.x} y1={y(0)} y2={y(0) + 4} />
					<text class="axis" x={d.x} y={H - 8} text-anchor="middle">{d.label}</text>
				{/each}
				<line class="baseline" x1={PAD.l} x2={W - PAD.r} y1={y(0)} y2={y(0)} />

				<line class="limit" x1={PAD.l} x2={W - PAD.r} y1={y(100)} y2={y(100)} />
				<text class="ref-label" x={PAD.l + 4} y={y(100) - 4}>limit</text>
				<line class="pace" x1={x(week.start ?? 0)} y1={y(0)} x2={x(resetS)} y2={y(100)} />
				<text class="ref-label" x={PAD.l + pw / 2 + 8} y={y(50) + 14}>even pace</text>
				<line class="now" x1={x(now)} x2={x(now)} y1={y(0)} y2={y(100)} />

				{#if proj}
					<line class="proj" x1={proj.x1} y1={proj.y1} x2={proj.x2} y2={proj.y2} />
					{#if view.status === 'over'}<circle class="hit" cx={proj.x2} cy={proj.y2} r="4" />{/if}
				{/if}
				<path class="line" d={linePath} />
				{#if last}<circle class="dot" cx={x(last[0])} cy={y(last[1])} r="4" />{/if}

				{#if hover}
					<line class="cross" x1={x(hover.t)} x2={x(hover.t)} y1={y(0)} y2={y(100)} />
					<circle class="dot" cx={x(hover.t)} cy={y(hover.p)} r="4" />
				{/if}
			</svg>
			<div class="tip text-xs" aria-live="polite">
				{#if hover}{when(hover.t)}: <strong>{hover.p.toFixed(0)}%</strong>{:else}&nbsp;{/if}
			</div>
			<div class="legend text-xs">
				<span><i class="sw sw-line"></i>used</span>
				<span><i class="sw sw-pace"></i>even pace</span>
				{#if proj}<span><i class="sw sw-proj"></i>at the last 24h rate</span>{/if}
				<span class="opacity-60">updated {when(week.updated)}</span>
			</div>
		</section>

		<section class="mb-6">
			<div class="mb-2 flex items-baseline justify-between px-1">
				<h2 class="text-xs font-semibold tracking-wide uppercase opacity-60">{group === 'project' ? 'Projects' : 'Sessions'}</h2>
				<span class="text-xs opacity-60">{money(totalCost)} API-equivalent</span>
			</div>
			<div class="period join mb-2 w-full" role="group" aria-label="Period">
				{#each [['week', 'This week'], ['hour', 'Last hour']] as const as [k, l] (k)}
					<button class="btn join-item btn-sm flex-1" aria-pressed={scope === k} onclick={() => (scope = k)}>{l}</button>
				{/each}
			</div>
			<div class="period join mb-2 w-full" role="group" aria-label="Group by">
				{#each [['session', 'Sessions'], ['project', 'Projects']] as const as [k, l] (k)}
					<button class="btn join-item btn-sm flex-1" aria-pressed={group === k} onclick={() => (group = k)}>{l}</button>
				{/each}
			</div>
			<ul class="card-surface session-rows">
				{#each rows as r (r.uuid ?? r.dir)}
					{@const share = scopePct != null ? estimatedPct(r.cost, totalCost, scopePct) : null}
					<li>
						<svelte:element this={r.deckId ? 'a' : 'div'} href={r.deckId ? `/s/${r.deckId}` : undefined} class="row">
							<div class="min-w-0 flex-1">
								<div class="truncate text-sm font-medium">{r.label}</div>
								<div class="truncate text-xs opacity-60">
									{group === 'project'
										? `${r.sessions} session${r.sessions === 1 ? '' : 's'}`
										: r.sessions > 1 ? `${r.sessions} ended sessions` : r.deckId ? 'open in deck' : 'ended'}
								</div>
								<div class="bar"><i style="width: {Math.max(2, (r.cost / topCost) * 100)}%"></i></div>
							</div>
							<div class="nums">
								{#if share != null}<div class="text-sm font-semibold">{share < 1 ? share.toFixed(1) : share.toFixed(0)}%</div>{/if}
								<div class="text-xs opacity-70">{money(r.cost)}</div>
							</div>
						</svelte:element>
					</li>
				{:else}
					<li class="row text-sm opacity-60">Nothing spent{scope === 'hour' ? ' in the last hour' : ' yet'}</li>
				{/each}
			</ul>
			{#if allRows.length > 12}
				<button class="btn btn-ghost btn-sm mt-2 w-full" onclick={() => (showAll = !showAll)}>
					{showAll ? 'Show fewer' : `Show all ${allRows.length}`}
				</button>
			{/if}
			<p class="mt-2 px-1 text-xs opacity-60">
				% is estimated from each {group === 'project' ? 'project' : 'session'}'s share of the period's cost; the plan reports only the total.
			</p>
		</section>

		<details class="mb-6 px-1 text-sm">
			<summary class="cursor-pointer text-xs opacity-60">Readings table</summary>
			<table class="table-xs table mt-2">
				<thead><tr><th>Time</th><th>Used</th></tr></thead>
				<tbody>
					{#each week.hist.slice().reverse() as [t, p], i (i)}
						<tr><td>{when(t)}</td><td>{p.toFixed(1)}%</td></tr>
					{/each}
				</tbody>
			</table>
		</details>
	{/if}
</div>

<style>
	/* Status colours are fixed (good / warning / critical); the line takes the
	   week's status and always sits beside a labelled icon. Bars are one hue:
	   they show magnitude, not identity. */
	.usage {
		--good: #0aac23;
		--warning: #fbb315;
		--critical: #dc3c3d;
		--bar: #338ced;
		--status: var(--good);
	}
	[data-status='ahead'] {
		--status: var(--warning);
	}
	[data-status='over'] {
		--status: var(--critical);
	}
	.card-surface {
		background: var(--color-base-200);
		border-radius: var(--radius-box, 0.75rem);
	}
	.hero-num {
		font-size: 3rem;
		line-height: 1;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
		letter-spacing: -0.02em;
	}
	.hero-unit {
		font-size: 1.5rem;
		font-weight: 600;
		opacity: 0.7;
		margin-left: 0.1em;
	}
	.status-pill {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		padding: 0.3rem 0.7rem;
		border-radius: 999px;
		font-size: 0.8rem;
		font-weight: 600;
		background: color-mix(in oklab, var(--status) 18%, transparent);
		border: 1px solid color-mix(in oklab, var(--status) 55%, transparent);
	}
	.status-pill :global(svg) {
		color: var(--status);
	}
	.stats {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 0.5rem;
	}
	.stats dt {
		font-size: 0.7rem;
		opacity: 0.6;
	}
	.stats dd {
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}
	.chart {
		width: 100%;
		height: auto;
		display: block;
		touch-action: pan-y;
	}
	.grid {
		stroke: currentColor;
		opacity: 0.08;
	}
	.baseline {
		stroke: currentColor;
		opacity: 0.3;
	}
	.axis {
		font-size: 9px;
		fill: currentColor;
		opacity: 0.55;
		font-variant-numeric: tabular-nums;
	}
	.ref-label {
		font-size: 9px;
		fill: currentColor;
		opacity: 0.65;
	}
	.limit {
		stroke: var(--critical);
		stroke-width: 1.5;
		stroke-dasharray: 5 4;
	}
	.pace {
		stroke: currentColor;
		opacity: 0.4;
		stroke-width: 1.5;
		stroke-dasharray: 4 4;
	}
	.now {
		stroke: currentColor;
		opacity: 0.15;
	}
	.line {
		fill: none;
		stroke: var(--status);
		stroke-width: 2;
		stroke-linejoin: round;
		stroke-linecap: round;
	}
	.proj {
		stroke: var(--status);
		stroke-width: 2;
		stroke-dasharray: 1 4;
		stroke-linecap: round;
	}
	.dot,
	.hit {
		fill: var(--status);
		stroke: var(--color-base-200);
		stroke-width: 2;
	}
	.hit {
		fill: var(--critical);
	}
	.cross {
		stroke: currentColor;
		opacity: 0.35;
	}
	.tip {
		min-height: 1.2em;
		text-align: center;
		font-variant-numeric: tabular-nums;
	}
	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem 1rem;
		margin-top: 0.25rem;
	}
	.sw {
		display: inline-block;
		width: 14px;
		height: 0;
		margin-right: 0.35rem;
		vertical-align: middle;
		border-top: 2px solid var(--status);
	}
	.sw-pace {
		border-top: 2px dashed currentColor;
		opacity: 0.5;
	}
	.sw-proj {
		border-top-style: dotted;
	}
	.row {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.6rem 0.9rem;
	}
	a.row:hover {
		background: color-mix(in oklab, currentColor 5%, transparent);
	}
	.nums {
		text-align: right;
		font-variant-numeric: tabular-nums;
		min-width: 4rem;
	}
	.bar {
		margin-top: 0.35rem;
		height: 6px;
		border-radius: 3px;
		background: color-mix(in oklab, currentColor 8%, transparent);
		overflow: hidden;
	}
	.bar i {
		display: block;
		height: 100%;
		border-radius: 3px;
		background: var(--bar);
	}
	.period .btn[aria-pressed='true'] {
		background: var(--color-base-content);
		border-color: var(--color-base-content);
		color: var(--color-base-100);
	}
	.session-rows > li + li {
		border-top: 1px solid color-mix(in oklab, currentColor 8%, transparent);
	}
</style>
