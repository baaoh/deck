import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { processes } from '$lib/server/processes';

// The busiest processes and the load per user, for the meter's process list.
export const GET: RequestHandler = async () => json(await processes());
