import type { Category, UpgradeDef } from './types';

/**
 * Upgrades a part-owner can buy for a venue, by venue type.
 * `costPct` is the cost as a share of the venue's base price.
 * Keep in sync with the upgrade_defs seed in the SQL migration.
 */
export const UPGRADE_DEFS: UpgradeDef[] = [
  // Cafes
  { category: 'cafe', id: 'wifi', name: 'Free Wi-Fi', blurb: 'Fast internet keeps laptop crowds in their seats.', costPct: 6, visitorsPct: 15, rentPct: 5, order: 1 },
  { category: 'cafe', id: 'pastries', name: 'Pastry counter', blurb: 'Fresh bakes add a little to every bill.', costPct: 9, visitorsPct: 0, rentPct: 10, order: 2 },
  { category: 'cafe', id: 'terrace', name: 'Pavement seating', blurb: 'More tables outside pull in passers-by.', costPct: 12, visitorsPct: 25, rentPct: 0, order: 3 },
  { category: 'cafe', id: 'music', name: 'Live music nights', blurb: 'Evening crowds stay longer and spend more.', costPct: 16, visitorsPct: 15, rentPct: 15, order: 4 },

  // Shops
  { category: 'shop', id: 'window', name: 'Window display', blurb: 'A good window stops more shoppers.', costPct: 6, visitorsPct: 15, rentPct: 0, order: 1 },
  { category: 'shop', id: 'tills', name: 'Self-checkout tills', blurb: 'Shorter queues mean more sales per visitor.', costPct: 9, visitorsPct: 0, rentPct: 10, order: 2 },
  { category: 'shop', id: 'late', name: 'Late-night opening', blurb: 'Two extra hours catch the evening crowd.', costPct: 12, visitorsPct: 20, rentPct: 5, order: 3 },
  { category: 'shop', id: 'loyalty', name: 'Loyalty card', blurb: 'Regulars come back and spend more.', costPct: 15, visitorsPct: 0, rentPct: 15, order: 4 },

  // Offices
  { category: 'office', id: 'fibre', name: 'Full-fibre internet', blurb: 'Fast links let you charge more rent.', costPct: 7, visitorsPct: 0, rentPct: 10, order: 1 },
  { category: 'office', id: 'meeting', name: 'Meeting rooms', blurb: 'Bookable rooms add service income.', costPct: 11, visitorsPct: 0, rentPct: 20, order: 2 },
  { category: 'office', id: 'bikes', name: 'Bike storage', blurb: 'Cyclists pick this office first.', costPct: 12, visitorsPct: 20, rentPct: 0, order: 3 },
  { category: 'office', id: 'rooftop', name: 'Rooftop terrace', blurb: 'A perk that pulls in tenants and clients.', costPct: 16, visitorsPct: 15, rentPct: 10, order: 4 },

  // Landmarks
  { category: 'landmark', id: 'audio', name: 'Audio guide', blurb: 'Visitors stay longer and pay more.', costPct: 6, visitorsPct: 10, rentPct: 10, order: 1 },
  { category: 'landmark', id: 'gift', name: 'Gift shop', blurb: 'Every visitor leaves with a souvenir.', costPct: 10, visitorsPct: 0, rentPct: 20, order: 2 },
  { category: 'landmark', id: 'tours', name: 'Evening tours', blurb: 'Opens the doors after hours.', costPct: 13, visitorsPct: 25, rentPct: 0, order: 3 },
  { category: 'landmark', id: 'light', name: 'Light show', blurb: 'A nightly show doubles the crowds.', costPct: 17, visitorsPct: 35, rentPct: 0, order: 4 },

  // Stations
  { category: 'station', id: 'gates', name: 'Contactless gates', blurb: 'Smoother exits, more retail spend.', costPct: 5, visitorsPct: 0, rentPct: 10, order: 1 },
  { category: 'station', id: 'kiosk', name: 'Coffee kiosk', blurb: 'Commuters grab a cup on the way through.', costPct: 8, visitorsPct: 15, rentPct: 10, order: 2 },
  { category: 'station', id: 'racks', name: 'Bike racks', blurb: 'More people start and end their trip here.', costPct: 10, visitorsPct: 15, rentPct: 0, order: 3 },
  { category: 'station', id: 'ads', name: 'Departure board ads', blurb: 'Every waiting passenger sees the ads.', costPct: 14, visitorsPct: 0, rentPct: 25, order: 4 },
];

export function upgradesFor(category: Category): UpgradeDef[] {
  return UPGRADE_DEFS.filter((def) => def.category === category).sort((a, b) => a.order - b.order);
}

export function findUpgrade(category: Category, id: string): UpgradeDef | undefined {
  return UPGRADE_DEFS.find((def) => def.category === category && def.id === id);
}
