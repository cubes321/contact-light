// Seeded random numbers. The simulation never touches Math.random, so the
// same seed and the same program always produce the same flight.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Standard normal samples (Box-Muller) drawn from a uniform generator.
export function gaussianFrom(random) {
  return function gaussian() {
    let u = 0;
    while (u === 0) u = random();
    const v = random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
}
