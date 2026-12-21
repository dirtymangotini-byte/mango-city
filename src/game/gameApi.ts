import type { CityState } from './types';

export interface SignUpResult {
  /** True when Supabase asks the player to confirm their email before signing in. */
  needsConfirmation: boolean;
}

/**
 * Everything the UI needs from a game backend.
 * `SupabaseBackend` is the real shared city: reads come from Postgres and every
 * action is a database function. `DemoBackend` runs the same rules in the
 * browser so the static site works without Supabase keys.
 */
export interface GameApi {
  mode: 'demo' | 'live';
  currentPlayerId(): Promise<string | null>;
  /** Demo mode uses only the display name; live mode uses email and password. */
  signUp(displayName: string, email: string, password: string): Promise<SignUpResult>;
  signIn(displayName: string, email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  fetchCity(): Promise<CityState>;
  /** Buy `tenths` (0.1% lots) of a venue from the bank at the current price. */
  buyShares(venueId: string, tenths: number): Promise<void>;
  /** Sell `tenths` back to the bank. The bank keeps 20% tax. */
  sellShares(venueId: string, tenths: number): Promise<void>;
  /** Buy an upgrade for a venue you own at least 25% of. */
  buyUpgrade(venueId: string, upgradeId: string): Promise<void>;
  /** Cash offer to one owner for some of their shares. The owner accepts or refuses. */
  makeOffer(venueId: string, sellerId: string, tenths: number, price: number): Promise<void>;
  respondOffer(offerId: number, accept: boolean): Promise<void>;
  cancelOffer(offerId: number): Promise<void>;
  /** List shares for sale on the marketplace at your ask price. */
  createListing(venueId: string, tenths: number, askPrice: number): Promise<void>;
  cancelListing(listingId: number): Promise<void>;
  buyListing(listingId: number): Promise<void>;
  /** Demo mode ticks the city locally. In live mode the tick runs on the server. */
  runTick(): Promise<void>;
  /** Calls `onChange` when shared state changes (Realtime in live mode, storage events in demo). */
  subscribe(onChange: () => void): () => void;
  onAuthChange(onChange: () => void): () => void;
}
