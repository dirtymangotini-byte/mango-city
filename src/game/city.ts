import type { District, DistrictId, PropertyDef } from './types';

export const DISTRICTS: District[] = [
  { id: 'mango', name: 'Mango Heights', color: '#ffa23a' },
  { id: 'palm', name: 'Palm Row', color: '#3fc4a3' },
  { id: 'oldtown', name: 'Old Town', color: '#f2c14e' },
  { id: 'harbour', name: 'Harbour', color: '#74a9ff' },
  { id: 'garden', name: 'Garden Hills', color: '#a3cf5f' },
];

export function districtOf(id: DistrictId): District {
  const found = DISTRICTS.find((d) => d.id === id);
  if (!found) throw new Error(`Unknown district: ${id}`);
  return found;
}

/**
 * The 30 properties of Mango City, in board order (6 columns on desktop).
 * Keep this list in sync with supabase/migrations/20261221000001_init.sql.
 */
export const PROPERTY_DEFS: PropertyDef[] = [
  { id: 1, name: 'Sunrise Flats', district: 'mango', basePrice: 2600, baseRent: 190 },
  { id: 2, name: 'Palm Court', district: 'palm', basePrice: 2200, baseRent: 160 },
  { id: 3, name: 'Brick & Bell', district: 'oldtown', basePrice: 1900, baseRent: 140 },
  { id: 4, name: 'Dockyard Duplex', district: 'harbour', basePrice: 2400, baseRent: 175 },
  { id: 5, name: 'Fernhill Cottage', district: 'garden', basePrice: 1800, baseRent: 135 },
  { id: 6, name: 'Mango Lofts', district: 'mango', basePrice: 3200, baseRent: 235 },

  { id: 7, name: 'Pier 9 Lofts', district: 'harbour', basePrice: 3000, baseRent: 220 },
  { id: 8, name: 'Orchard Steps', district: 'garden', basePrice: 2300, baseRent: 165 },
  { id: 9, name: 'Coconut Corner', district: 'palm', basePrice: 2000, baseRent: 150 },
  { id: 10, name: 'Clocktower Mews', district: 'oldtown', basePrice: 2800, baseRent: 205 },
  { id: 11, name: 'Rooftop Row', district: 'mango', basePrice: 3800, baseRent: 280 },
  { id: 12, name: 'Breezy Bungalows', district: 'palm', basePrice: 2500, baseRent: 185 },

  { id: 13, name: 'Cobble Cottages', district: 'oldtown', basePrice: 2100, baseRent: 155 },
  { id: 14, name: 'Saltwind Storage', district: 'harbour', basePrice: 1700, baseRent: 130 },
  { id: 15, name: 'Amber Court', district: 'mango', basePrice: 3400, baseRent: 250 },
  { id: 16, name: 'Greenhouse Row', district: 'garden', basePrice: 2900, baseRent: 210 },
  { id: 17, name: 'Frond Street 12', district: 'palm', basePrice: 2700, baseRent: 195 },
  { id: 18, name: 'Lantern Lane', district: 'oldtown', basePrice: 2200, baseRent: 160 },

  { id: 19, name: 'Mossy Bank', district: 'garden', basePrice: 3300, baseRent: 240 },
  { id: 20, name: 'Peachy Place', district: 'mango', basePrice: 2900, baseRent: 210 },
  { id: 21, name: 'Harbour Master', district: 'harbour', basePrice: 3900, baseRent: 285 },
  { id: 22, name: 'Old Mill House', district: 'oldtown', basePrice: 3100, baseRent: 225 },
  { id: 23, name: 'Shade House', district: 'palm', basePrice: 3600, baseRent: 265 },
  { id: 24, name: 'Crane Wharf', district: 'harbour', basePrice: 4200, baseRent: 305 },

  { id: 25, name: 'Lagoon Villas', district: 'palm', basePrice: 4400, baseRent: 320 },
  { id: 26, name: 'Ivy Arcade', district: 'oldtown', basePrice: 3700, baseRent: 270 },
  { id: 27, name: 'Trellis Townhouse', district: 'garden', basePrice: 4000, baseRent: 290 },
  { id: 28, name: 'Golden Terrace', district: 'mango', basePrice: 4800, baseRent: 345 },
  { id: 29, name: 'Tugboat Terrace', district: 'harbour', basePrice: 2600, baseRent: 190 },
  { id: 30, name: 'Clover Crest', district: 'garden', basePrice: 2300, baseRent: 170 },
];
