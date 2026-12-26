// Dispo deal analysis (rule H71): the order of the deals and the numbers behind it. Pure functions (no page needed), so the tests load this file too.
// Your own numbers, comps and score (deals.analysis) always win over the source's, and are kept apart from them, so a sync never overwrites them.
import { numbersOf } from './dealsort.js';

const DAY = 86400000;
const num = (v) => { const n = Number(String(v ?? '').replace(/[$,\s]/g, '')); return Number.isFinite(n) && n > 0 ? n : 0; };
const clamp = (x) => Math.max(0, Math.min(1, x));
export const money = (n) => (n ? '$' + Math.round(n).toLocaleString('en-US') : '');
export const shortDate = (ms) => (ms ? new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');
/** '2026-12-20' -> that day at noon here, so it never shows as the day before. */
const dayMs = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s || '') ? new Date(s + 'T12:00:00').getTime() : Date.parse(s || '') || 0);

export const median = (list) => {
  const s = list.filter((n) => n > 0).sort((a, b) => a - b), m = s.length >> 1;
  return !s.length ? 0 : s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
export const mineOf = (d) => { try { return JSON.parse(d.analysis || '{}') || {}; } catch { return {}; } };
export const isLand = (d) => /\bland\b/i.test(`${d.asset_type || ''} ${d.name || ''}`);
/** The comps in use: your edited list when you changed one, else the latest pull's. */
export const compsOf = (d, pull) => mineOf(d).comps || pull?.record?.comps || [];

/** What the comps say, counting only the ones not struck out. */
export function compStats(comps) {
  const live = (comps || []).filter((c) => !c.excluded), sold = live.filter((c) => c.kind === 'sold');
  const prices = sold.map((c) => num(c.price)).filter(Boolean);
  return { sold: sold.length, active: live.filter((c) => c.kind === 'active' || c.kind === 'pending').length,
    price: median(prices), low: prices.length ? Math.min(...prices) : 0, high: prices.length ? Math.max(...prices) : 0,
    ppsf: median(sold.map((c) => (num(c.sqft) ? num(c.price) / num(c.sqft) : num(c.ppsf)))),
    ppa: median(sold.map((c) => (num(c.acres) ? num(c.price) / num(c.acres) : num(c.ppa)))) };
}

/** What the property is worth (houses: the after-repair value; land: the land itself), and where that number came from. */
export function worth(d, pull) {
  const mine = mineOf(d), land = isLand(d), rec = pull?.record || {}, sub = rec.subject || {};
  if (num(mine.value)) return { value: num(mine.value), from: 'your number' };
  if (mine.comps) {
    const s = compStats(mine.comps);
    const by = land ? s.ppa * num(sub.acres) : s.ppsf * num(sub.sqft);
    if (by || s.price) return { value: Math.round(by || s.price), from: 'your comps' };
  }
  // a land record's ARV is the value AFTER building a house, so land uses the land value instead
  const pulled = land ? num(rec.adjusted?.land_value) || num(rec.land?.analysis?.land_value) : num(pull?.arv_used);
  if (pulled) return { value: pulled, from: 'comps' };
  if (!land && num(d.arv)) return { value: num(d.arv), from: "poster's ARV" };
  return { value: 0, from: '' };
}

/** How long it has been listed, and how we know. */
export function listing(d, now = Date.now()) {
  const mine = mineOf(d), n = numbersOf(d) || {}, site = dayMs(d.site_added), added = site || d.created_at || 0;
  const where = site ? 'SendMyBuyer' : 'the hub';
  let at = 0, how = '';
  if (mine.listed_on) { at = dayMs(mine.listed_on); how = 'You set this date.'; }
  else if (typeof n.listed_days === 'number' && added) { at = added - n.listed_days * DAY; how = `The source said “${n.listed || n.listed_days + ' days ago'}” when it was added to ${where} on ${shortDate(added)}.`; }
  else if (added) { at = added; how = `The source shows no listing age. This is the day it was added to ${where}.`; }
  return { at, days: at ? Math.max(0, Math.floor((now - at) / DAY)) : null, how };
}

/** One deal's score out of 100: room in the price (60), buyer interest (30), how fresh it is (10). Your own score replaces it. */
export function scoreDeal(d, pull, now = Date.now(), kpi = null) {
  const mine = mineOf(d), land = isLand(d), { value, from } = worth(d, pull), flags = [], why = [];
  const price = num(mine.price) || num(d.price), rehab = mine.rehab !== undefined ? num(mine.rehab) : land ? 0 : num(d.rehab);
  const cost = price + rehab, room = value && price ? (value - cost) / value : null;
  let margin = room === null ? 0 : clamp(room / (land ? 0.4 : 0.35)) * 60;
  if (from === "poster's ARV") { margin /= 2; flags.push('No comps: the value is the poster’s ARV, so room counts half'); }
  why.push(room === null ? 'Price room: 0 of 60 (no asking price or no value yet)' : `Price room: ${Math.round(margin)} of 60 (${land ? 'price' : 'price plus rehab'} is ${Math.round(room * 100)}% ${room < 0 ? 'ABOVE' : 'under'} what it is worth)`.replace(/is -(\d+)%/, 'is $1%'));
  // the live numbers when the screen has them, else the deal list's
  const texted = kpi ? kpi.texted : d.texted || 0, engaged = kpi ? kpi.interested : d.engaged || 0, replied = kpi ? kpi.replied : d.replied || 0;
  const demand = (Math.min(engaged, 10) * 2) + (texted ? clamp(replied / texted / 0.15) * 10 : 0);
  why.push(`Buyer interest: ${Math.round(demand)} of 30 (${engaged} interested, ${replied} of ${texted} texted replied)`);
  const listed = listing(d, now);
  const time = listed.days === null ? 5 : listed.days <= 14 ? 10 : listed.days <= 30 ? 7 : listed.days <= 60 ? 4 : 1;
  why.push(`Freshness: ${time} of 10 (${listed.days === null ? 'listing date unknown' : listed.days + ' days listed'})`);
  const closes = mine.closes_on || d.offer_deadline || '';
  if (closes && dayMs(closes) + DAY / 2 < now) flags.push('The closing or offer date has passed');
  const gone = d.available === 0;
  if (gone) flags.push('Reported gone from its source');
  const auto = gone ? 0 : Math.round(margin + demand + time);
  const set = mine.score !== undefined && mine.score !== '' ? Math.round(Number(mine.score)) : null;
  const score = set === null || gone ? auto : set;
  const skip = !!mine.skip;
  const label = gone ? 'Gone' : skip ? 'Not promoting' : room === null && set === null ? 'Needs numbers' : score >= 65 ? 'Strong' : score >= 45 ? 'Possible' : score >= 25 ? 'Weak' : 'Long shot';
  return { score, auto, yours: set !== null, label, price, value, from, rehab, cost, room, why, flags, listed, closes, gone, skip };
}

/** Live deals, best first. Ones you stopped promoting go to the bottom, reported-gone ones last. */
export function rankDeals(deals, pulls = {}, now = Date.now(), kpis = {}) {
  return deals.filter((d) => d.status === 'active').map((d) => ({ deal: d, pull: pulls[d.id] || null, ...scoreDeal(d, pulls[d.id], now, kpis[d.id]) }))
    .sort((a, b) => a.gone - b.gone || a.skip - b.skip || b.score - a.score || (b.room ?? -9) - (a.room ?? -9) || b.deal.id - a.deal.id);
}
