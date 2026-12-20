// Deterministic seeded PRNG (Mulberry32 + FNV-1a string hashing)
// Pure TypeScript, serializable state for 100% reproducible careers

export function hashSeedString(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h === 0 ? 0x6d2b79f5 : h;
}

export class SeededRNG {
  private state: number;

  constructor(seedOrState: string | number) {
    this.state =
      typeof seedOrState === 'string'
        ? hashSeedString(seedOrState)
        : (seedOrState >>> 0) || 0x6d2b79f5;
  }

  getState(): number {
    return this.state >>> 0;
  }

  /** Returns float in [0, 1) */
  next(): number {
    let t = (this.state = (this.state + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Inclusive integer [min, max] */
  int(min: number, max: number): number {
    if (max <= min) return min;
    return min + Math.floor(this.next() * (max - min + 1));
  }

  /** Float in [min, max) */
  range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  /** Bernoulli trial */
  chance(prob: number): boolean {
    if (prob <= 0) return false;
    if (prob >= 1) return true;
    return this.next() < prob;
  }

  /** Approximate normal distribution (Box-Muller clamped) */
  normal(mean = 0, stdDev = 1): number {
    const u1 = Math.max(1e-7, this.next());
    const u2 = this.next();
    const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    return mean + z * stdDev;
  }

  /** Pick one element from non-empty array */
  pick<T>(items: readonly T[]): T {
    if (items.length === 0) {
      throw new Error('SeededRNG.pick called with empty array');
    }
    return items[Math.floor(this.next() * items.length)];
  }

  /** Weighted random selection */
  weightedPick<T>(items: readonly { item: T; weight: number }[]): T {
    const total = items.reduce((acc, x) => acc + Math.max(0, x.weight), 0);
    if (total <= 0) return items[0].item;
    let r = this.next() * total;
    for (const entry of items) {
      r -= Math.max(0, entry.weight);
      if (r <= 0) return entry.item;
    }
    return items[items.length - 1].item;
  }

  /** Fisher-Yates shuffle returning a new array */
  shuffle<T>(items: readonly T[]): T[] {
    const arr = [...items];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  /** Create an independent derived RNG stream */
  fork(salt: string): SeededRNG {
    const combined = (this.getState() ^ hashSeedString(salt)) >>> 0;
    return new SeededRNG(combined);
  }
}

export function generateReadableSeed(nowMs = Date.now()): string {
  const prefixes = ['PITCH', 'DERBY', 'GLORY', 'CROWN', 'BOOT', 'LEGEND', 'ULTRA', 'APEX'];
  const rng = new SeededRNG(nowMs ^ 0x9e3779b9);
  const p = rng.pick(prefixes);
  const num = rng.int(1000, 9999);
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += chars[rng.int(0, chars.length - 1)];
  }
  return `${p}-${num}-${suffix}`;
}
