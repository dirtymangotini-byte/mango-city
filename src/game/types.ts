export type Category = 'cafe' | 'shop' | 'office' | 'landmark' | 'station';

export interface Area {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

/** A real place from OpenStreetMap plus the numbers that drive the game. */
export interface VenueSeed {
  id: string;
  name: string;
  category: Category;
  area: string;
  lat: number;
  lon: number;
  baseVisitors: number;
  /** Pence earned per visitor per day. */
  baseRentPerVisitor: number;
  /** Price for 100% of the venue on day 1, in whole pounds. */
  basePrice: number;
  /** Running cost per day for 100% ownership, in whole pounds. */
  dailyCost: number;
}

export interface Venue extends VenueSeed {
  /** Current price for 100% of the venue, in whole pounds. */
  price: number;
  visitors: number;
  rentPerVisitor: number;
}

export interface Player {
  id: string;
  name: string;
  city: string;
  cash: number;
  level: number;
  createdAt: string;
}

/** A stake in a venue. `tenths` is in tenths of a percent: 1000 = 100%, 1 = 0.1%. */
export interface Holding {
  venueId: string;
  playerId: string;
  tenths: number;
}

export interface UpgradeDef {
  category: Category;
  id: string;
  name: string;
  blurb: string;
  /** Cost as a share of the venue's base price, in percent. */
  costPct: number;
  visitorsPct: number;
  rentPct: number;
  order: number;
}

export interface VenueUpgrade {
  venueId: string;
  upgradeId: string;
  boughtBy: string | null;
  boughtAt: string;
}

export type ListingStatus = 'open' | 'sold' | 'cancelled';

export interface Listing {
  id: number;
  venueId: string;
  sellerId: string;
  tenths: number;
  askPrice: number;
  status: ListingStatus;
  buyerId: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export type OfferStatus = 'pending' | 'accepted' | 'refused' | 'withdrawn';

export interface Offer {
  id: number;
  venueId: string;
  buyerId: string;
  sellerId: string;
  tenths: number;
  price: number;
  status: OfferStatus;
  createdAt: string;
  resolvedAt: string | null;
}

export type SaleKind = 'bank_buy' | 'bank_sell' | 'listing' | 'offer' | 'bankruptcy';

export interface Sale {
  id: number;
  venueId: string;
  sellerId: string | null;
  buyerId: string | null;
  tenths: number;
  /** What the seller received (or the buyer paid to the bank for `bank_buy`). */
  price: number;
  tax: number;
  kind: SaleKind;
  createdAt: string;
}

export interface TickSummary {
  rentPaid: number;
  costsPaid: number;
  propertiesRepriced: number;
  bankruptcies: number;
}

export interface TickRecord {
  day: number;
  tickedAt: string;
  summary: TickSummary;
}

/** One snapshot of the whole shared game. */
export interface CityState {
  day: number;
  lastTickAt: string | null;
  meId: string | null;
  players: Player[];
  venues: Venue[];
  holdings: Holding[];
  upgrades: VenueUpgrade[];
  listings: Listing[];
  offers: Offer[];
  sales: Sale[];
  ticks: TickRecord[];
}

export type LeaderScope = 'area' | 'city' | 'world';

export interface LeaderRow {
  player: Player;
  value: number;
  netWorth: number;
  venues: number;
}
