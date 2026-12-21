import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { GameError } from './errors';
import type { GameApi, SignUpResult } from './gameApi';
import type { CityState, DistrictId, TickRecord, TickSummary } from './types';

interface PlayerRow {
  id: string;
  display_name: string;
  cash: number;
}

interface PropertyRow {
  id: number;
  name: string;
  district: string;
  base_price: number;
  base_rent: number;
  price: number;
  rent: number;
  owner_id: string | null;
  pending_rent: number;
}

interface WorldRow {
  day: number;
  ticked_at: string | null;
}

interface TickRow {
  day: number;
  ticked_at: string;
  summary: TickSummary | null;
}

const TABLES = ['properties', 'players', 'world', 'ticks'] as const;

/**
 * Live backend. Reads come straight from Postgres (row level security applies).
 * Every write goes through a database function, so the rules cannot be bypassed
 * by editing the client. Realtime pushes any change back to every open screen.
 */
export class SupabaseBackend implements GameApi {
  readonly mode = 'live' as const;

  private readonly sb: SupabaseClient;

  constructor(url: string, anonKey: string) {
    this.sb = createClient(url, anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    });
  }

  private async rpc(fn: string, args: Record<string, unknown> = {}): Promise<unknown> {
    const { data, error } = await this.sb.rpc(fn, args);
    if (error) throw new GameError(error.message || 'unknown', error.message);
    return data;
  }

  async currentPlayerId(): Promise<string | null> {
    const { data, error } = await this.sb.auth.getSession();
    if (error) return null;
    return data.session?.user.id ?? null;
  }

  async signUp(displayName: string, email: string, password: string): Promise<SignUpResult> {
    const { data, error } = await this.sb.auth.signUp({
      email: email.trim(),
      password,
      options: { data: { display_name: displayName.trim().slice(0, 24) } },
    });
    if (error) throw new GameError(error.message, error.message);
    if (data.user && data.user.identities && data.user.identities.length === 0) {
      throw new GameError('already_registered', 'That email already has an account. Sign in instead.');
    }
    return { needsConfirmation: !data.session };
  }

  async signIn(_displayName: string, email: string, password: string): Promise<void> {
    const { error } = await this.sb.auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      const message =
        error.message === 'Invalid login credentials'
          ? 'Wrong email or password.'
          : error.message === 'Email not confirmed'
            ? 'Confirm your email first, or turn off email confirmation in Supabase (see SETUP.md).'
            : error.message;
      throw new GameError('sign_in_failed', message);
    }
  }

  async signOut(): Promise<void> {
    await this.sb.auth.signOut();
  }

  async fetchCity(): Promise<CityState> {
    const [playersRes, propertiesRes, worldRes, ticksRes, userRes] = await Promise.all([
      this.sb.from('players').select('id, display_name, cash').order('created_at'),
      this.sb
        .from('properties')
        .select('id, name, district, base_price, base_rent, price, rent, owner_id, pending_rent')
        .order('id'),
      this.sb.from('world').select('day, ticked_at').eq('id', true).maybeSingle(),
      this.sb.from('ticks').select('day, ticked_at, summary').order('day', { ascending: false }).limit(8),
      this.sb.auth.getUser(),
    ]);

    const failed = playersRes.error ?? propertiesRes.error ?? worldRes.error ?? ticksRes.error;
    if (failed) throw new GameError(failed.message, failed.message);

    const players = (playersRes.data as PlayerRow[]).map((row) => ({
      id: row.id,
      name: row.display_name,
      cash: row.cash,
    }));

    const properties = (propertiesRes.data as PropertyRow[]).map((row) => ({
      id: row.id,
      name: row.name,
      district: row.district as DistrictId,
      basePrice: row.base_price,
      price: row.price,
      baseRent: row.base_rent,
      rent: row.rent,
      ownerId: row.owner_id,
      pendingRent: row.pending_rent,
    }));

    const world = worldRes.data as WorldRow | null;
    const ticks = ((ticksRes.data ?? []) as TickRow[]).map(
      (row): TickRecord => ({
        day: row.day,
        tickedAt: row.ticked_at,
        summary: {
          rentAdded: row.summary?.rentAdded ?? 0,
          propertiesRepriced: row.summary?.propertiesRepriced ?? 0,
        },
      }),
    );

    return {
      day: world?.day ?? 1,
      lastTickAt: world?.ticked_at ?? null,
      meId: userRes.data.user?.id ?? null,
      players,
      properties,
      ticks,
    };
  }

  async buy(propertyId: number): Promise<void> {
    await this.rpc('buy_property', { p_property_id: propertyId });
  }

  async collectRent(propertyId: number): Promise<void> {
    await this.rpc('collect_rent', { p_property_id: propertyId });
  }

  async setRent(propertyId: number, rent: number): Promise<void> {
    await this.rpc('set_rent', { p_property_id: propertyId, p_rent: rent });
  }

  async runTick(): Promise<void> {
    // The live tick needs the service role key, so it only runs on the server.
    throw new GameError('tick_is_server_only', 'The city tick runs once a day on the server.');
  }

  subscribe(onChange: () => void): () => void {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(onChange, 120);
    };

    let channel = this.sb.channel('mango-city-changes');
    for (const table of TABLES) {
      channel = channel.on('postgres_changes', { event: '*', schema: 'public', table }, schedule);
    }
    channel.subscribe();

    return () => {
      if (timer) clearTimeout(timer);
      void this.sb.removeChannel(channel);
    };
  }

  onAuthChange(onChange: () => void): () => void {
    const { data } = this.sb.auth.onAuthStateChange(() => {
      // Let supabase-js finish its own auth bookkeeping before the app reads the session.
      setTimeout(onChange, 0);
    });
    return () => data.subscription.unsubscribe();
  }
}
