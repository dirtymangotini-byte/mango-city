#!/usr/bin/env node
// Builds src/game/seedVenues.ts from real OpenStreetMap places in London.
//
//   node scripts/fetch-venues.mjs
//
// It asks the Overpass API for named cafes, shops, offices, landmarks and
// stations around ten London areas, picks a stable set of them, gives each one
// game numbers (visitors, rent, price) from its type and an estimated size, and
// writes the TypeScript seed. The committed seed file means the repo and the
// live site work without network access; run this script only to refresh it.
//
// Venue data © OpenStreetMap contributors, ODbL 1.0.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const ENDPOINTS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

export const AREAS = [
  { id: 'soho', name: 'Soho', lat: 51.5136, lon: -0.1365 },
  { id: 'covent-garden', name: 'Covent Garden', lat: 51.5117, lon: -0.124 },
  { id: 'city', name: 'City of London', lat: 51.5155, lon: -0.0922 },
  { id: 'shoreditch', name: 'Shoreditch', lat: 51.5255, lon: -0.0785 },
  { id: 'camden', name: 'Camden Town', lat: 51.539, lon: -0.1426 },
  { id: 'westminster', name: 'Westminster', lat: 51.4995, lon: -0.135 },
  { id: 'south-bank', name: 'South Bank', lat: 51.5055, lon: -0.116 },
  { id: 'canary-wharf', name: 'Canary Wharf', lat: 51.5054, lon: -0.0235 },
  { id: 'kings-cross', name: 'King’s Cross', lat: 51.5308, lon: -0.1238 },
  { id: 'notting-hill', name: 'Notting Hill', lat: 51.509, lon: -0.196 },
];

const QUOTAS = { cafe: 3, shop: 2, office: 1, landmark: 2, station: 1 };

// Big chains repeat in every area. Skip them so every venue is a distinct place.
const CHAINS = new Set(
  [
    'pret a manger', 'pret', 'costa', 'costa coffee', 'starbucks', 'greggs', 'caffe nero', "caffè nero",
    'tesco', 'tesco express', 'sainsbury\'s', 'sainsburys', 'sainsbury\'s local', 'little waitrose', 'waitrose',
    'co-op', 'co-operative food', 'boots', 'superdrug', 'mcdonald\'s', 'mcdonalds', 'subway', 'kfc',
    'burger king', 'whsmith', 'w h smith', 'leon', 'itsu', 'eat.', 'marks & spencer', 'm&s', 'lidl', 'aldi',
    'poundland', 'specsavers', 'vodafone', 'ee', 'o2', 'three', 'hsbc', 'barclays', 'natwest', 'lloyds bank',
    'santander', 'halifax', 'nationwide', 'black sheep coffee', 'blank street coffee', 'gail\'s', 'ga ils',
    'joe & the juice', 'wasabi', 'pod', 'farmer j', 'hop', 'barburrito', 'sourced market', 'foxtons',
    'knight frank', 'savills', 'dexters', 'haart', 'kinleigh folkard & hayward', 'winkworth', 'cheffins',
    'cushman & wakefield', 'jll', 'cb re', 'cbre', 'colliers', 'kpmg', 'deloitte', 'pwc', 'ernst & young',
    'ey', 'goldman sachs', 'morgan stanley', 'jp morgan', 'barclays bank', 'lloyds', 'rbs', 'royal bank of scotland',
    'insomnia', 'esquires coffee', 'palmier', 'bella italia', 'pizza express', 'wagamama', 'nando\'s', 'nandos',
    'five guys', 'shake shack', 'homeslice', 'franco manca', 'honest burgers', 'byron', 'wildwood',
    'caffè concerto', 'caffe concerto', 'patisserie valerie', 'oliver bonas', 'whittard', 'clarks', 'schuh',
    'john lewis', 'next', 'zara', 'h&m', 'uniqlo', 'mango', 'office', 'dune', 'kurt geiger', 'radley',
    'apple', 'samsung', 'currys', 'argos', 'waterstones', 'foyles', 'holland & barrett', 'the body shop',
    'lush', 'rituals', 'sephora', 'l\'occitane', 'molton brown', 'jo malone', 'mac', 'kiko milano', 'boots opticians',
    'vision express', 'opted', 'leightons', 'cEX', 'cex', 'game', 'smyths toys', 'typo', 'smiggle', 'flying tiger',
    'miniso', 'boots hearingcare', 'blacks', 'millets', 'jd sports', 'sports direct', 'foot locker', 'size?',
    'schuh kids', 'clarks kids', 'starbucks coffee', 'costa coffee', 'caffe nero', 'grind', 'watchhouse',
    'the breakfast club', 'dirty bones', 'coppa club', 'the ivy', 'hawksmoor', 'dishoom', 'flat iron',
    'strada', 'prezzo', 'ask italian', 'zizzi', 'las iguanas', 'giraffe', 'gordon ramsay', 'bread street kitchen',
  ].map((s) => s.toLowerCase()),
);

function hash32(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function hash01(text) {
  return hash32(text) / 4294967296;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function lerp(min, max, t) {
  return min + (max - min) * t;
}

function normalizeName(name) {
  return name
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function cleanName(raw) {
  return raw.replace(/\s+/g, ' ').trim().slice(0, 40);
}

function classify(tags) {
  if (tags.amenity === 'cafe') return 'cafe';
  if (tags.shop) return 'shop';
  if (tags.office) return 'office';
  if (tags.tourism || tags.historic) return 'landmark';
  if (tags.railway === 'station') return 'station';
  if (tags.public_transport === 'station' && (tags.subway === 'yes' || tags.station === 'subway' || tags.station === 'light_rail')) {
    return 'station';
  }
  return null;
}

/** How interesting / complete an OSM record is. Higher wins ties. */
function quality(element) {
  const tags = element.tags ?? {};
  let score = 0;
  if (tags.website || tags['contact:website']) score += 2;
  if (tags.opening_hours) score += 1;
  if (tags.wikidata || tags.wikipedia) score += 2;
  if (tags['building:levels']) score += 2;
  if (tags.capacity || tags.seats) score += 2;
  if (tags.heritage) score += 2;
  if (tags['addr:street']) score += 1;
  if (tags.railway === 'station') score += 3;
  return score;
}

function nearestArea(lat, lon) {
  let best = AREAS[0];
  let bestDistance = Infinity;
  for (const area of AREAS) {
    const dLat = (lat - area.lat) * 111.32;
    const dLon = (lon - area.lon) * 111.32 * Math.cos((lat * Math.PI) / 180);
    const distance = dLat * dLat + dLon * dLon;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = area;
    }
  }
  return best;
}

function distanceKm(aLat, aLon, bLat, bLon) {
  const dLat = (aLat - bLat) * 111.32;
  const dLon = (aLon - bLon) * 111.32 * Math.cos(((aLat + bLat) / 2) * (Math.PI / 180));
  return Math.sqrt(dLat * dLat + dLon * dLon);
}

const CATEGORY_RULES = {
  cafe: { visitors: [120, 320], rentPerVisitor: [100, 150], paybackDays: 125 },
  shop: { visitors: [90, 260], rentPerVisitor: [150, 220], paybackDays: 135 },
  office: { visitors: [30, 85], rentPerVisitor: [800, 1100], paybackDays: 150 },
  landmark: { visitors: [240, 760], rentPerVisitor: [90, 140], paybackDays: 115 },
  station: { visitors: [1600, 5200], rentPerVisitor: [18, 30], paybackDays: 140 },
};

/** 1% of the 100% price, rounded to whole pounds. */
export function pricePerOnePercent(price) {
  return Math.round(price / 100);
}

/**
 * Gives a venue its game numbers. `size` comes from OSM tags (building levels,
 * capacity) when present, otherwise from a stable hash of the OSM id.
 */
function gameNumbers(osmKey, category, tags) {
  const rules = CATEGORY_RULES[category];
  let size = 1 + hash01(`${osmKey}:size`) * 0.8;
  const levels = Number(tags['building:levels']);
  const capacity = Number(tags.capacity ?? tags.seats);
  if (Number.isFinite(levels) && levels > 0) size = clamp(levels / 8, 0.8, 2.2);
  else if (Number.isFinite(capacity) && capacity > 0) size = clamp(capacity / 120, 0.8, 2.2);

  const visitors = Math.round(lerp(rules.visitors[0], rules.visitors[1], hash01(`${osmKey}:visitors`)) * size);
  const rentPerVisitor = Math.round(lerp(rules.rentPerVisitor[0], rules.rentPerVisitor[1], hash01(`${osmKey}:rent`)));
  const gross = Math.round((visitors * rentPerVisitor) / 100);
  const basePrice = Math.round((gross * rules.paybackDays) / 100 / 100) * 100 * 100; // nearest £100
  const dailyCost = Math.round(gross * 0.22);
  return { visitors, rentPerVisitor, basePrice: Math.max(basePrice, 5000), dailyCost };
}

function buildQuery(area) {
  const at = `${area.lat},${area.lon}`;
  return `[out:json][timeout:90];
(
  nwr["amenity"="cafe"]["name"](around:650,${at});
  nwr["shop"]["name"](around:650,${at});
  nwr["office"]["name"](around:650,${at});
  nwr["tourism"~"^(attraction|museum|gallery|viewpoint)$"]["name"](around:650,${at});
  nwr["historic"~"^(monument|memorial|castle|building|ruins)$"]["name"](around:650,${at});
  nwr["railway"="station"]["name"](around:1000,${at});
  nwr["public_transport"="station"]["name"](around:1000,${at});
);
out center tags;`;
}

const CACHE_DIR = '/tmp/mango-city-venues';
mkdirSync(CACHE_DIR, { recursive: true });

async function overpass(area, query) {
  const cacheFile = `${CACHE_DIR}/${area.id}.json`;
  if (existsSync(cacheFile)) {
    try {
      const cached = JSON.parse(readFileSync(cacheFile, 'utf8'));
      if (Array.isArray(cached.elements)) return cached.elements;
    } catch {
      // Fall through and fetch again.
    }
  }

  let lastError;
  for (let round = 0; round < 3; round += 1) {
    for (const endpoint of ENDPOINTS) {
      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'User-Agent': 'MangoCityPrototype/0.1 (venue seed fetch)',
          },
          body: new URLSearchParams({ data: query }),
          signal: AbortSignal.timeout(90000),
        });
        const text = await response.text();
        if (!response.ok || !text.trimStart().startsWith('{')) {
          throw new Error(`${endpoint} answered ${response.status}: ${text.slice(0, 80).replace(/\s+/g, ' ')}`);
        }
        const json = JSON.parse(text);
        if (!Array.isArray(json.elements)) throw new Error(`${endpoint} returned no elements`);
        writeFileSync(cacheFile, text);
        return json.elements;
      } catch (error) {
        lastError = error;
        await new Promise((resolve) => setTimeout(resolve, 4000));
      }
    }
  }
  throw lastError ?? new Error('Overpass failed');
}

function venueId(element) {
  const prefix = element.type === 'node' ? 'n' : element.type === 'way' ? 'w' : 'r';
  return `osm-${prefix}${element.id}`;
}

async function main() {
  const chosenByArea = new Map();
  const usedNames = new Set();
  const usedIds = new Set();

  for (const area of AREAS) {
    process.stderr.write(`Fetching ${area.name}… `);
    const elements = await overpass(area, buildQuery(area));
    const buckets = { cafe: [], shop: [], office: [], landmark: [], station: [] };

    for (const element of elements) {
      const tags = element.tags ?? {};
      if (!tags.name) continue;
      const lat = element.lat ?? element.center?.lat;
      const lon = element.lon ?? element.center?.lon;
      if (typeof lat !== 'number' || typeof lon !== 'number') continue;
      const category = classify(tags);
      if (!category) continue;
      const name = cleanName(tags.name);
      if (name.length < 2 || name.length > 38) continue;
      const key = normalizeName(name);
      if (!key || CHAINS.has(key) || key === 'office') continue;
      if (category === 'station' && /cruise|bus|coach|pier|ferry/i.test(name)) continue;
      // Keep venues close to their area centre so the map stays spread out.
      const radius = category === 'station' ? 1.0 : 0.65;
      if (distanceKm(lat, lon, area.lat, area.lon) > radius) continue;
      const id = venueId(element);
      if (usedIds.has(id)) continue;
      buckets[category].push({ element, tags, name, key, lat, lon, category, id, score: quality(element) });
    }

    const picked = [];
    for (const category of Object.keys(QUOTAS)) {
      const candidates = buckets[category]
        .filter((c) => !usedNames.has(c.key))
        .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
      let taken = 0;
      for (const candidate of candidates) {
        if (taken >= QUOTAS[category]) break;
        if (usedNames.has(candidate.key) || usedIds.has(candidate.id)) continue;
        usedNames.add(candidate.key);
        usedIds.add(candidate.id);
        picked.push(candidate);
        taken += 1;
      }
    }
    chosenByArea.set(area.id, { area, picked });
    process.stderr.write(`${picked.length} venues\n`);
  }

  const seed = [];
  for (const area of AREAS) {
    const { picked } = chosenByArea.get(area.id);
    picked.sort((a, b) => {
      const order = ['station', 'landmark', 'office', 'shop', 'cafe'];
      return order.indexOf(a.category) - order.indexOf(b.category) || a.name.localeCompare(b.name);
    });
    for (const item of picked) {
      const numbers = gameNumbers(item.id, item.category, item.tags);
      seed.push({
        id: item.id,
        name: item.name,
        category: item.category,
        area: area.id,
        lat: Number(item.lat.toFixed(5)),
        lon: Number(item.lon.toFixed(5)),
        baseVisitors: numbers.visitors,
        baseRentPerVisitor: numbers.rentPerVisitor,
        basePrice: numbers.basePrice,
        dailyCost: numbers.dailyCost,
      });
    }
  }

  const counts = {};
  for (const venue of seed) {
    counts[venue.category] = (counts[venue.category] ?? 0) + 1;
  }
  process.stderr.write(`Total ${seed.length} venues: ${JSON.stringify(counts)}\n`);

  const lines = [];
  lines.push('// Generated by scripts/fetch-venues.mjs from OpenStreetMap data.');
  lines.push('// Venue data © OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright).');
  lines.push('// Do not edit by hand: re-run the script to refresh. Keep in sync with the SQL seed.');
  lines.push("import type { VenueSeed, Area } from './types';");
  lines.push('');
  lines.push('export const AREAS: Area[] = [');
  for (const area of AREAS) {
    lines.push(`  { id: '${area.id}', name: ${JSON.stringify(area.name)}, lat: ${area.lat}, lon: ${area.lon} },`);
  }
  lines.push('];');
  lines.push('');
  lines.push('export const VENUE_SEED: VenueSeed[] = [');
  for (const v of seed) {
    lines.push(
      `  { id: '${v.id}', name: ${JSON.stringify(v.name)}, category: '${v.category}', area: '${v.area}', lat: ${v.lat}, lon: ${v.lon}, baseVisitors: ${v.baseVisitors}, baseRentPerVisitor: ${v.baseRentPerVisitor}, basePrice: ${v.basePrice}, dailyCost: ${v.dailyCost} },`,
    );
  }
  lines.push('];');
  lines.push('');
  writeFileSync('src/game/seedVenues.ts', lines.join('\n'));

  // SQL rows for supabase/migrations: (id, name, category, area, lat, lon, base_price, base_visitors, base_rent_per_visitor, base_daily_cost)
  const sqlRows = seed.map((v) => {
    const name = v.name.replace(/'/g, "''");
    return `  ('${v.id}', '${name}', '${v.category}', '${v.area}', ${v.lat}, ${v.lon}, ${v.basePrice}, ${v.baseVisitors}, ${v.baseRentPerVisitor}, ${v.dailyCost})`;
  });
  writeFileSync('/tmp/venue-rows.sql', `${sqlRows.join(',\n')};\n`);
  process.stderr.write('Wrote src/game/seedVenues.ts and /tmp/venue-rows.sql\n');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
