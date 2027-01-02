// Which comps make the value (rule H82). The same sales always give the same answer: nearest first, by a fixed rule.
// Near (the value): every sale within 1 mile, with no limit on their average distance; with fewer than 3 there, the next nearest until there are 3
// (the shortest average distance that gives 3). Wider (the range): the 10 nearest.
export const PICK = { nearMiles: 1, nearCount: 3, wideCount: 10, eraYears: 10, lot: [0.5, 2], home: [0.8, 1.2] };   // size: lots half to double, houses within 20%

const num = (v) => Number(String(v ?? '').replace(/[^0-9.-]/g, '')) || 0;
const median = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return !s.length ? 0 : s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const miles = (c) => (num(c.distance_mi) > 0 ? num(c.distance_mi) : c.verified ? 0 : Infinity);        // no distance given sorts last
const when = (c) => Date.parse(String(c.date_sold || '').replace(/^([A-Za-z]{3,9}) (\d{4})$/, '$1 15, $2')) || 0;

export const sizeOf = (c, kind) => (kind === 'lot' ? num(c.acres) || num(c.sqft) / 43560 : num(c.sqft));
/** How much bigger or smaller this comp is than yours, in percent; null when either size is unknown. */
export const sizeDiff = (c, size, kind) => (size && sizeOf(c, kind) ? Math.round((sizeOf(c, kind) / size - 1) * 100) : null);

// a sale that has not closed is not a sale
const closed = (c) => !/pending|listed|listing|active|asking|for sale|under contract/i.test(String(c.date_sold || ''));
const street = (a) => String(a || '').toLowerCase().replace(/\([^)]*\)/g, '').split(',')[0].replace(/(#|\bunit\b|\bapt\b).*$/, '').replace(/[^a-z0-9]/g, '');
// the same sale written two ways: same street address, size within 2%, price within 10%
const twice = (a, b, kind) => !!street(a.address) && street(a.address) === street(b.address) && Math.abs(num(a.price) - num(b.price)) <= 0.1 * num(a.price) && Math.abs(sizeOf(a, kind) - sizeOf(b, kind)) <= 0.02 * sizeOf(a, kind);

const extra = (c, rooms, k) => (num(c[k]) ? num(c[k]) - num(rooms[k]) : NaN);
/** 1-4 units (rule H82): the sales with the SAME bedrooms and bathrooms; only when there is not one, those with up to 1 more of each.
 *  A sale that does not say its rooms is not a match. A room count you do not know for yours is not checked. */
export function matchRooms(comps, rooms) {
  const mine = ['beds', 'baths'].filter((k) => num(rooms?.[k]));
  const within = (more) => comps.filter((c) => mine.every((k) => extra(c, rooms, k) >= 0 && extra(c, rooms, k) <= more));
  if (!mine.length) return comps;
  const same = within(0);
  return same.length ? same : within(1);
}

/** comps = sales of one sort (kind 'lot' or 'home'); size = yours (acres for a lot, square feet for a house). */
export function pickComps(comps, size, kind, rooms, year) {
  const priced = (comps || []).filter((c) => !c.excluded && num(c.price) && closed(c)).filter((c, i, all) => all.findIndex((o) => o === c || twice(o, c, kind)) === i);
  const [low, high] = PICK[kind], inSize = priced.filter((c) => size && sizeOf(c, kind) / size >= low && sizeOf(c, kind) / size <= high);
  const sized = priced.filter((c) => sizeOf(c, kind));
  // 1-4 units (rooms given): similar square footage is required, then the same rooms. Lots and new homes: similar sizes when there are two.
  const alike = rooms ? matchRooms(inSize, rooms) : inSize;
  let pool = rooms ? alike : alike.length >= 2 ? alike : sized.length ? sized : priced;
  // homes built within 10 years of yours, when there are 3 of them (the sellers' own rule)
  const era = year ? pool.filter((c) => num(c.year) && Math.abs(num(c.year) - year) <= PICK.eraYears) : [];
  if (era.length >= PICK.nearCount) pool = era;
  const mapped = pool.filter((c) => c.verified !== false);              // sales the map check could not find count only when there are too few others
  if (mapped.length >= PICK.nearCount) pool = mapped;
  // a lot twice the size does not sell for twice the price (square root); a house is priced by the square foot
  const unit = (c) => (!size || !sizeOf(c, kind) ? num(c.price) : kind === 'lot' ? num(c.price) * Math.sqrt(size / sizeOf(c, kind)) : (num(c.price) / sizeOf(c, kind)) * size);
  const order = [...pool].sort((a, b) => miles(a) - miles(b) || when(b) - when(a) || String(a.address).localeCompare(String(b.address)));
  let near = order.filter((c) => miles(c) <= PICK.nearMiles);
  const doneUp = near.filter((c) => c.condition === 'renovated');
  if (rooms && doneUp.length >= PICK.nearCount) near = doneUp;          // houses: enough renovated sales within a mile, so unlabelled ones do not set the value
  if (near.length < PICK.nearCount) near = order.slice(0, PICK.nearCount);
  const tier = (list) => {
    const values = list.map(unit), far = list.map(miles).filter(Number.isFinite);
    return { n: list.length, comps: list, value: Math.round(median(values)), low: list.length ? Math.round(Math.min(...values)) : 0, high: list.length ? Math.round(Math.max(...values)) : 0,
      avgMiles: far.length ? Math.round((far.reduce((a, b) => a + b, 0) / far.length) * 100) / 100 : null };
  };
  // confirmed: two or more of them a similar size, two found on the map, two with a sale date, and not more than 3 times apart
  const best = tier(near), two = (ok) => near.filter(ok).length >= 2;
  const more = !!rooms && near.some((c) => ['beds', 'baths'].some((k) => num(rooms[k]) && extra(c, rooms, k) > 0));
  return { more, near: best, wide: tier(order.slice(0, Math.max(PICK.wideCount, near.length))),
    confirmed: two((c) => alike.includes(c)) && two((c) => c.verified !== false) && two((c) => when(c) > 0) && best.high <= 3 * best.low };
}
