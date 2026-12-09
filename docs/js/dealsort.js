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
