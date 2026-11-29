<script lang="ts">
	import { Cpu } from '@lucide/svelte';
	import Modal from './Modal.svelte';
	import { agentGet, agentPath } from '$lib/agent-api';
	import { formatBytesShort } from '$lib/system-stats-core';
	import type { ProcessList } from '$lib/processes-core';

	// What is using the machine: the load per user, then the busiest processes,
	// refreshed every 3 s while open. Read-only on purpose.
	let { open, onclose }: { open: boolean; onclose: () => void } = $props();

	let list = $state<ProcessList | null>(null);
	let failed = $state(false);
	let expanded = $state<number | null>(null);

	$effect(() => {
		if (!open) return;
		let stopped = false;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const poll = async () => {
			try {
				const next = await agentGet<ProcessList>(agentPath('system/processes'));
				if (stopped) return;
				list = next;
				failed = false;
			} catch {
				if (!stopped) failed = true;
			}
			if (!stopped) timer = setTimeout(poll, 3000);
		};
		void poll();
		return () => {
			stopped = true;
			clearTimeout(timer);
		};
	});

	const pct = (n: number) => (n >= 10 ? Math.round(n) : n.toFixed(1)) + '%';
	const busyUsers = $derived(list?.users.filter((u) => u.cpu >= 0.5 || u.mem >= 1e9) ?? []);
</script>

<Modal {open} {onclose} title="Processes" icon={Cpu} class="max-w-2xl">
	{#if !list}
		<p class="text-sm opacity-60">{failed ? 'Could not read the process list.' : 'Measuring...'}</p>
	{:else}
		<div class="mb-3 flex flex-wrap gap-1.5 text-xs" aria-label="Load per user">
			{#each busyUsers as u (u.user)}
				<span class="badge badge-ghost gap-1 tabular-nums" title="{u.count} processes">
					<span class="font-semibold">{u.user}</span>
					{pct(u.cpu)} CPU, {formatBytesShort(u.mem)}
				</span>
			{/each}
		</div>
		<div class="max-h-[60vh] overflow-auto">
			<table class="table table-xs">
				<thead class="sticky top-0 bg-base-100">
					<tr><th class="text-right">CPU</th><th class="text-right">RAM</th><th>User</th><th>Process</th></tr>
				</thead>
				<tbody class="tabular-nums">
					{#each list.processes as p (p.pid)}
						<tr class="cursor-pointer hover:bg-base-200" onclick={() => (expanded = expanded === p.pid ? null : p.pid)}>
							<td class="text-right font-semibold">{pct(p.cpu)}</td>
							<td class="whitespace-nowrap text-right">{formatBytesShort(p.mem)}</td>
							<td class="max-w-20 truncate">{p.user}</td>
							<td class="max-w-0 w-full">
								<div class={expanded === p.pid ? 'break-all' : 'truncate'} title={p.cmd}><span class="font-semibold">{p.name}</span> <span class="opacity-60">{p.cmd}</span></div>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		<p class="mt-2 text-xs opacity-60">CPU is a share of the whole machine over the last half second. Tap a row for its full command.</p>
	{/if}
</Modal>
