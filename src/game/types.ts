export type DistrictId = 'mango' | 'palm' | 'oldtown' | 'harbour' | 'garden';

export interface District {
  id: DistrictId;
  name: string;
  color: string;
}

/** Fixed facts about a property. Shared by the demo seed and the SQL seed. */
export interface PropertyDef {
  id: number;
  name: string;
  district: DistrictId;
  basePrice: number;
  baseRent: number;
}

/** A landlord in the city. `id` is a Supabase auth user id in live mode. */
export interface Player {
  id: string;
  name: string;
  cash: number;
}

/** A property as it stands right now. The daily tick moves price, rent and pending rent. */
export interface Property {
  id: number;
  name: string;
  district: DistrictId;
  basePrice: number;
  price: number;
  baseRent: number;
  rent: number;
  ownerId: string | null;
  pendingRent: number;
}

export interface TickSummary {
  rentAdded: number;
  propertiesRepriced: number;
}

export interface TickRecord {
  day: number;
  tickedAt: string;
  summary: TickSummary;
}

/** Everything the screen needs. One snapshot of the shared city. */
export interface CityState {
  day: number;
  lastTickAt: string | null;
  meId: string | null;
  players: Player[];
  properties: Property[];
  ticks: TickRecord[];
}

export interface LeaderRow {
  player: Player;
  netWorth: number;
  owned: number;
  pendingRent: number;
}
