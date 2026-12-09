// Ordering deals for the Deals page and the campaign picker. Pure functions (no page needed), so the tests can load this file too.
const DAY = 86400000;

export const SORTS = {
  best: 'Best first (profit, then newest)',
  profit: 'Highest profit',
  newest: 'Newest first',
  rental: 'Best rental return',
  added: 'Order added to the hub',
};
export const DEFAULT_SORT = 'best';
const KEY = 'hub_deal_sort';
/** The order you last picked, kept in this browser so the Deals page and the campaign picker agree. */
export function savedSort() {
  try { const v = localStorage.getItem(KEY); return SORTS[v] ? v : DEFAULT_SORT; } catch { return DEFAULT_SORT; }
}
export function saveSort(v) { try { localStorage.setItem(KEY, v); } catch { /* private mode: not kept */ } }

export function numbersOf(d) { try { return d.smb_numbers ? JSON.parse(d.smb_numbers) : null; } catch { return null; } }
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
/** Flip profit as a percent of ARV, the listing's own number (null when the deal has none). Percent, not dollars, so a small deal and a big deal compare fairly. */
export const profitPct = (d) => num(numbersOf(d)?.flip_profit_pct);
export const rentalRate = (d) => num(numbersOf(d)?.rental_cap_rate);
/** How old the deal is, in days: how long the marketplace has had it listed, else how long ago it came into the hub. */
export function ageDays(d, now = Date.now()) {
  const listed = num(numbersOf(d)?.listed_days);
  if (listed != null) return listed;
  return d.created_at ? Math.max(0, (now - d.created_at) / DAY) : 9999;
}
/** Profit tiers, best first, so "profit first, newest second" really lets newness break ties between deals of similar profit: 30%+ , 20-30%, 10-20%, under 10%, no profit number. */
export function profitTier(d) {
  const p = profitPct(d);
  return p == null || p <= 0 ? 4 : p >= 30 ? 0 : p >= 20 ? 1 : p >= 10 ? 2 : 3;
}
export function sortDeals(list, mode = DEFAULT_SORT, now = Date.now()) {
  const byAge = (a, b) => ageDays(a, now) - ageDays(b, now);
  const byProfit = (a, b) => (profitPct(b) ?? -Infinity) - (profitPct(a) ?? -Infinity);
  const cmp = {
    best: (a, b) => profitTier(a) - profitTier(b) || byAge(a, b) || byProfit(a, b),
    profit: (a, b) => byProfit(a, b) || byAge(a, b),
    newest: (a, b) => byAge(a, b) || byProfit(a, b),
    rental: (a, b) => (rentalRate(b) ?? -Infinity) - (rentalRate(a) ?? -Infinity) || byAge(a, b),
    added: (a, b) => b.id - a.id,
  }[mode] || (() => 0);
  return list.slice().sort(cmp);
}
/** "Flip 40% · listed 6 days" : what you need to tell deals apart in a list. */
export function dealBrief(d, now = Date.now()) {
  const p = profitPct(d), r = rentalRate(d), a = ageDays(d, now), parts = [];
  if (p != null) parts.push(`flip ${Math.round(p)}%`);
  if (r != null && p == null) parts.push(`rental ${r}% cap`);
  if (a < 9000) parts.push(a < 1 ? 'new today' : `${Math.round(a)} day${Math.round(a) === 1 ? '' : 's'} old`);
  return parts.join(' · ');
}

/** Keep only the deals in a state, city and/or property type (blank = any). Case does not matter. */
export function filterDeals(list, f = {}) {
  const st = String(f.state || '').trim().toUpperCase(), city = String(f.city || '').trim().toLowerCase(), type = String(f.type || '').trim().toLowerCase();
  return list.filter((d) => (!type || String(d.asset_type || '').trim().toLowerCase() === type) && (!st || String(d.state || '').trim().toUpperCase() === st) && (!city || String(d.city || '').trim().toLowerCase() === city));
}
const tally = (vals) => {
  const m = new Map();
  for (const v of vals) { const k = String(v || '').trim(); if (k) m.set(k.toLowerCase(), { name: m.get(k.toLowerCase())?.name || k, n: (m.get(k.toLowerCase())?.n || 0) + 1 }); }
  return [...m.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).map((x) => [x.name, x.n]);
};
/** What the State and City boxes offer, with how many deals each has: states from all the deals, cities only from the chosen state (or all of them when no state is chosen). Most deals first. */
export function placeOptions(list, state = '') {
  const st = String(state || '').trim().toUpperCase();
  return { states: tally(list.map((d) => String(d.state || '').trim().toUpperCase())), cities: tally(list.filter((d) => !st || String(d.state || '').trim().toUpperCase() === st).map((d) => d.city)), types: tally(list.map((d) => d.asset_type)) };
}
/** The two <option> lists as HTML (selected = what is chosen now), so each page only has to put them in a <select>. */
export function placeSelectHtml(list, f = {}) {
  const e = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const { states, cities, types } = placeOptions(list, f.state);
  const opt = (kind, rows, cur) => `<option value="">${kind}</option>` + rows.map(([n, c]) => `<option value="${e(n)}" ${String(cur || '').toLowerCase() === n.toLowerCase() ? 'selected' : ''}>${e(n)} (${c})</option>`).join('');
  return { states: opt('Any state', states, f.state), cities: opt('Any city', cities, f.city), types: opt('Any type', types, f.type) };
}
