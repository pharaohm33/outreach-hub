// Helpers for CSV files that carry several phone numbers per person (skip-trace exports usually do:
// "Phone 1", "Phone 1 Type", "Phone 1 DNC", "Phone 2", ...). Pure functions, no DOM.

const PHONE_HEADER = /(phone|mobile|cell|telephone|wireless|landline|\btel\b)/i;
const NOT_A_NUMBER = /(type|\bdnc\b|do.?not.?call|dnd|carrier|line.?type|status|score|verified|valid|source|confidence|litigator|count|extension|\bext\b)/i;
const TYPE_HEADER = /(type|line)/i;
const DNC_HEADER = /(\bdnc\b|do.?not.?call|dnd)/i;
const YES = /^(y|yes|true|1|dnc|x|listed|on)\b/i;
const MOBILE = /(mobile|wireless|cell)/i;

/** The trailing number in a header ("Phone 2", "Phone 2 Type", "Phone Type 2" all give 2). */
const suffixOf = (h) => { const m = String(h).match(/(\d+)(?!.*\d)/); return m ? m[1] : ''; };

/** Indexes of the columns that look like phone numbers. */
export function detectPhoneColumns(headers) {
  return headers.map((h, i) => ({ h: String(h), i })).filter(({ h }) => PHONE_HEADER.test(h) && !NOT_A_NUMBER.test(h)).map(({ i }) => i);
}

/** The column that describes phone column `idx` (its type or its do-not-call flag), matched by the number in the header. */
function pairedColumn(headers, idx, kind, phoneCols) {
  const re = kind === 'dnc' ? DNC_HEADER : TYPE_HEADER;
  const sfx = suffixOf(headers[idx]);
  const found = headers.map((h, i) => ({ h: String(h), i }))
    .filter(({ h, i }) => !phoneCols.includes(i) && re.test(h) && (kind === 'dnc' || !DNC_HEADER.test(h)) && !/(email|mail|address)/i.test(h) && suffixOf(h) === sfx);
  return found.length ? found[0].i : -1;
}

/**
 * Numbers for one CSV row, best first.
 * - skipDnc: leave out numbers whose paired DNC column says yes
 * - mobileFirst: numbers typed mobile/wireless/cell go ahead of landlines (original order otherwise)
 * Returns { phones: [raw strings], skippedDnc: n }.
 */
export function extractPhones(row, headers, phoneCols, { skipDnc = true, mobileFirst = true } = {}) {
  const items = [];
  phoneCols.forEach((idx, order) => {
    const typeCol = pairedColumn(headers, idx, 'type', phoneCols), dncCol = pairedColumn(headers, idx, 'dnc', phoneCols);
    const type = typeCol >= 0 ? String(row[typeCol] || '') : '';
    const dnc = dncCol >= 0 && YES.test(String(row[dncCol] || '').trim());
    for (const raw of String(row[idx] || '').split(/[;|\n]/).map((x) => x.trim()).filter(Boolean)) {
      items.push({ raw, dnc, mobile: MOBILE.test(type) || (typeCol < 0 && MOBILE.test(headers[idx])), order: items.length });
    }
  });
  let skippedDnc = 0;
  const kept = items.filter((x) => { if (skipDnc && x.dnc) { skippedDnc++; return false; } return true; });
  if (mobileFirst) kept.sort((a, b) => Number(b.mobile) - Number(a.mobile) || a.order - b.order);
  return { phones: kept.map((x) => x.raw), skippedDnc };
}
