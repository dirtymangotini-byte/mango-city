import { describe, expect, it } from 'vitest';
import { PROPERTY_DEFS } from '../city';
import { DEMO_STORAGE_KEY, DemoBackend, type StorageLike } from '../demoBackend';
import { GameError } from '../errors';
import { STARTING_CASH, leaderboard, rentBounds } from '../rules';

class MemoryStorage implements StorageLike {
  private readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

const FIXED_NOW = Date.UTC(2026, 11, 21, 12, 0, 0);

function makeBackend(storage = new MemoryStorage(), random: () => number = () => 0.5) {
  return { backend: new DemoBackend({ storage, now: () => FIXED_NOW, random }), storage };
}

async function expectCode(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toBeInstanceOf(GameError);
  await expect(promise).rejects.toMatchObject({ code });
}

describe('demo backend: seed and sign in', () => {
  it('starts with a seeded city of 30 properties and three rivals', async () => {
    const { backend } = makeBackend();
    const state = await backend.fetchCity();
    expect(state.day).toBe(12);
    expect(state.players.map((p) => p.name)).toEqual(['Rita Ricci', 'Dev Patel', 'Nora Kim']);
    expect(state.properties).toHaveLength(30);
    expect(state.players.every((p) => p.id !== state.meId)).toBe(true);
    expect(state.ticks.length).toBeGreaterThan(0);
    expect(state.properties.filter((p) => p.ownerId !== null)).toHaveLength(13);
  });

  it('signs in by name with starting cash and resumes the same player later', async () => {
    const { backend } = makeBackend();
    await backend.signIn('Mango', '', '');
    const first = await backend.fetchCity();
    const me = first.players.find((p) => p.id === first.meId);
    expect(me).toMatchObject({ name: 'Mango', cash: STARTING_CASH });

    await backend.signOut();
    expect(await backend.currentPlayerId()).toBeNull();

    await backend.signIn('Mango', '', '');
    const second = await backend.fetchCity();
    expect(second.players).toHaveLength(4);
    expect(second.meId).toBe(first.meId);
  });

  it('rejects an empty name and the names of seeded rivals', async () => {
    const { backend } = makeBackend();
    await expectCode(backend.signIn('   ', '', ''), 'name_required');
    await expectCode(backend.signIn('Rita Ricci', '', ''), 'demo_name_taken');
  });

  it('persists the city in storage and notifies listeners on change', async () => {
    const { backend, storage } = makeBackend();
    let calls = 0;
    const stop = backend.subscribe(() => {
      calls += 1;
    });
    await backend.signIn('Mango', '', '');
    expect(calls).toBeGreaterThan(0);
    stop();
    const before = calls;

    const { backend: reopened } = makeBackend(storage);
    expect(await reopened.currentPlayerId()).not.toBeNull();
    expect(storage.getItem(DEMO_STORAGE_KEY)).toContain('Mango');
    expect(before).toBe(calls);

    const { backend: fresh } = makeBackend();
    expect(await fresh.currentPlayerId()).toBeNull();
  });
});

describe('demo backend: buying', () => {
  it('takes the price from cash and makes the player the owner', async () => {
    const { backend } = makeBackend();
    await backend.signIn('Mango', '', '');
    const meId = (await backend.fetchCity()).meId as string;

    await backend.buy(3); // Brick & Bell, seeded at $1,870, base rent $140
    const after = await backend.fetchCity();
    const prop = after.properties.find((p) => p.id === 3);
    expect(prop?.ownerId).toBe(meId);
    expect(prop?.pendingRent).toBe(0);
    expect(prop?.rent).toBe(140);
    expect(after.players.find((p) => p.id === meId)?.cash).toBe(STARTING_CASH - 1870);
  });

  it('refuses a property owned by a rival', async () => {
    const { backend } = makeBackend();
    await backend.signIn('Mango', '', '');
    await expectCode(backend.buy(1), 'property_already_owned');
  });

  it('refuses a property that costs more than the player has', async () => {
    const { backend } = makeBackend();
    await backend.signIn('Mango', '', '');
    await backend.buy(25); // Lagoon Villas, $4,450
    await backend.buy(24); // Crane Wharf, $4,180
    const before = await backend.fetchCity();
    const me = before.players.find((p) => p.id === before.meId);
    expect(me?.cash).toBe(STARTING_CASH - 4450 - 4180); // $3,370 left

    await expectCode(backend.buy(11), 'not_enough_cash'); // Rooftop Row, $3,790
    const after = await backend.fetchCity();
    expect(after.players.find((p) => p.id === after.meId)?.cash).toBe(me?.cash);
    expect(after.properties.find((p) => p.id === 11)?.ownerId).toBeNull();
  });

  it('refuses a property that does not exist and a signed-out player', async () => {
    const { backend } = makeBackend();
    await expectCode(backend.buy(3), 'not_authenticated');
    await backend.signIn('Mango', '', '');
    await expectCode(backend.buy(99), 'property_not_found');
  });
});

describe('demo backend: rent', () => {
  it('collects rent only for the owner and only when something is waiting', async () => {
    const { backend } = makeBackend();
    await backend.signIn('Mango', '', '');
    const meId = (await backend.fetchCity()).meId as string;

    await expectCode(backend.collectRent(1), 'not_owner'); // Rita's property
    await backend.buy(3);
    await expectCode(backend.collectRent(3), 'nothing_to_collect');

    await backend.runTick();
    const withRent = await backend.fetchCity();
    expect(withRent.properties.find((p) => p.id === 3)?.pendingRent).toBe(140);

    await backend.collectRent(3);
    const collected = await backend.fetchCity();
    expect(collected.properties.find((p) => p.id === 3)?.pendingRent).toBe(0);
    expect(collected.players.find((p) => p.id === meId)?.cash).toBe(STARTING_CASH - 1870 + 140);
  });

  it('lets the owner raise and lower rent inside the allowed range only', async () => {
    const { backend } = makeBackend();
    await backend.signIn('Mango', '', '');
    await backend.buy(3); // base rent 140, bounds 70..252
    const { min, max } = rentBounds(140);
    expect([min, max]).toEqual([70, 252]);

    await backend.setRent(3, 170);
    expect((await backend.fetchCity()).properties.find((p) => p.id === 3)?.rent).toBe(170);

    await expectCode(backend.setRent(3, 69), 'rent_out_of_range');
    await expectCode(backend.setRent(3, 253), 'rent_out_of_range');
    await expectCode(backend.setRent(3, 150.5), 'rent_out_of_range');
    await expectCode(backend.setRent(1, 190), 'not_owner');

    // The next tick banks the new rent.
    await backend.runTick();
    expect((await backend.fetchCity()).properties.find((p) => p.id === 3)?.pendingRent).toBe(170);
  });
});

describe('demo backend: daily tick', () => {
  it('moves the day, banks rent for owners, and records the day', async () => {
    const { backend } = makeBackend();
    await backend.signIn('Mango', '', '');
    const before = await backend.fetchCity();

    await backend.runTick();
    const after = await backend.fetchCity();

    expect(after.day).toBe(before.day + 1);
    expect(after.lastTickAt).toBe(new Date(FIXED_NOW).toISOString());
    expect(after.ticks[0]).toMatchObject({
      day: before.day + 1,
      tickedAt: new Date(FIXED_NOW).toISOString(),
      summary: { propertiesRepriced: 30 },
    });
    // No seeded prices move when random() returns 0.5, so rent added equals the owners' rent.
    const ownedRent = before.properties.filter((p) => p.ownerId).reduce((sum, p) => sum + p.rent, 0);
    expect(after.ticks[0].summary.rentAdded).toBe(ownedRent);

    for (const prop of after.properties) {
      const old = before.properties.find((p) => p.id === prop.id);
      expect(old).toBeDefined();
      if (prop.ownerId) {
        expect(prop.pendingRent).toBe((old as typeof prop).pendingRent + prop.rent);
      } else {
        expect(prop.pendingRent).toBe(0);
      }
    }
  });

  it('drifts prices inside their allowed band', async () => {
    const { backend: up } = makeBackend(new MemoryStorage(), () => 1);
    const { backend: down } = makeBackend(new MemoryStorage(), () => 0);
    const { backend: flat } = makeBackend(new MemoryStorage(), () => 0.5);
    const base = await makeBackend().backend.fetchCity();

    await up.runTick();
    await down.runTick();
    await flat.runTick();

    const [upCity, downCity, flatCity] = await Promise.all([up.fetchCity(), down.fetchCity(), flat.fetchCity()]);
    const defs = new Map(PROPERTY_DEFS.map((d) => [d.id, d]));
    for (const prop of base.properties) {
      const def = defs.get(prop.id);
      if (!def) throw new Error('missing def');
      const hi = upCity.properties.find((p) => p.id === prop.id)?.price as number;
      const lo = downCity.properties.find((p) => p.id === prop.id)?.price as number;
      const same = flatCity.properties.find((p) => p.id === prop.id)?.price as number;
      expect(same).toBe(prop.price);
      expect(hi).toBeGreaterThanOrEqual(prop.price);
      expect(lo).toBeLessThanOrEqual(prop.price);
      expect(hi).toBeLessThanOrEqual(Math.round(def.basePrice * 1.6));
      expect(lo).toBeGreaterThanOrEqual(Math.round(def.basePrice * 0.6));
    }
  });

  it('changes the net worth leaderboard as rent piles up', async () => {
    const { backend } = makeBackend();
    await backend.signIn('Mango', '', '');
    const meId = (await backend.fetchCity()).meId as string;
    expect(leaderboard(await backend.fetchCity()).find((r) => r.player.id === meId)?.owned).toBe(0);

    await backend.buy(3);
    const row = leaderboard(await backend.fetchCity()).find((r) => r.player.id === meId);
    // Buying moves cash into property at the same price, so net worth stays the same.
    expect(row?.netWorth).toBe(STARTING_CASH);
    expect(row?.owned).toBe(1);

    await backend.runTick();
    const richer = leaderboard(await backend.fetchCity()).find((r) => r.player.id === meId);
    expect(richer?.pendingRent).toBe(140);
    expect(richer?.netWorth).toBeGreaterThan(STARTING_CASH);
  });
});
