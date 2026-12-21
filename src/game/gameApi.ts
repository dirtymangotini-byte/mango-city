import type { CityState } from './types';

export interface SignUpResult {
  /** True when Supabase asks the player to confirm their email before signing in. */
  needsConfirmation: boolean;
}

/**
 * Everything the UI needs from a game backend.
 * `SupabaseBackend` is the real shared city. `DemoBackend` runs the same rules
 * in the browser so the static site works without any keys.
 */
export interface GameApi {
  mode: 'demo' | 'live';
  currentPlayerId(): Promise<string | null>;
  /** Demo mode uses only the display name; live mode uses email and password. */
  signUp(displayName: string, email: string, password: string): Promise<SignUpResult>;
  signIn(displayName: string, email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  fetchCity(): Promise<CityState>;
  buy(propertyId: number): Promise<void>;
  collectRent(propertyId: number): Promise<void>;
  setRent(propertyId: number, rent: number): Promise<void>;
  /** Only demo mode can tick the city. The live tick runs from the server. */
  runTick(): Promise<void>;
  /** Calls `onChange` when shared state changes (Realtime in live mode, storage events in demo). */
  subscribe(onChange: () => void): () => void;
  onAuthChange(onChange: () => void): () => void;
}
