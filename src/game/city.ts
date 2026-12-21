import { AREAS } from './seedVenues';
import type { Area, Category, Venue } from './types';

export { AREAS };

export const CITY_ID = 'london';
export const CITY_NAME = 'London';

export interface CategoryInfo {
  id: Category;
  name: string;
  plural: string;
  color: string;
  blurb: string;
}

export const CATEGORIES: CategoryInfo[] = [
  { id: 'cafe', name: 'Cafe', plural: 'Cafes', color: '#ffa23a', blurb: 'Small footfall, steady rent.' },
  { id: 'shop', name: 'Shop', plural: 'Shops', color: '#3fc4a3', blurb: 'Busy streets, good margins.' },
  { id: 'office', name: 'Office', plural: 'Offices', color: '#74a9ff', blurb: 'Few visitors, big rent per visitor.' },
  { id: 'landmark', name: 'Landmark', plural: 'Landmarks', color: '#f2c14e', blurb: 'Visitors all day long.' },
  { id: 'station', name: 'Station', plural: 'Stations', color: '#c79cff', blurb: 'Huge footfall, expensive to buy.' },
];

const CATEGORY_BY_ID = new Map(CATEGORIES.map((c) => [c.id, c]));
const AREA_BY_ID = new Map(AREAS.map((a) => [a.id, a]));

export function categoryOf(id: Category): CategoryInfo {
  const found = CATEGORY_BY_ID.get(id);
  if (!found) throw new Error(`Unknown category: ${id}`);
  return found;
}

export function areaOf(id: string): Area {
  const found = AREA_BY_ID.get(id);
  if (!found) throw new Error(`Unknown area: ${id}`);
  return found;
}

/** Bounding box that holds every seed venue, used to draw the schematic map. */
export const LONDON_BOUNDS = { minLat: 51.482, maxLat: 51.548, minLon: -0.205, maxLon: -0.005 };
export const MAP_WIDTH = 1000;
export const MAP_HEIGHT = 530;

/** A rough line for the Thames inside the map bounds (lon, lat pairs). */
export const THAMES_PATH: [number, number][] = [
  [-0.205, 51.4895],
  [-0.185, 51.4865],
  [-0.165, 51.484],
  [-0.148, 51.4845],
  [-0.133, 51.489],
  [-0.124, 51.494],
  [-0.118, 51.4985],
  [-0.113, 51.5025],
  [-0.104, 51.5055],
  [-0.095, 51.5075],
  [-0.086, 51.5085],
  [-0.077, 51.5065],
  [-0.068, 51.5045],
  [-0.058, 51.5035],
  [-0.048, 51.5015],
  [-0.036, 51.4985],
  [-0.024, 51.4975],
  [-0.012, 51.4995],
  [-0.005, 51.5005],
];

export { VENUE_SEED } from './seedVenues';

export { formatMoney, formatPct } from './rules';

export function venueCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'venue' : 'venues'}`;
}

export type { Venue };
