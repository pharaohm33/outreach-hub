// Which comps make the value (rule H82). The same sales always give the same answer: nearest first, by a fixed rule.
// Near (the value): every sale within 1 mile, with no limit on their average distance; with fewer than 3 there, the next nearest until there are 3
// (the shortest average distance that gives 3). Wider (the range): the 10 nearest.
export const PICK = { nearMiles: 1, nearCount: 3, wideCount: 10, lot: [0.5, 2], home: [0.8, 1.2] };   // size: lots half to double, houses within 20%

const num = (v) => Number(String(v ?? '').replace(/[^0-9.-]/g, '')) || 0;
const median = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return !s.length ? 0 : s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const miles = (c) => (num(c.distance_mi) > 0 ? num(c.distance_mi) : c.verified ? 0 : Infinity);        // no distance given sorts last
const when = (c) => Date.parse(String(c.date_sold || '').replace(/^([A-Za-z]{3,9}) (\d{4})$/, '$1 15, $2')) || 0;

export const sizeOf = (c, kind) => (kind === 'lot' ? num(c.acres) || num(c.sqft) / 43560 : num(c.sqft));
/** How much bigger or smaller this comp is than yours, in percent; null when either size is unknown. */
export const sizeDiff = (c, size, kind) => (size && sizeOf(c, kind) ? Math.round((sizeOf(c, kind) / size - 1) * 100) : null);

/** comps = sales of one sort (kind 'lot' or 'home'); size = yours (acres for a lot, square feet for a house). */
export function pickComps(comps, size, kind) {
  const priced = (comps || []).filter((c) => !c.excluded && num(c.price));
  const [low, high] = PICK[kind], alike = priced.filter((c) => size && sizeOf(c, kind) / size >= low && sizeOf(c, kind) / size <= high);
  const sized = priced.filter((c) => sizeOf(c, kind));
  let pool = alike.length >= 2 ? alike : sized.length ? sized : priced;
  const mapped = pool.filter((c) => c.verified !== false);              // sales the map check could not find count only when there are too few others
  if (mapped.length >= PICK.nearCount) pool = mapped;
  // a lot twice the size does not sell for twice the price (square root); a house is priced by the square foot
  const unit = (c) => (!size || !sizeOf(c, kind) ? num(c.price) : kind === 'lot' ? num(c.price) * Math.sqrt(size / sizeOf(c, kind)) : (num(c.price) / sizeOf(c, kind)) * size);
  const order = [...pool].sort((a, b) => miles(a) - miles(b) || when(b) - when(a) || String(a.address).localeCompare(String(b.address)));
  let near = order.filter((c) => miles(c) <= PICK.nearMiles);
  if (near.length < PICK.nearCount) near = order.slice(0, PICK.nearCount);
  const tier = (list) => {
    const values = list.map(unit), far = list.map(miles).filter(Number.isFinite);
    return { n: list.length, comps: list, value: Math.round(median(values)), low: list.length ? Math.round(Math.min(...values)) : 0, high: list.length ? Math.round(Math.max(...values)) : 0,
      avgMiles: far.length ? Math.round((far.reduce((a, b) => a + b, 0) / far.length) * 100) / 100 : null };
  };
  return { near: tier(near), wide: tier(order.slice(0, Math.max(PICK.wideCount, near.length))),
    confirmed: near.filter((c) => alike.includes(c)).length >= 2 && near.filter((c) => c.verified !== false).length >= 2 };
}
