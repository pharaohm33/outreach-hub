// Dispo deal analysis (rule H71): the order of the deals and the numbers behind it. Pure functions (no page needed), so the tests load this file too.
// Your own numbers, comps and score (deals.analysis) always win over the source's, and are kept apart from them, so a sync never overwrites them.
import { numbersOf } from './dealsort.js';
import { pickComps } from './comprule.js';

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

/** H77: what the browser agent researched for this deal (public records and AI estimates, each with the time it arrived). */
export const researchOf = (d) => { try { return JSON.parse(d.research || '{}') || {}; } catch { return {}; } };
export const researchedAt = (d) => Math.max(0, ...['market', 'comps', 'rehab', 'rent', 'risks'].map((k) => researchOf(d)[k]?.at || 0));
export const people = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n || 0));

/** The most a flip buyer can pay at the target return (your SendMySeller max-offer formula, hard money with 10% down, before your fee comes off). Not for land. */
export function flipperMax(value, rehab, commercial = false) {
  if (!value) return 0;
  const ratio = rehab / value;
  const [months, cashReturn] = commercial ? (ratio < 0.1 ? [3.5, 0.18] : ratio < 0.25 ? [9, 0.22] : [15, 0.25]) : (ratio < 0.1 ? [2.5, 0.095] : ratio < 0.25 ? [5, 0.135] : [8.5, 0.18]);
  const roi = commercial ? cashReturn : value < 250000 ? 0.25 : value < 500000 ? 0.2 : 0.15;
  return Math.round((value - rehab - 0.09 * value - (commercial ? 0.03 : 0.02) * value * (1 + roi)) / (1 + 0.1 * (1 + roi) + 0.12 * (months / 12)));
}

/** H77: what the research adds to or takes from a score. Unknown counts as nothing, so a deal is never marked down for not being researched. */
export function factors(d, price, rehab) {
  const r = researchOf(d), m = r.market || {}, out = [];
  if (m.population) {
    const near = (m.nearby || []).filter((p) => (p.minutes ?? p.miles * 1.5) <= 60);
    const reach = m.population + near.reduce((n, p) => n + p.population, 0);
    out.push({ name: 'Market size', points: reach >= 500000 ? 8 : reach >= 200000 ? 5 : reach >= 75000 ? 2 : reach >= 30000 ? -2 : -6,
      text: `${people(reach)} people in the city and its biggest neighbours within an hour (Census 2020)` });
  }
  const rent = r.rent ? (r.rent.low + r.rent.high) / 2 : 0, cost = price + rehab;
  if (rent && cost) {
    const pct = (rent / cost) * 100;
    out.push({ name: 'Landlord math', points: pct >= 1.2 ? 6 : pct >= 1 ? 4 : pct >= 0.8 ? 1 : pct < 0.6 ? -3 : 0,
      text: `rent about ${money(rent)} a month is ${pct.toFixed(2)}% of price plus repairs (rent is an AI estimate; landlords like 1% or more)` });
  }
  const own = mineOf(d).facts?.flood, flood = own || m.flood?.level, said = r.risks?.level, worst = ['high', 'medium', 'low'].find((l) => l === flood || l === said);
  if (worst) {
    out.push({ name: 'Risk', points: worst === 'high' ? -15 : worst === 'medium' ? -6 : 0,
      text: `${worst}: ${flood !== worst ? `${r.risks.text} (AI)` : own ? 'your own flood check' : m.flood.nearby && m.flood.nearby !== m.flood.at_point ? `FEMA flood map shows ${m.flood.nearby} within 200 ft of the address point (the point itself: ${m.flood.at_point})` : `FEMA flood map: ${m.flood.at_point} (checked at the street address, not the whole lot)`}` });
  }
  const vacant = m.neighborhood?.vacant_pct;
  if (vacant >= 15) out.push({ name: 'Vacancy', points: -3, text: `${Math.round(vacant)}% of homes in the neighbourhood are vacant (Census)` });
  return out;
}

/** What the comps say, counting only the ones not struck out. */
export function compStats(comps) {
  const live = (comps || []).filter((c) => !c.excluded), sold = live.filter((c) => c.kind === 'sold');
  const prices = sold.map((c) => num(c.price)).filter(Boolean);
  return { sold: sold.length, active: live.filter((c) => c.kind === 'active' || c.kind === 'pending').length,
    price: median(prices), low: prices.length ? Math.min(...prices) : 0, high: prices.length ? Math.max(...prices) : 0,
    ppsf: median(sold.map((c) => (num(c.sqft) ? num(c.price) / num(c.sqft) : num(c.ppsf)))),
    ppa: median(sold.map((c) => (num(c.acres) ? num(c.price) / num(c.acres) : num(c.ppa)))) };
}

// 1-4 units are comped like houses; bigger and commercial property is valued on income
const SMALL_MULTI = /duplex|triplex|(four|quad)-?plex|\b(?:[12]\s*(?:-|to)\s*)?[2-4][- ]?units?\b/i;
export const isIncome = (d) => { const t = `${d.asset_type || ''} ${d.name || ''}`; return !SMALL_MULTI.test(t) && /comm|multi|apartment|retail|office|industrial/i.test(t); };

/** Repairs for your own figures (rule H83): your number, then the photos when they showed the inside, then the source's figure, then the research guess. */
export function repairsOf(d) {
  const mine = mineOf(d), r = researchOf(d).rehab, mid = r ? Math.round((num(r.low) + num(r.high)) / 2) : 0;
  if (mine.rehab !== undefined) return num(mine.rehab);
  return (r?.photos && /inside/.test(r.seen || '') && mid) || num(d.rehab) || mid;
}

/** The comps that make this deal's value: sold lots for land; renovated sales (ARV) and as-is sales for a house.
 *  null when your size or the comps are missing, and for commercial (valued on income). */
export function picked(d, pull) {
  const mine = mineOf(d), land = isLand(d), rec = pull?.record || {}, sub = rec.subject || {};
  if (!land && isIncome(d)) return null;
  const size = land ? num(mine.facts?.acres) || num(sub.acres) : num(mine.facts?.sqft) || num(sub.sqft);
  const all = mine.comps || rec.comps || [], sold = all.filter((c) => c.kind === 'sold');
  if (!size || !sold.length) return null;
  const kind = land ? 'lot' : 'home', asIs = land ? [] : sold.filter((c) => c.condition === 'unrenovated');
  const homeSize = num(rec.land?.analysis?.home_sqft) || num(rec.land?.model?.home_sqft);      // the house the lot can carry
  const rooms = land ? null : { beds: num(mine.facts?.beds) || num(sub.beds), baths: num(mine.facts?.baths) || num(sub.baths) };
  const year = land ? 0 : num(mine.facts?.year) || num(sub.year);
  return { kind, size, homeSize, rooms, main: pickComps(land ? sold : sold.filter((c) => c.condition !== 'unrenovated'), size, kind, rooms, year),
    asIs: asIs.length >= 2 ? pickComps(asIs, size, kind, rooms, year) : null,
    built: land ? pickComps(all.filter((c) => c.kind === 'built'), homeSize, 'home') : null };
}

/** What the property is worth (houses: the after-repair value; land: the land itself), and where that number came from. */
export function worth(d, pull) {
  const mine = mineOf(d), land = isLand(d), rec = pull?.record || {}, sub = rec.subject || {};
  if (num(mine.value)) return { value: num(mine.value), from: 'your number' };
  const pick = picked(d, pull);
  // H89: when the source says it is worth less than the comps do, the lower figure is used; `over` keeps what the comps said
  const said = land ? 0 : num(d.arv) || num(d.source_arv);
  const lower = (value, from) => (said && said < value ? { value: said, from, over: value } : { value, from });
  if (mine.comps) {
    const s = compStats(mine.comps);
    const by = pick?.main.near.value || (land ? 0 : s.ppsf * num(sub.sqft));
    if (by || s.price) return lower(Math.round(by || s.price), 'your comps');
  }
  // a land record's ARV is the value AFTER building a house, so land uses the land value instead
  // H82: with no sale like yours, the AI's own estimate is not used in its place
  const pulled = land ? num(rec.adjusted?.land_value) || pick?.main.near.value || num(rec.land?.analysis?.land_value) : num(pull?.adjusted_arv) || (pick ? pick.main.near.value : num(pull?.arv_used));
  // H77: comps that could not be confirmed on the map count like a guess
  // never checked on the map, or fewer than two nearby sales of a similar size, counts the same as failing the check
  const unchecked = (rec.check ? rec.check.grade === 'C' : !!rec.comps?.length) || (!!pick?.main.near.n && !pick.main.confirmed);
  if (pulled) return lower(pulled, unchecked && !num(pull?.adjusted_arv) ? 'comps, not confirmed' : 'comps');
  if (said) return { value: said, from: "poster's ARV" };
  return { value: 0, from: '' };
}

/** What you are asking as a share of what the property is worth today (as is) and once fixed or built (ARV), for your buyers (rule H81).
 *  Land: as is = the lot; ARV = a finished new home on it (an AI estimate). Houses and commercial: ARV = the comps; as is = ARV minus repairs. */
export function askShares(d, pull) {
  const mine = mineOf(d), land = isLand(d), { value, from } = worth(d, pull), price = num(mine.price) || num(d.price), rec = pull?.record || {}, res = researchOf(d);
  const pick = picked(d, pull);
  let asIs = 0, arv = 0, asIsFrom = 'as-is value';
  if (land) {
    asIs = value;
    arv = (pick?.built?.near.n >= 2 && pick.built.near.value) || num(rec.land?.analysis?.post_build) || num(rec.land?.model?.post_estimate);
    if (arv <= asIs) arv = 0;                                   // a finished home worth less than the bare lot is a bad estimate: leave it out
  } else {
    const rehab = repairsOf(d);
    arv = value;
    const sales = pick?.asIs?.near.n >= 2 ? pick.asIs.near.value : 0;      // two or more real as-is sales beat "ARV minus repairs"
    asIs = sales && sales < arv ? sales : rehab && arv > rehab ? arv - rehab : 0;
    asIsFrom = sales && sales < arv ? 'as-is sales' : 'as-is (ARV minus repairs)';
  }
  const posted = land ? 0 : num(d.arv), pct = (x) => (x && price ? Math.round((price / x) * 100) : null);
  return { land, price, asIs, asIsFrom, arv, posted, pctAsIs: pct(asIs), pctArv: pct(arv), pctPosted: pct(posted), unsure: from === 'comps, not confirmed' || from === "poster's ARV" };
}

/** H84: how far a buyer would likely drive for this deal, from what they would keep (value - price - repairs - 10% of value for closing, holding and selling).
 *  Buyers decide on what they are shown, so a posted ARV is used when there is one. minutes 0 = hold. The browser agent stops its buyer search at this. */
const DRIVE_MINUTES = [30, 45, 75, 120, 240, 600];
const DRIVE_FROM_PROFIT = [0, 15000, 30000, 60000, 150000, 500000];
export const MILES_PER_MINUTE = 0.53;   // the agent's search rule
export function driveLimit(d, pull) {
  const mine = mineOf(d), land = isLand(d), { value, from } = worth(d, pull);
  const price = num(mine.price) || num(d.price), posted = land ? 0 : num(d.arv), arv = posted || value;
  const rehab = land ? 0 : num(d.rehab) || repairsOf(d);
  const out = (minutes, why) => ({ minutes, miles: Math.round(minutes * MILES_PER_MINUTE), why });
  if (posted && value && from !== "poster's ARV" && posted > 2 * value) return out(0, `the posted ARV (${money(posted)}) is more than double what the comps say (${money(value)}), so check it first`);
  if (!price || !(posted || (value && from !== 'comps, not confirmed'))) {
    if (!land) return out(60, 'profit not proven (no confirmed value)');
    return out(price >= 1e6 ? 120 : price && price < 50000 ? 90 : 60, `profit not proven on this land${price >= 1e6 ? ' (a large development)' : price && price < 50000 ? ' (cheap, so a buyer can take the chance)' : ''}`);
  }
  const profit = Math.round(arv - price - rehab - 0.1 * arv), margin = Math.round((profit / (price + rehab)) * 100), basis = posted ? 'posted numbers' : 'our value';
  if (profit <= 0 || margin < 15) return out(30, `${profit <= 0 ? 'no profit left' : `only about ${money(profit)} (${margin}%) for the buyer`} on ${basis}`);
  const step = DRIVE_FROM_PROFIT.filter((f) => profit >= f).length - 1 + (margin > 40 ? 1 : margin < 25 ? -1 : 0);
  return out(DRIVE_MINUTES[Math.max(0, Math.min(DRIVE_MINUTES.length - 1, step))], `a buyer keeps about ${money(profit)} (${margin}%) on ${basis}`);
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
  const mine = mineOf(d), land = isLand(d), { value, from, over } = worth(d, pull), flags = [], why = [];
  const res = researchOf(d), guess = res.rehab ? Math.round((res.rehab.low + res.rehab.high) / 2) : 0;
  const price = num(mine.price) || num(d.price), rehab = mine.rehab !== undefined ? num(mine.rehab) : land ? 0 : repairsOf(d);
  const cost = price + rehab, room = value && price ? (value - cost) / value : null;
  let margin = room === null ? 0 : clamp(room / (land ? 0.4 : 0.35)) * 60;
  if (from === "poster's ARV") { margin /= 2; flags.push('No comps: the value is the poster’s ARV, so room counts half'); }
  if (from === 'comps, not confirmed') { margin /= 2; flags.push('The comps could not be confirmed on the map, so room counts half'); }
  why.push(room === null ? 'Price room: 0 of 60 (no asking price or no value yet)' : `Price room: ${Math.round(margin)} of 60 (${land ? 'price' : 'price plus rehab'} is ${Math.round(room * 100)}% ${room < 0 ? 'ABOVE' : 'under'} what it is worth)`.replace(/is -(\d+)%/, 'is $1%'));
  // the live numbers when the screen has them, else the deal list's
  const texted = kpi ? kpi.texted : d.texted || 0, engaged = kpi ? kpi.interested : d.engaged || 0, replied = kpi ? kpi.replied : d.replied || 0;
  const demand = (Math.min(engaged, 10) * 2) + (texted ? clamp(replied / texted / 0.15) * 10 : 0);
  why.push(`Buyer interest: ${Math.round(demand)} of 30 (${engaged} interested, ${replied} of ${texted} texted replied)`);
  const listed = listing(d, now);
  const time = listed.days === null ? 5 : listed.days <= 14 ? 10 : listed.days <= 30 ? 7 : listed.days <= 60 ? 4 : 1;
  why.push(`Freshness: ${time} of 10 (${listed.days === null ? 'listing date unknown' : listed.days + ' days listed'})`);
  if (over) flags.push(`Using the seller’s lower value ${money(value)}; the comps say ${money(over)}`);
  const closes = mine.closes_on || d.offer_deadline || '';
  if (closes && dayMs(closes) + DAY / 2 < now) flags.push('The closing or offer date has passed');
  const gone = d.available === 0;
  if (gone) flags.push('Reported gone from its source');
  const extra = factors(d, price, rehab);
  for (const f of extra) why.push(`${f.name}: ${f.points > 0 ? '+' : ''}${f.points} (${f.text})`);
  const adjust = extra.reduce((n, f) => n + f.points, 0);
  const commercial = isIncome(d);
  if (!land && value && price) {
    const max = flipperMax(value, rehab, commercial);
    why.push(`Flipper math: a flip buyer can pay up to about ${money(Math.max(0, max)) || '$0'} (your max-offer formula); you ask ${money(price)}, ${max >= price ? `${money(max - price) || '$0'} to spare` : `${money(price - max)} too high for a flipper`}`);
  }
  const home = res.market?.neighborhood?.home_value, censusRent = res.market?.neighborhood?.rent;
  if (!land && !commercial && home && value > 1.5 * home) flags.push(`The value is far above the neighbourhood’s median home (Census ${money(home)}): check the comps`);
  if (censusRent && res.rent && (res.rent.low + res.rent.high) / 2 > 1.5 * censusRent) flags.push(`The rent estimate is far above the neighbourhood’s median rent (Census ${money(censusRent)})`);
  if (guess && num(d.rehab) && Math.abs(guess - num(d.rehab)) > 0.35 * num(d.rehab)) flags.push(`Repairs disagree: the source says ${money(num(d.rehab))}, ${res.rehab.photos ? 'the photos suggest' : 'research guesses'} ${money(res.rehab.low)} to ${money(res.rehab.high)}`);
  const fit = (n) => Math.max(0, Math.min(100, Math.round(n)));
  const auto = gone ? 0 : fit(margin + demand + time + adjust), paper = gone ? 0 : fit(margin + time + adjust);   // paper = before any buyer replied
  const set = mine.score !== undefined && mine.score !== '' ? Math.round(Number(mine.score)) : null;
  const score = set === null || gone ? auto : set;
  const skip = !!mine.skip;
  const label = gone ? 'Gone' : skip ? 'Not promoting' : room === null && set === null ? 'Needs numbers' : score >= 65 ? 'Strong' : score >= 45 ? 'Possible' : score >= 25 ? 'Weak' : 'Long shot';
  return { score, auto, paper, yours: set !== null, label, price, value, from, over, rehab, cost, room, why, flags, listed, closes, gone, skip };
}

/** Live deals, best first. Ones you stopped promoting go to the bottom, reported-gone ones last. */
export function rankDeals(deals, pulls = {}, now = Date.now(), kpis = {}) {
  return deals.filter((d) => d.status === 'active').map((d) => ({ deal: d, pull: pulls[d.id] || null, ...scoreDeal(d, pulls[d.id], now, kpis[d.id]) }))
    .sort((a, b) => a.gone - b.gone || a.skip - b.skip || b.score - a.score || (b.room ?? -9) - (a.room ?? -9) || b.deal.id - a.deal.id);
}
