// Helpers for CSV files that carry several phone numbers per person (skip-trace exports usually do:
// "Phone 1", "Phone 1 Type", "Phone 1 DNC", "Phone 2", ...). Pure functions, no DOM.

const PHONE_HEADER = /(phone|mobile|cell|telephone|wireless|landline|\btel\b)/i;
const NOT_A_NUMBER = /(type|dnc|do.?not.?call|dnd|carrier|line.?type|status|score|verified|valid|source|confidence|litigator|count|extension|\bext\b)/i;
const TYPE_HEADER = /(type|line)/i;
const DNC_HEADER = /(dnc|do.?not.?call|dnd)/i;
const LIT_HEADER = /litigator/i;
const SCORE_HEADER = /score/i;
const YES = /^(y|yes|true|1|dnc|x|listed|on)\b/i;
const MOBILE = /(mobile|wireless|cell)/i;

/** The trailing number in a header ("Phone 2", "Phone 2 Type", "Phone Type 2" all give 2). */
const suffixOf = (h) => { const m = String(h).match(/(\d+)(?!.*\d)/); return m ? m[1] : ''; };

/** Indexes of the columns that look like phone numbers. */
export function detectPhoneColumns(headers) {
  return headers.map((h, i) => ({ h: String(h), i })).filter(({ h }) => PHONE_HEADER.test(h) && !NOT_A_NUMBER.test(h)).map(({ i }) => i);
}

/** A header with the descriptive words taken out, so "Contact2Phone_1", "Contact2Phone_1_DNC" and "Contact2 Phone 1 Type" all give "contact2phone1". */
const baseOf = (h) => String(h).toLowerCase().replace(/activity.?score|litigator|do.?not.?call|line.?type|score|type|dnc|dnd/g, '').replace(/[^a-z0-9]+/g, '');

/** The column that describes phone column `idx` (its type, do-not-call flag or litigator flag): same header apart from the keyword, else matched by the number in the header. */
function pairedColumn(headers, idx, kind, phoneCols) {
  const re = kind === 'dnc' ? DNC_HEADER : kind === 'lit' ? LIT_HEADER : kind === 'score' ? SCORE_HEADER : TYPE_HEADER;
  const ok = (h, i) => !phoneCols.includes(i) && re.test(h) && (kind === 'type' ? !DNC_HEADER.test(h) && !LIT_HEADER.test(h) && !/score/i.test(h) : true) && !/(email|mail|address)/i.test(h);
  const mine = baseOf(headers[idx]);
  const exact = headers.findIndex((h, i) => ok(String(h), i) && baseOf(h) === mine);
  if (exact >= 0) return exact;
  const sfx = suffixOf(headers[idx]);
  const found = headers.map((h, i) => ({ h: String(h), i })).filter(({ h, i }) => ok(h, i) && suffixOf(h) === sfx);
  return found.length ? found[0].i : -1;
}

/**
 * Numbers for one CSV row, best first.
 * - skipDnc: leave out numbers whose paired do-not-call column says yes
 * - skipLitigator: leave out numbers whose paired litigator column says yes (known to sue over unwanted texts)
 * - mobileFirst: numbers typed mobile/wireless/cell go ahead of landlines (original order otherwise)
 * - mobileOnly: leave out numbers whose paired type column says anything other than mobile/wireless/cell (landline, VoIP...). A number with no type to read is kept.
 * - minScore: leave out numbers whose paired activity score is below this (0 = off). A number with no score is kept.
 * Returns { phones: [raw strings], scores: [score or null for each phone], skippedDnc, skippedLitigator, skippedNonMobile, skippedLowScore }.
 */
export function extractPhones(row, headers, phoneCols, { skipDnc = true, skipLitigator = true, mobileFirst = true, mobileOnly = false, minScore = 0 } = {}) {
  const items = [];
  phoneCols.forEach((idx) => {
    const typeCol = pairedColumn(headers, idx, 'type', phoneCols), dncCol = pairedColumn(headers, idx, 'dnc', phoneCols), litCol = pairedColumn(headers, idx, 'lit', phoneCols);
    const type = typeCol >= 0 ? String(row[typeCol] || '') : '';
    const dnc = dncCol >= 0 && YES.test(String(row[dncCol] || '').trim());
    const lit = litCol >= 0 && YES.test(String(row[litCol] || '').trim());
    const scoreCol = pairedColumn(headers, idx, 'score', phoneCols);
    const sv = scoreCol >= 0 ? String(row[scoreCol] ?? '').trim() : '';
    const score = /^\d+(\.\d+)?$/.test(sv) ? Number(sv) : null;
    for (const raw of String(row[idx] || '').split(/[;|\n]/).map((x) => x.trim()).filter(Boolean)) {
      items.push({ raw, dnc, lit, score, nonMobile: typeCol >= 0 && type.trim() !== '' && !MOBILE.test(type), mobile: MOBILE.test(type) || (typeCol < 0 && MOBILE.test(headers[idx])), order: items.length });
    }
  });
  let skippedDnc = 0, skippedLitigator = 0, skippedNonMobile = 0, skippedLowScore = 0;
  const kept = items.filter((x) => {
    if (skipDnc && x.dnc) { skippedDnc++; return false; }
    if (skipLitigator && x.lit) { skippedLitigator++; return false; }
    if (mobileOnly && x.nonMobile) { skippedNonMobile++; return false; }
    if (minScore > 0 && x.score !== null && x.score < minScore) { skippedLowScore++; return false; }
    return true;
  });
  if (mobileFirst) kept.sort((a, b) => Number(b.mobile) - Number(a.mobile) || a.order - b.order);
  return { phones: kept.map((x) => x.raw), scores: kept.map((x) => x.score), skippedDnc, skippedLitigator, skippedNonMobile, skippedLowScore };
}

/* ---------- names: people and companies ---------- */
const COMPANY_WORD = /\b(llc|l\.l\.c\.?|inc\.?|incorporated|corp\.?|corporation|company|ltd\.?|limited|lp|l\.p\.|llp|pllc|trust|trustee|holdings?|properties|property|investments?|investors?|capital|realty|real estate|homes|group|partners|partnership|enterprises?|ventures?|associates|fund|bank|development|developers|builders|construction|rentals?|acquisitions?|equity|management|solutions|services|buyers|ventures)\b/i;
/** Does this text read like a business name (LLC, Trust, Properties...)? */
export const looksLikeCompany = (name) => COMPANY_WORD.test(String(name || ''));

const SMALL = new Set(['and', 'of', 'the', 'at', 'for', 'on']);
const KEEP_UPPER = /^(llc|lp|llp|pllc|usa|nc|sc|va|fl|ga|tx|ii|iii|iv|rei|reo|l\.l\.c\.?)$/i;
/** ALL CAPS becomes Title Case ("JOHN SMITH" -> "John Smith", "ACME HOLDINGS LLC" -> "Acme Holdings LLC"). Mixed case is left as typed. */
export function tidyName(v, company = false) {
  const t = String(v || '').replace(/\s+/g, ' ').trim();
  if (!t || t !== t.toUpperCase() || !/[A-Z]{2}/.test(t)) return t;
  return t.toLowerCase().split(' ').map((w, i) => {
    if (company && KEEP_UPPER.test(w)) return w.toUpperCase();
    if (company && i > 0 && SMALL.has(w)) return w;
    return w.replace(/(^|[-'])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/^Mc([a-z])/, (m, c) => 'Mc' + c.toUpperCase());
  }).join(' ');
}
/** One name cell -> { first_name, last_name, company }. A business name goes in company; a person's name is split at the first space. */
export function splitName(full) {
  const t = String(full || '').replace(/\s+/g, ' ').trim();
  if (!t) return { first_name: '', last_name: '', company: '' };
  if (looksLikeCompany(t)) return { first_name: '', last_name: '', company: tidyName(t, true) };
  const clean = tidyName(t).replace(/,\s*$/, '');
  if (clean.includes(',')) { const [last, ...rest] = clean.split(','); return { first_name: rest.join(' ').trim().split(' ')[0] || '', last_name: last.trim(), company: '' }; } // "Smith, John"
  const parts = clean.split(' ');
  return { first_name: parts.shift() || '', last_name: parts.join(' '), company: '' };
}

/* ---------- a whole file -> the people to import ---------- */
/** Phone columns grouped by what comes before the "phone" word in their header ("Contact1", "Contact2"...), with that group's name and email columns. */
export function contactGroups(headers, phoneCols) {
  const norm = headers.map((h) => String(h).toLowerCase().replace(/[^a-z0-9]+/g, ''));
  const byPrefix = new Map();
  for (const i of phoneCols) {
    const m = norm[i].match(/^(.*?)(phone|mobile|cell|tel|wireless|landline)/);
    const prefix = m ? m[1] : '';
    if (!byPrefix.has(prefix)) byPrefix.set(prefix, []);
    byPrefix.get(prefix).push(i);
  }
  return [...byPrefix.entries()].map(([prefix, cols]) => ({
    prefix, phoneCols: cols,
    nameCol: prefix ? norm.findIndex((h) => h === prefix + 'name' || h === prefix + 'fullname') : -1,
    emailCols: prefix ? norm.map((h, i) => (h.startsWith(prefix + 'email') ? i : -1)).filter((i) => i >= 0) : [],
  }));
}

const BUY_FIELDS = ['buy_address', 'buy_city', 'buy_state', 'buy_county', 'buy_price', 'buy_type', 'buy_date'];
/**
 * Turns the parsed CSV (header row first) into the people to import.
 * mapping: column numbers for first_name, last_name, name, email, company, tags, buy_*, and phones (array).
 * Files with groups like Contact1Name + Contact1Phone_1... give one person per group that has a usable number (a row with two owners gives two people).
 * Returns { people, stats }. A person: { first_name, last_name, company, email, tags, phones[], buy_* }.
 */
export function buildPeople(parsed, mapping, { skipDnc = true, skipLitigator = true, mobileFirst = true, mobileOnly = false, minScore = 0, perNumber = false } = {}) {
  const headers = parsed[0];
  const stats = { rows: parsed.length - 1, people: 0, skippedDnc: 0, skippedLitigator: 0, skippedNonMobile: 0, skippedLowScore: 0, noNumber: 0, companies: 0 };
  const groups = contactGroups(headers, mapping.phones || []);
  const named = groups.some((g) => g.nameCol >= 0);
  const people = [];
  const opts = { skipDnc, skipLitigator, mobileFirst, mobileOnly, minScore };
  for (const r of parsed.slice(1)) {
    const cell = (f) => (mapping[f] != null ? String(r[mapping[f]] ?? '').trim() : '');
    const rowFirst = cell('first_name'), rowLast = cell('last_name');
    const rowCompany = cell('company');
    const buy = {};
    for (const f of BUY_FIELDS) buy[f] = cell(f);
    let usedAny = false;
    const useGroups = named ? groups.filter((g) => g.nameCol >= 0 || g === groups[0]) : [{ prefix: '', phoneCols: mapping.phones || [], nameCol: -1, emailCols: [] }];
    useGroups.forEach((g, gi) => {
      let who;
      const groupName = g.nameCol >= 0 ? String(r[g.nameCol] ?? '').trim() : '';
      if (groupName) who = splitName(groupName);
      else if (gi === 0 || !named) {
        if (rowFirst || rowLast) {
          // a business typed into the first/last name columns belongs in company
          const joined = [rowFirst, rowLast].filter(Boolean).join(' ');
          who = looksLikeCompany(joined) ? { first_name: '', last_name: '', company: tidyName(joined, true) } : { first_name: tidyName(rowFirst), last_name: tidyName(rowLast), company: '' };
        } else who = splitName(cell('name'));
      } else who = { first_name: '', last_name: '', company: '' };
      const { phones, scores, skippedDnc, skippedLitigator, skippedNonMobile, skippedLowScore } = extractPhones(r, headers, g.phoneCols, opts);
      stats.skippedDnc += skippedDnc; stats.skippedLitigator += skippedLitigator; stats.skippedNonMobile += skippedNonMobile; stats.skippedLowScore += skippedLowScore;
      if (!phones.length) return;
      usedAny = true;
      const email = g.emailCols.map((i) => String(r[i] ?? '').trim()).find(Boolean) || (gi === 0 || !named ? cell('email') : '');
      const company = who.company || (rowCompany ? tidyName(rowCompany, true) : '');
      if (who.company) stats.companies++;
      const base = { first_name: who.first_name, last_name: who.last_name, company, email, tags: cell('tags'), ...buy };
      if (perNumber) phones.forEach((p, k) => { people.push({ ...base, phones: [p], phone_score: scores[k] }); });
      else people.push({ ...base, phones, phone_score: scores[0] });
    });
    if (!usedAny) stats.noNumber++;
  }
  stats.people = people.length;
  return { people, stats };
}
