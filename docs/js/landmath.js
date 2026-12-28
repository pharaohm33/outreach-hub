// Land Offers (rule H79): what a lot is worth from sold lots, what to offer, what is left after resale, and whether to bother. Pure functions (no page needed), so the tests load this file too.
// Every number comes from the rules below; you can change them on the screen.
import { parseCSV } from './util.js';
import { pickComps } from './comprule.js';

export const RULES = {
  first: 53, counter: 60, max: 65,          // your offers, as % of the as-is value
  resale: 70, hotResale: 75,                // what a builder pays you, as % of the as-is value
  closingFixed: 0, closingPct: 0,           // closing costs YOU pay. The builder pays theirs on top of the price, so nothing comes out unless you add it here
  minProfit: 3000,                          // under this at the first offer the lot is not worth the work
  deepDiscount: 70, staleDays: 100,         // asking at or under this % of value AND this many days since the price cut = the market disagrees with the comps: skip
  emd: 500, ddDays: 45, expiryDays: 14,     // earnest money (due at the end of due diligence), due diligence days, days the offer stays open
  loiPhone: '', loiEmail: '',
};
export const rulesOf = (saved) => ({ ...RULES, ...(saved || {}) });

const DAY = 86400000;
const num = (v) => { const n = Number(String(v ?? '').replace(/[$,\s]/g, '')); return Number.isFinite(n) && n > 0 ? n : 0; };
export const money = (n) => (n || n === 0 ? (n < 0 ? '-$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US') : '');
const median = (list) => { const s = [...list].sort((a, b) => a - b), m = s.length >> 1; return !s.length ? 0 : s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const dataOf = (lead) => { try { return JSON.parse(lead.data || '{}') || {}; } catch { return {}; } };

/** residential / commercial / industrial / farm, or '' when the words do not say. */
export function zoneGroup(z) {
  const s = String(z || '').toLowerCase();
  if (/resid|\br-?\d|\brs\b|\bsfr?\b|single fam|multi-?fam|\brr\b|\brural res|mobile|manufactured/.test(s)) return 'residential';
  if (/commerc|retail|office|business|mixed|\bc-?\d/.test(s)) return 'commercial';
  if (/industr|\bm-?\d|\bi-?\d/.test(s)) return 'industrial';
  if (/agri|farm|ranch|\bag\b|\ba-?\d/.test(s)) return 'farm';
  return '';
}

/** What the lot is worth as it is: sold lots like it (same kind of zoning, half to double the size, sold within 2 years), each adjusted to this lot's size, then the middle one.
 *  A lot twice the size does not sell for twice the price, so the adjustment is the square root of the size difference (price per acre alone valued a $25,000 lot at $15,000). */
export function landValue(lead, now = Date.now()) {
  const acres = num(lead.acres), zone = zoneGroup(lead.zoning), data = dataOf(lead), why = [];
  if (num(lead.value_override)) return { value: num(lead.value_override), grade: 'yours', used: [], why: ['Your own value'] };
  const all = (data.comps || []).filter((c) => c.kind === 'sold' && !c.excluded && num(c.price) && num(c.acres));
  if (!acres) return { value: 0, grade: 'C', used: [], why: ['The lot size is not known'] };
  const used = all.filter((c) => {
    const size = num(c.acres) / acres, sold = Date.parse(String(c.date_sold || '').replace(/^(\w{3,9}) (\d{4})$/, '$1 15, $2'));
    return size >= 0.5 && size <= 2 && (!zone || !zoneGroup(c.zoning) || zoneGroup(c.zoning) === zone) && !(sold && now - sold > 730 * DAY);
  });
  if (!used.length) return { value: 0, grade: 'C', used, why: [all.length ? 'No sold lot is close enough in size, zoning and date' : 'No sold lots found yet'] };
  const pick = pickComps(used, acres, 'lot'), near = pick.near.comps, onMap = near.filter((c) => c.verified).length;       // nearest first (rule H82)
  const wide = pick.near.high > 3 * pick.near.low;
  const grade = near.length >= 3 && onMap >= 2 && !wide ? 'A' : (near.length >= 2 && !wide ? 'B' : 'C');
  why.push(`${near.length} nearest sold lot${near.length === 1 ? '' : 's'} used${pick.near.avgMiles === null ? '' : `, average ${pick.near.avgMiles} mi`}, ${onMap} found on the map, adjusted to this size`);
  if (pick.wide.n > near.length) why.push(`Wider, ${pick.wide.n} lots${pick.wide.avgMiles === null ? '' : `, average ${pick.wide.avgMiles} mi`}: middle $${pick.wide.value.toLocaleString('en-US')}, highest $${pick.wide.high.toLocaleString('en-US')}`);
  if (near.every((c) => num(c.acres) > acres * 1.4) || near.every((c) => num(c.acres) < acres / 1.4)) why.push('All the sold lots are much bigger or smaller than this one, so the value is less sure');
  if (wide) why.push('The sold lots disagree a lot (more than 3 times apart)');
  if (!zone) why.push('Zoning of this lot is not confirmed');
  return { value: pick.near.value, grade, used: near, why };
}

const roundOffer = (n) => Math.floor(n / (n < 20000 ? 100 : 500)) * (n < 20000 ? 100 : 500);

/** The offers, what is left after resale, how far the asking price is from them, and what to do with this lot. */
export function analyzeLot(lead, saved, now = Date.now()) {
  const r = rulesOf(saved), data = dataOf(lead), v = landValue(lead, now), ask = num(lead.asking), value = v.value, flags = [];
  const hot = !!Number(lead.hot), resalePct = hot ? r.hotResale : r.resale, resale = Math.round((value * resalePct) / 100);
  const costs = value ? Math.round(r.closingFixed + (resale * r.closingPct) / 100) : 0;
  const cap = (n) => (ask ? Math.min(n, ask) : n);       // never offer more than they ask
  const [first, counter, max] = [r.first, r.counter, r.max].map((pct) => (value ? roundOffer(cap((value * pct) / 100)) : 0));
  const profit = value ? { first: resale - first - costs, counter: resale - counter - costs, max: resale - max - costs } : { first: 0, counter: 0, max: 0 };
  const since = lead.reduced_on ? Math.floor((now - Date.parse(lead.reduced_on + 'T12:00:00')) / DAY) : null;
  const dom = lead.dom === null || lead.dom === undefined || lead.dom === '' ? null : Number(lead.dom) + Math.floor((now - (lead.listed_seen_at || now)) / DAY);
  const cheap = value && ask && ask <= (value * r.deepDiscount) / 100;
  const stale = cheap && since !== null && since >= r.staleDays;
  if (cheap && since === null && dom !== null && dom >= r.staleDays) flags.push(`Priced low and ${dom} days listed: check when the price was last cut`);
  if (ask && value && ask < (value * r.first) / 100) flags.push('Asking is already under your first offer: make sure the comps are right');
  const wet = (s) => /floodway|high-risk/.test(s || '') && !/^not /.test(s);   // "not in a high-risk flood zone" is good news
  if (data.flood && wet(data.flood.at_point)) flags.push(`Flood: the address is in a ${data.flood.at_point}`);
  else if (data.flood && wet(data.flood.nearby)) flags.push(`Flood: a ${data.flood.nearby} is within 200 ft, check the lot`);
  if (data.wetlands?.near) flags.push(`Wetlands mapped at or beside the address${data.wetlands.types?.length ? ` (${data.wetlands.types.join(', ')})` : ''}`);
  if (value && profit.counter < r.minProfit) flags.push(`A counter at ${r.counter}% leaves under ${money(r.minProfit)}`);
  if (value) flags.push(`Above ${money(counter)} needs your review${profit.max <= 0 ? ': at your max the deal loses money at this resale price' : ''}`);
  const [verdict, rank] = !value ? ['Needs comps', 5]
    : stale ? ['Skip: cheap and still unsold', 8]
    : v.grade === 'C' ? ['Check the comps', 4]
    : profit.first < r.minProfit ? ['Too thin', 7]
    : !ask ? ['Add asking price', 3]
    : ask <= max ? ['Text now', 0]
    : ask <= max * 1.3 ? ['Close', 1]
    : ['Long shot', 6];
  return { value, grade: v.grade, used: v.used, why: v.why, first, counter, max, resale, resalePct, costs, profit, ask, dom, sinceCut: since,
    askVsValue: ask && value ? ask / value : null, askVsFirst: ask && first ? ask / first - 1 : null, askVsMax: ask && max ? ask / max - 1 : null, verdict, rank, flags };
}

export const sortLots = (leads, rules, now = Date.now()) => leads.map((lead) => ({ lead, a: analyzeLot(lead, rules, now) }))
  .sort((x, y) => x.a.rank - y.a.rank || y.a.profit.first - x.a.profit.first || x.lead.id - y.lead.id);

/* ---------- texts to the listing agent ---------- */
export const TEXTS = [
  { id: 'ask', name: 'A: is the seller open', body: 'Hi {name}, this is Emmanuel with Suede Buffalo. Would your seller take {offer} cash for {street}, as-is, with us paying closing costs? I can email or text the offer, whichever is easier.' },
  { id: 'direct', name: 'B: straight offer', body: 'Hi {name}, Emmanuel with Suede Buffalo. I can offer {offer} cash, as-is, for your lot at {street}, and we pay closing costs. Want the written offer by email or by text?' },
];
export const FOLLOW_UP = 'Hi {name}, checking on my {offer} cash offer for {street}. Want it by email or by text?';
const OPT_OUT = '\n\nReply "quit" to opt out.';
export const streetOf = (address) => String(address || '').split(',')[0].trim();
export function fillText(body, lead, offer, footer = true) {
  const name = String(lead.agent_name || '').trim().split(/\s+/)[0] || 'there';
  return body.replace(/\{name\}/g, name).replace(/\{street\}/g, streetOf(lead.address)).replace(/\{offer\}/g, money(offer)) + (footer ? OPT_OUT : '');
}
/** The answers you will need once they write back. The comps line uses sold prices only, never your value or your resale. */
export function replyTexts(lead, a) {
  const per = a.used.length ? a.used.map((c) => num(c.price)) : [];
  return [
    { name: 'They want it by text', body: fillText('Cash offer for {street}: {offer}, as-is, no appraisal contingency, we pay closing costs. Reply yes and I will send the written letter.', lead, a.first, false) },
    { name: 'They ask for email', body: 'Great, what email should I send the offer to?' },
    { name: 'They counter', body: `I can come up to ${money(a.counter)} for a quick yes. Want me to send it updated?` },
    ...(per.length >= 2 ? [{ name: 'They say it is too low', body: `Similar lots nearby sold for ${money(Math.min(...per))} to ${money(Math.max(...per))}. My cash number is as-is with no appraisal. Would your seller counter?` }] : []),
  ];
}

/** Your LOI generator, filled in: all cash, no appraisal contingency, earnest money due at the end of due diligence. For you only: send them the letter it writes, never this link. */
export function loiLink(lead, offer, saved, now = Date.now()) {
  const r = rulesOf(saved), pad = (n) => String(n).padStart(2, '0'), until = new Date(now + r.expiryDays * DAY);
  const q = { address: [lead.address, lead.city, [lead.state, lead.zip].filter(Boolean).join(' ')].filter(Boolean).join(', '), units: 1, prop_type: 'land', sqft: num(lead.acres) ? Math.round(num(lead.acres) * 43560) : '',
    purchase_price: offer, cash_at_closing: offer, buyer_company: 'Suede Buffalo LLC', ac_phone: r.loiPhone, ac_email1: r.loiEmail, closing_cost_party: 'buyer', appraisal_contingency: 'off', cash_financing: 'none',
    cash_emd: 'end_dd', cash_emd_amount: r.emd, cash_dd_days: r.ddDays, offer_expiry: `${until.getFullYear()}-${pad(until.getMonth() + 1)}-${pad(until.getDate())}`, no_sc: 1, autogen: 1 };
  return 'https://pharaohm33.github.io/loi-generator/?' + new URLSearchParams(Object.entries(q).filter(([, x]) => x !== '')).toString();
}

/** What your buyers may see once a lot is accepted: the lot, the sold comps behind the value, the map checks and your price to them. Never your offer, the agent or the owner. */
export function packetOf(lead, a, { price, showAddress = false, note = '' } = {}) {
  const d = dataOf(lead), where = [lead.city, [lead.state, lead.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return { price: num(price) || roundOffer(a.resale), value: a.value, post_value: num(d.model?.post_value), acres: num(lead.acres), zoning: lead.zoning || '', area: where,
    address: showAddress ? [lead.address, where].filter(Boolean).join(', ') : '', flood: d.flood?.at_point || '', wetlands: d.wetlands ? (d.wetlands.near ? `Mapped nearby${d.wetlands.types?.length ? `: ${d.wetlands.types.join(', ')}` : ''}` : 'None mapped there') : '', note,
    comps: a.used.map((c) => ({ address: c.address, price: num(c.price), acres: num(c.acres), date_sold: c.date_sold || '', distance_mi: num(c.distance_mi), zoning: c.zoning || '' })) };
}

/** Which first text gets more answers: counts per template. */
export function textScores(leads) {
  return TEXTS.map((t) => {
    const mine = leads.filter((l) => l.template === t.id), said = mine.filter((l) => l.replied || ['send_offer', 'offer_sent', 'countered', 'accepted', 'passed'].includes(l.status));
    return { ...t, sent: mine.filter((l) => l.texted || l.status !== 'new').length, replied: said.length, accepted: mine.filter((l) => l.status === 'accepted').length };
  });
}

/* ---------- your lists ---------- */
const COLUMNS = {
  address: ['address', 'propertyaddress', 'streetaddress', 'street'], city: ['city'], state: ['state', 'stateorprovince'], zip: ['zip', 'zipcode', 'ziporpostalcode'], county: ['county'], apn: ['apn', 'parcelnumber'],
  acres: ['lotacres', 'acres', 'lotsizeacres'], lot_sqft: ['lotsquarefeet', 'lotsize', 'lotsqft', 'lotsizesqft'], building: ['livingsquarefeet', 'squarefeet'], zoning: ['zoning'],
  asking: ['askingprice', 'listprice', 'listingprice', 'mlsprice', 'mlsamount', 'price'], dom: ['daysonmarket', 'dom', 'mlsdaysonmarket'], reduced_on: ['pricereduceddate', 'lastpricereduction', 'pricecutdate'],
  listing_url: ['url', 'listingurl'], estimated_value: ['estimatedvalue'],
  agent_name: ['agentname', 'listingagent', 'listingagentname'], agent_phone: ['agentphone', 'listingagentphone'], agent_email: ['agentemail', 'listingagentemail'], type: ['propertytype', 'landuse'],
};
const isoDay = (s) => { const t = Date.parse(s); return t ? new Date(t).toISOString().slice(0, 10) : ''; };
/** A Propwire export, a Redfin "Download All" file or your own sheet -> the lots. Owner names are not read. Rows with a building on them are left out. */
export function lotsFromCsv(text) {
  const [head, ...rows] = parseCSV(text);
  if (!head) return { lots: [], buildings: 0, has: {} };
  const names = head.map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const at = {};
  for (const [field, options] of Object.entries(COLUMNS)) { let i = options.map((o) => names.indexOf(o)).find((x) => x >= 0); if (field === 'listing_url' && i === undefined) i = names.findIndex((n) => n.startsWith('url')); if (i !== undefined && i >= 0) at[field] = i; }
  let buildings = 0;
  const lots = [];
  for (const row of rows) {
    const get = (f) => (at[f] === undefined ? '' : String(row[at[f]] ?? '').trim());
    if (!get('address') || !/\d|\s/.test(get('address'))) continue;
    if (num(get('building')) && !/vacant|land|lot/i.test(get('type'))) { buildings++; continue; }
    const acres = num(get('acres')) || (num(get('lot_sqft')) ? num(get('lot_sqft')) / 43560 : 0);
    lots.push({ address: get('address'), city: get('city'), state: get('state').toUpperCase().slice(0, 2), zip: get('zip').replace(/^(\d{3,4})$/, (z) => z.padStart(5, '0')).slice(0, 5), county: get('county'), apn: get('apn'), acres: acres ? Math.round(acres * 10000) / 10000 : '', zoning: get('zoning'),
      asking: num(get('asking')) || '', dom: get('dom') === '' ? '' : Number(get('dom').replace(/[^\d]/g, '')), reduced_on: isoDay(get('reduced_on')), listing_url: get('listing_url'), estimated_value: num(get('estimated_value')) || '',
      agent_name: get('agent_name'), agent_phone: get('agent_phone'), agent_email: get('agent_email') });
  }
  return { lots, buildings, has: { asking: at.asking !== undefined, agent: at.agent_phone !== undefined, zoning: at.zoning !== undefined } };
}
