import { DemoBackend } from './demoBackend';
import type { GameApi } from './gameApi';
import { SupabaseBackend } from './supabaseBackend';

let cached: GameApi | null = null;

/** Live mode needs both values; without them the page runs as a local demo. */
export function getApi(): GameApi {
  if (cached) return cached;
  const url = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
  const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();
  cached = url && anonKey ? new SupabaseBackend(url, anonKey) : new DemoBackend();
  return cached;
}
