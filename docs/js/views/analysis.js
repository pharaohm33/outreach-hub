// Deal Analysis (rule H71): every live deal, best first, with its comps, listing date and notes. Everything here is for you only.
import { get, post, put, del } from '../api.js';
import { rankDeals, mineOf, compsOf, compStats, worth, listing, money, shortDate, isLand, researchOf, researchedAt, people, askShares, picked, driveLimit } from '../dispo.js';
import { sizeDiff } from '../comprule.js';
import { $, $$, esc, toast } from '../util.js';

let root, st, timer;

const KINDS = ['sold', 'active', 'pending', 'built'];
const KIND_NAMES = { market: 'City sizes, flood and neighbourhood', comps: 'Comps (checked)', rehab: 'Repairs', rent: 'Rent', risks: 'Risks' };
const WHO = { you: 'You', research: 'Research', buyers: 'Buyers', earlier: 'Written before' };
const BADGE = { Strong: 'green', Possible: 'blue', Weak: 's-negotiation', 'Long shot': 'red', Gone: 'red', 'Not promoting': '', 'Needs numbers': '' };

async function load(fresh) {
  const [deals, more] = await Promise.all([get('/deals'), get(fresh ? '/dispo?fresh=1' : '/dispo')]);
  st.pulls = more.comps || {};
  st.campaigns = more.campaigns || [];
  st.kpis = more.kpis || {};
  st.followups = more.followups || {};
  st.log = more.log || {};
  st.job = more.job || null;
  st.macBusy = !!more.busy;
  st.running = more.running || null;
  st.panel = !!more.panel;
  st.ranked = rankDeals(deals, st.pulls, Date.now(), st.kpis);
  st.loadedAt = Date.now();
  st.countedAt = more.kpis_at || st.loadedAt;
  render();
  snapshot().catch(() => {});
}

/** H78: when new research is in, the score of that day goes into the deal's history, so it can be checked later against what buyers did. */
async function snapshot() {
  for (const r of st.ranked) {
    const res = researchOf(r.deal), at = researchedAt(r.deal);
    if (!at || at <= (res.score?.at || 0) || r.gone) continue;
    const score = { score: r.auto, paper: r.paper, value: r.value, price: r.price };
    const changed = res.score?.score !== r.auto || res.score?.paper !== r.paper;
    await post(`/deals/${r.deal.id}/research`, { score, log: changed ? `Score ${r.auto} of 100 (${r.paper} before buyer replies). Value ${money(r.value) || 'unknown'}, asking ${money(r.price) || 'unknown'}.` : '' });
    r.deal.research = JSON.stringify({ ...res, score: { ...score, at: Date.now() }, first_score: res.first_score || { ...score, at: Date.now() } });
  }
}

/** A native bar. Without a count it just moves, to show something is going on. */
const bar = (done, total) => `<progress aria-label="Research progress" style="display:block;width:100%;margin-top:6px"${total ? ` value="${done}" max="${total}"` : ''}></progress>`;

/** Where the research you asked for stands. */
function jobLine() {
  const j = st.job, r = st.running;
  const other = r ? `<div style="margin-top:6px">Research already running on your Mac: <strong>${r.done} of ${r.total}</strong> deals done.${bar(r.done, r.total)}</div>` : '';
  if (j?.status === 'queued') {
    const why = !st.panel ? 'Waiting: open the browser agent panel on your Mac (./run.sh ui). It gives up after 2 hours.' : st.macBusy ? 'Lined up: your Mac is busy with another run and starts this one when that is done.' : 'Lined up: your Mac picks it up within a minute.';
    return `${why} <button class="btn sm" data-act="rs-cancel">Cancel</button>${other || bar()}`;
  }
  if (j?.status === 'taken') {
    const done = parseInt(j.note, 10) || 0;
    return `Researching: <strong>${done} of ${j.deals}</strong> deal${j.deals === 1 ? '' : 's'} done. This page updates by itself every half minute.${bar(done, j.deals)}`;
  }
  if (other) return other;
  if (!j) return st.panel ? 'Your Mac’s agent panel is checking in.' : 'Open the browser agent panel on your Mac (./run.sh ui) so research can run.';
  return `Last research (${shortDate(j.created_at)}): ${esc(j.note || j.status)}`;
}

/** Does the order hold up? The score before any buyer replied, beside what buyers then did. */
function holdsUp() {
  const rows = st.ranked.map((r) => ({ r, first: researchOf(r.deal).first_score, k: st.kpis[r.deal.id] })).filter((x) => x.first && x.k?.texted >= 30).sort((a, b) => b.first.paper - a.first.paper);
  if (rows.length < 2) return 'Not enough yet: it needs at least two deals that were researched and then texted to 30 or more buyers.';
  return `If the order works, interest should fall as you read down. With only a few deals, treat it as a hint.<br>${rows.map((x) => `${esc(x.r.deal.name)}: score ${x.first.paper} on ${shortDate(x.first.at)} &rarr; ${(100 * x.k.interested / x.k.texted).toFixed(1)} interested per 100 texted`).join('<br>')}`;
}

function researchLines(r) {
  const res = researchOf(r.deal), m = res.market || {}, pull = r.pull?.record?.check;
  if (!researchedAt(r.deal)) return '';
  const place = m.population ? [`📍 ${esc(r.deal.city)}: ${people(m.population)} people`, ...(m.nearby || []).map((p) => `${esc(p.name)}${p.state ? ', ' + esc(p.state) : ''} ${people(p.population)} (${p.miles} mi${p.minutes ? `, ${p.minutes} min` : ' straight line'})`)].join(' &middot; ') : '';
  const n = m.neighborhood;
  const bits = [m.flood && `Flood (FEMA): ${esc(m.flood.at_point)}${m.flood.nearby && m.flood.nearby !== m.flood.at_point ? `, ${esc(m.flood.nearby)} within 200 ft` : ''}`,
    n && (n.home_value || n.rent) && `Neighbourhood (Census): ${[n.home_value && `home ${money(n.home_value)}`, n.rent && `rent ${money(n.rent)}`, n.vacant_pct !== null && n.vacant_pct !== undefined && `${Math.round(n.vacant_pct)}% vacant`].filter(Boolean).join(', ')}`,
    pull && `Comps confidence ${pull.grade}: ${pull.on_map} sold found on the map`,
    res.rent && `Rent ${money(res.rent.low)} to ${money(res.rent.high)} (AI)`,
    res.rehab && `Repairs ${money(res.rehab.low)} to ${money(res.rehab.high)} (${res.rehab.photos ? `${res.rehab.photos} photos, ${esc(res.rehab.seen || 'view not said')}: ${esc(res.rehab.why || '')}` : res.rehab.guess ? 'rough guess per sq ft' : 'AI, no photos'})${String(res.rehab.why || '').startsWith('CHECK') ? ` <strong>${esc(res.rehab.why)}</strong>` : ''}`,
    res.risks && `Risk ${esc(res.risks.level)}: ${esc(res.risks.text)} (AI)`].filter(Boolean);
  return `${place ? `<div class="small" style="margin-top:4px">${place}</div>` : ''}${bits.length ? `<div class="small" style="margin-top:2px">🔎 ${bits.join(' &middot; ')} <span class="muted">(researched ${shortDate(researchedAt(r.deal))})</span></div>` : ''}`;
}

function history(d) {
  const rows = st.log[d.id] || [];
  return `<div data-history><h3 style="margin:14px 0 6px">History <span class="muted small">dated; what you save in the notes boxes lands here by itself</span></h3>
    <div class="row" style="gap:8px;margin-bottom:8px"><input data-newnote aria-label="Add a dated note" placeholder="Add a dated note" style="flex:1;margin:0"><button class="btn sm" data-act="log-add">Add note</button></div>
    ${rows.length ? rows.map((x) => `<div class="small" style="border-top:1px solid var(--line);padding:6px 0;display:flex;gap:8px"><div style="flex:1;white-space:pre-line"><strong>${esc(shortDate(x.at))}</strong> <span class="muted">${esc(WHO[x.by] || x.by)}</span><br>${esc(x.text)}</div><button class="btn sm" data-act="log-del" data-log="${x.id}" aria-label="Remove this line">&times;</button></div>`).join('') : '<div class="small muted">Nothing yet.</div>'}</div>`;
}

const typedIn = (id) => !!root.querySelector(`.deal-row[data-id="${id}"][data-dirty]`);
/** H73: let DeepSeek bring each deal's buyer summary up to date, one deal at a time. The server decides whether there is anything new. */
async function summarize() {
  if (st.busy) return;
  st.busy = true;
  try {
    for (const r of st.ranked.filter((x) => !x.skip && !x.gone && st.kpis[x.deal.id]?.replied)) {
      if (!root.isConnected || !st.alive) return;
      if (typedIn(r.deal.id)) continue;
      const out = await post(`/deals/${r.deal.id}/feedback`);
      if (out.changed && !typedIn(r.deal.id)) { r.deal.analysis = out.analysis; render(); }
    }
  } catch { /* the summary is a bonus: the screen works without it */ } finally { st.busy = false; }
}

/** The numbers across every live deal, and when they were read. */
function totals() {
  const k = st.ranked.map((r) => st.kpis[r.deal.id]).filter(Boolean), sum = (f) => k.reduce((n, x) => n + (x[f] || 0), 0);
  const held = k.filter((x) => x.campaign === 'paused').reduce((n, x) => n + x.texts_waiting, 0);
  const box = (label, value) => `<div class="card" style="padding:10px"><div style="font-size:20px;font-weight:700">${value}</div><div class="small muted">${label}</div></div>`;
  return `<div class="grid cols-4" style="margin-bottom:6px">${box('texted', sum('texted').toLocaleString('en-US'))}${box('replied', `${sum('replied').toLocaleString('en-US')} <span class="small muted">+${sum('replied_24h')} today</span>`)}${box('interested', `${sum('interested')} <span class="small muted">${sum('hot_walkthrough_or_offer')} ⭐</span>`)}${box('texts waiting', `${(sum('texts_waiting') - held).toLocaleString('en-US')}${held ? ` <span class="small muted">+${held.toLocaleString('en-US')} held, paused</span>` : ''}`)}</div>
    <div class="small muted" style="margin-bottom:12px">Counted at ${new Date(st.countedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}. It updates itself when a new text comes in, at most every 5 minutes; Refresh counts again now. Spent on texts to these deals: about $${sum('cost').toFixed(2)}.</div>`;
}

function kpiLine(r) {
  const k = st.kpis[r.deal.id];
  if (!k) return '';
  if (!k.texted) return `<div class="small" style="margin-top:4px">${k.buyers} buyer${k.buyers === 1 ? '' : 's'}, none texted yet &middot; campaign ${k.campaign}</div>`;
  return `<div class="small" style="margin-top:4px">Texted <strong>${k.texted}</strong> of ${k.buyers} &middot; replied <strong>${k.replied}</strong> (${k.reply_pct}%, ${k.replied_24h} today) &middot; interested <strong>${k.interested}</strong> &middot; ⭐ ${k.hot_walkthrough_or_offer} &middot; passed ${k.passed} &middot; opted out ${k.opted_out} &middot; failed ${k.failed_pct}% &middot; ${k.campaign === 'paused' ? 'held' : 'waiting'} ${k.texts_waiting} &middot; $${k.cost.toFixed(2)} &middot; day ${k.days_running} &middot; campaign ${k.campaign}</div>`;
}

/** Not promoting a deal only moves it down this list. If texts would still go out for it, say so and offer to switch them off. */
function stillSending(r) {
  const k = st.kpis[r.deal.id], f = st.followups[r.deal.id] || {};
  if (!r.skip) return '';
  const fu = f.mode && f.mode !== 'off' && f.waiting;
  if (!k?.texts_waiting && !fu) return '';
  return `<div class="alert" style="margin-top:6px">Texts can still go out for this deal: ${[k?.texts_waiting ? (k.campaign === 'paused' ? `${k.texts_waiting} held in a paused campaign, which would go if you press Resume (<a href="#/campaigns">Cancel it</a> to drop them)` : `${k.texts_waiting} waiting in a campaign (<a href="#/campaigns">pause it</a>)`) : '', fu ? `follow-ups ${f.mode === 'auto' ? 'sending by themselves' : 'that ask for your OK first'} for ${f.waiting} buyer${f.waiting === 1 ? '' : 's'} <button class="btn sm" data-act="fu-off">Turn follow-ups off</button>` : ''].filter(Boolean).join(' and ')}.</div>`;
}

function compRow(c, i, p) {
  const diff = p ? sizeDiff(c.kind === 'built' ? {} : c, p.size, p.kind) : null;
  const f = (name, value, width, extra = '') => `<input data-c="${name}" aria-label="${name}" value="${esc(value ?? '')}" style="width:${width};margin:0" ${extra}>`;
  const ppsf = c.sqft && c.price ? '$' + Math.round(c.price / c.sqft) : '', ppa = c.acres && c.price ? money(c.price / c.acres) : '';
  return `<tr data-i="${i}">
    <td><input type="checkbox" data-c="counted" aria-label="Count this comp" ${c.excluded ? '' : 'checked'}></td>
    <td><select data-c="kind" aria-label="kind" style="width:92px;margin:0">${KINDS.map((k) => `<option ${k === c.kind ? 'selected' : ''}>${k}</option>`).join('')}</select></td>
    <td>${f('address', c.address, '230px')}</td>
    <td>${f('price', c.price || '', '95px', 'inputmode="numeric"')}</td>
    <td>${f('when', c.date_sold || c.days_on_market, '105px')}</td>
    <td>${f('beds', c.beds, '45px', 'inputmode="decimal"')}</td>
    <td>${f('baths', c.baths, '45px', 'inputmode="decimal"')}</td>
    <td>${f('sqft', c.sqft || '', '75px', 'inputmode="numeric"')}</td>
    <td>${f('acres', c.acres || '', '65px', 'inputmode="decimal"')}</td>
    <td class="small" style="white-space:nowrap">${diff === null ? '' : (diff > 0 ? '+' : '') + diff + '%'}</td>
    <td>${f('distance_mi', c.distance_mi || '', '60px', 'inputmode="decimal"')}</td>
    <td class="small muted" style="white-space:nowrap">${[ppsf && ppsf + '/sqft', ppa && ppa + '/ac'].filter(Boolean).join('<br>')}</td>
    <td>${f('note', c.note, '150px')}</td>
    <td><button class="btn sm" data-act="comp-del" aria-label="Delete this comp">&times;</button></td></tr>`;
}

function detail(r) {
  const d = r.deal, mine = mineOf(d), comps = compsOf(d, r.pull), s = compStats(comps), land = isLand(d), pull = r.pull;
  const src = { ...d, analysis: '' }, srcWorth = worth(src, pull), srcListed = listing(src);
  const box = (key, label, hint, type = 'text') => `<label>${label}${hint ? ` <small>${esc(hint)}</small>` : ''}<input data-k="${key}" type="${type}" value="${esc(mine[key] ?? '')}" ${type === 'text' ? 'inputmode="numeric"' : ''}></label>`;
  const cas = st.campaigns.filter((c) => c.deal_id === d.id);
  const newer = mine.comps && pull && mine.comps_from && pull.pulled_at > mine.comps_from;
  return `<div style="margin-top:12px;border-top:1px solid var(--line);padding-top:12px">
    <div class="small" style="margin-bottom:8px">${r.why.map(esc).join('<br>')}${r.yours ? `<br><strong>You set the score to ${r.score}</strong> (worked out: ${r.auto}).` : ''}</div>
    <label>Notes <small>Only you see these. DeepSeek adds a buyer summary here; change or delete anything.</small><textarea data-k="note" rows="8">${esc(mine.note || '')}</textarea></label>
    <div class="row" style="gap:8px;margin-bottom:12px;flex-wrap:wrap"><label class="inline small" style="margin:0"><input type="checkbox" data-k="skip" ${mine.skip ? 'checked' : ''}> I am not promoting this one</label><span class="spacer"></span><button class="btn sm" data-act="summary">Update buyer summary</button><button class="btn sm primary" data-act="save">Save</button></div>
    <h3 style="margin:0 0 6px">Your numbers <span class="muted small">leave a box empty to use the source</span></h3>
    <div class="field-row">${box('price', 'Asking price', d.price ? `Source: ${money(d.price)}` : '')}${box('value', land ? 'Land value' : 'After-repair value (ARV)', srcWorth.value ? `Without your edit: ${money(srcWorth.value)} (${srcWorth.from})${d.arv && !land ? `. Poster says ${money(d.arv)}` : ''}` : '')}${box('rehab', 'Rehab', d.rehab ? `Source: ${money(d.rehab)}` : '')}</div>
    <div class="field-row">${box('listed_on', 'Listed on', srcListed.at ? `Source: ${shortDate(srcListed.at)}` : '', 'date')}${box('closes_on', 'Closing / offer date', d.offer_deadline ? `Source: ${d.offer_deadline}` : '', 'date')}${box('score', 'My score, 0 to 100', `Worked out: ${r.auto}`)}</div>
    <div class="small muted" style="margin-bottom:8px">${esc(r.listed.how)}</div>
    ${researchOf(d).rehab && !land ? `<div style="margin-bottom:8px"><button class="btn sm" data-act="use-rehab" data-value="${Math.round((researchOf(d).rehab.low + researchOf(d).rehab.high) / 2)}">Use the researched repairs (${money(Math.round((researchOf(d).rehab.low + researchOf(d).rehab.high) / 2))})</button></div>` : ''}
    <h3 style="margin:12px 0 4px">Property facts <span class="muted small">correct them once; research uses yours</span></h3>
    <div class="field-row">${(land ? ['acres'] : ['beds', 'baths', 'sqft', 'year']).map((k) => `<label>${k === 'sqft' ? 'Square feet' : k === 'year' ? 'Year built' : k[0].toUpperCase() + k.slice(1)}<input data-f="${k}" inputmode="decimal" value="${esc(mine.facts?.[k] ?? '')}" placeholder="${esc(researchOf(d).facts?.[k] ?? '')}"></label>`).join('')}<label>Condition<input data-f="condition" value="${esc(mine.facts?.condition ?? '')}"></label><label>Flood, your own check<select data-f="flood">${[['', 'Use the FEMA lookup'], ['low', 'Low'], ['medium', 'Medium: part of the lot'], ['high', 'High: the building is in it']].map(([v, t]) => `<option value="${v}" ${(mine.facts?.flood || '') === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>
    <h3 style="margin:12px 0 4px">Comps</h3>
    <div class="small muted" style="margin-bottom:6px">${pull ? `Pulled ${esc(pull.pulled_at.slice(0, 10))} by ${pull.engine === 'google' ? 'Google AI' : 'DeepSeek'} (AI research: check a comp before you rely on it).` : 'No comps pulled for this deal yet. You can add your own below.'}
      ${mine.comps ? ' <strong>This is your edited list.</strong>' : ''}${newer ? ' <strong>A newer pull is in.</strong>' : ''}
      ${comps.length ? `<br>${s.sold} sold${s.price ? `, middle price ${money(s.price)} (${money(s.low)} to ${money(s.high)})` : ''}${s.ppsf ? `, $${Math.round(s.ppsf)}/sqft` : ''}${s.ppa && land ? `, ${money(s.ppa)}/acre` : ''} &middot; ${s.active} active or pending` : ''}</div>
    <div style="overflow-x:auto"><table class="comps"><thead><tr><th>Count</th><th>Kind</th><th>Address</th><th>Price</th><th>Sold date / days on market</th><th>Beds</th><th>Baths</th><th>Sqft</th><th>Acres</th><th>Size vs yours</th><th>Miles</th><th></th><th>Note</th><th></th></tr></thead>
      <tbody>${comps.map((c, i) => compRow(c, i, picked(d, pull))).join('')}</tbody></table></div>
    <div class="row" style="gap:8px;margin-top:8px;flex-wrap:wrap"><button class="btn sm" data-act="comp-add">Add a comp</button>${mine.comps && pull ? '<button class="btn sm" data-act="comp-reset">Use the pulled comps again</button>' : ''}<span class="spacer"></span><a class="btn sm" href="#/deals?d=${d.id}">Open the deal</a><button class="btn sm primary" data-act="save">Save</button></div>
    ${history(d)}
    <h3 style="margin:14px 0 6px">Campaign notes</h3>
    ${cas.length ? cas.map((c) => `<label>${esc(c.name)} <small>${esc(c.status)}</small><textarea data-ca="${c.id}" rows="2" placeholder="Internal notes on this campaign">${esc(c.notes || '')}</textarea></label><button class="btn sm" data-act="note-save" data-ca="${c.id}" style="margin-bottom:10px">Save note</button>`).join('') : '<div class="small muted">No campaign for this deal yet.</div>'}
  </div>`;
}

function shares(r) {
  const a = askShares(r.deal, r.pull);
  const part = (pct, of, v) => (pct === null ? '' : `<strong>${pct}%</strong> of ${of} (${money(v)})`);
  const list = [part(a.pctAsIs, a.asIsFrom, a.asIs), part(a.pctArv, a.land ? 'ARV, a finished new home' : 'ARV', a.arv), a.posted !== a.arv ? part(a.pctPosted, 'the poster’s ARV', a.posted) : ''].filter(Boolean);
  return list.length ? `<div class="small" style="margin-top:2px">Asking is ${list.join(' &middot; ')}${a.unsure ? ' <span class="muted">(value not confirmed)</span>' : ''}</div>` : '';
}

/** H84: who to look for, by distance. */
function drive(r) {
  if (r.gone || r.skip) return '';
  const v = driveLimit(r.deal, r.pull);
  return `<div class="small" style="margin-top:2px">🚗 ${v.minutes ? `Look for buyers within <strong>${v.minutes} min</strong> (about ${v.miles} mi)` : '<strong>Hold this one</strong>'}: ${esc(v.why)}</div>`;
}

/** The nearest sales that make the value, then the wider range, with how far and how close in size they are. */
function tiers(r) {
  const p = picked(r.deal, r.pull);
  if (!p) return '';
  const signed = (x) => (x > 0 ? '+' : '') + x + '%';
  const head = (t, what, size, kind) => {
    const sizes = t.comps.map((c) => sizeDiff(c, size, kind)).filter((x) => x !== null);
    return `${t.n} ${what}${t.avgMiles === null ? '' : `, average ${t.avgMiles} mi`}${sizes.length ? `, size ${signed(Math.min(...sizes))} to ${signed(Math.max(...sizes))} vs yours` : ''}`;
  };
  const line = (label, m, what, size = p.size, kind = p.kind) => (!m?.near.n ? '' : `<div>${label}, nearest ${head(m.near, what, size, kind)}: <strong>${money(m.near.value)}</strong> (${money(m.near.low)} to ${money(m.near.high)})</div>${
    m.wide.n > m.near.n ? `<div class="muted">Wider, ${head(m.wide, what, size, kind)}: middle ${money(m.wide.value)}, highest ${money(m.wide.high)}</div>` : ''}`);
  const out = line(p.kind === 'lot' ? 'Land as is' : 'ARV', p.main, 'sales') + line('As is', p.asIs, 'sales') + (p.built?.near.n >= 2 ? line('With a new home', p.built, 'new homes', p.homeSize, 'home') : '');
  // H82: houses (1-4 units) only compare the same beds and baths, or 1 more when none are the same
  const rooms = p.kind !== 'home' ? '' : !p.main.near.n ? '<div><strong>No sale with your beds and baths (or 1 more of each) at a similar size</strong>, so the comps give no value.</div>' : p.main.more ? '<div class="muted">No sale has your beds and baths: using homes with 1 more.</div>' : '';
  return out || rooms ? `<div class="small" style="margin-top:4px">${rooms}${out}</div>` : '';
}

function card(r, i) {
  const d = r.deal, open = st.open.has(d.id), comps = compsOf(d, r.pull), mine = mineOf(d);
  return `<div class="card deal-row" data-id="${d.id}" style="margin-bottom:12px">
    <div class="row" style="gap:8px;flex-wrap:wrap"><input type="checkbox" data-pick="${d.id}" aria-label="Pick ${esc(d.name)} for research" ${st.picked.has(d.id) ? 'checked' : ''} style="width:auto"><strong><span class="rank">#${i + 1}</span> ${esc(d.name)}</strong><span class="badge ${BADGE[r.label]}">${esc(r.label)}${r.skip || r.gone ? '' : ` &middot; ${r.score}${r.yours ? ' (yours)' : ''}`}</span><span class="spacer"></span>
      <button class="btn sm" data-act="toggle" aria-expanded="${open}">${open ? 'Close' : 'Numbers, comps and notes'}</button></div>
    <div class="small" style="margin-top:6px">Ask <strong>${money(r.price) || '?'}</strong> &middot; Worth <strong>${money(r.value) || '?'}</strong>${r.from ? ` <span class="muted">(${r.over ? `seller’s, lower than comps ${money(r.over)}` : esc(r.from)})</span>` : ''}${r.rehab ? ` &middot; Rehab ${money(r.rehab)}` : ''}${r.room !== null ? ` &middot; Room <strong>${Math.round(r.room * 100)}%</strong>` : ''}</div>
    ${shares(r)}
    ${drive(r)}
    ${tiers(r)}
    <div class="small muted" style="margin-top:2px">${r.listed.days === null ? 'Listing date unknown' : `Listed about ${shortDate(r.listed.at)} (${r.listed.days} day${r.listed.days === 1 ? '' : 's'})`} &middot; ${d.engaged || 0} interested, ${d.texted || 0} texted &middot; ${comps.length} comp${comps.length === 1 ? '' : 's'}${r.pull ? `, pulled ${esc(r.pull.pulled_at.slice(0, 10))}` : ''}${r.closes ? ` &middot; closes / offers ${esc(r.closes)}` : ''}</div>
    ${r.flags.length ? `<div class="small" style="margin-top:4px">⚠️ ${r.flags.map(esc).join(' &middot; ')}</div>` : ''}
    ${researchLines(r)}
    ${kpiLine(r)}
    ${stillSending(r)}
    ${mine.note && !open ? `<div class="small" style="margin-top:6px;white-space:pre-line;max-height:8.5em;overflow:hidden">📝 ${esc(mine.note)}</div>` : ''}
    ${open ? detail(r) : ''}</div>`;
}

function render() {
  // a card with something typed but not saved is kept as it is, so saving another deal never throws it away
  const typed = $$('.deal-row', root).filter((el) => el.dataset.dirty || el.querySelector('[data-newnote]')?.value);
  $('#rs-status', root).innerHTML = jobLine();
  $('#holds', root).innerHTML = holdsUp();
  $('#body', root).innerHTML = totals() + (st.ranked.length ? st.ranked.map(card).join('') : '<div class="card empty">No live deals.</div>');
  for (const el of typed) {
    const now = root.querySelector(`.deal-row[data-id="${el.dataset.id}"]`);
    if (now) { el.querySelector('.rank').textContent = now.querySelector('.rank').textContent; now.replaceWith(el); }
  }
}

/** The comp rows as they stand on screen, over the ones they came from (so fields that are not shown are kept). */
function readComps(el, from) {
  return $$('table.comps tbody tr', el).map((tr) => {
    const v = (n) => tr.querySelector(`[data-c="${n}"]`).value.trim(), old = from[Number(tr.dataset.i)] || {}, kind = v('kind');
    const when = v('when'), past = kind === 'sold' || kind === 'built';
    return { ...old, kind, address: v('address'), price: v('price'), date_sold: past ? when : '', days_on_market: past ? '' : when,
      beds: v('beds'), baths: v('baths'), sqft: v('sqft'), acres: v('acres'), distance_mi: v('distance_mi'), note: v('note'), excluded: !tr.querySelector('[data-c="counted"]').checked };
  }).filter((c) => c.address || c.price);
}

async function onClick(e) {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const el = b.closest('.deal-row'), id = Number(el?.dataset.id), r = st.ranked.find((x) => x.deal.id === id), act = b.dataset.act;
  try {
    if (act === 'toggle') {
      if (el.dataset.dirty && st.open.has(id)) return toast('Press Save first, so what you typed is kept.', 'error');
      if (!st.open.delete(id)) st.open.add(id);
      el.outerHTML = card(r, st.ranked.indexOf(r));
      return;
    }
    if (act === 'comp-add') {
      $('table.comps tbody', el).insertAdjacentHTML('beforeend', compRow({ kind: 'sold' }, -1));
      el.dataset.comps = el.dataset.dirty = 'changed';
      return;
    }
    if (act === 'comp-del') { b.closest('tr').remove(); el.dataset.comps = el.dataset.dirty = 'changed'; return; }
    if (act === 'comp-reset') { await put(`/deals/${id}/analysis`, { comps: null }); delete el.dataset.dirty; toast('Back to the pulled comps', 'success'); await load(); return; }
    if (act === 'summary') {
      if (el.dataset.dirty) return toast('Press Save first, so what you typed is kept.', 'error');
      b.disabled = true;
      const out = await post(`/deals/${id}/feedback`, { force: true });
      if (!out.changed) { b.disabled = false; return toast(out.why, 'error'); }
      toast('Summary updated', 'success');
      await load();
      return;
    }
    if (act === 'fu-off') {
      await put(`/deals/${id}/nudges`, { mode: 'off' });
      toast('Follow-ups are off for this deal', 'success');
      await load();
      return;
    }
    if (act === 'refresh') { await load(true); summarize(); return; }
    if (act === 'rs-go' || act === 'rs-all') {
      const deals = act === 'rs-all' ? st.ranked.filter((x) => !x.gone && !x.skip).map((x) => x.deal.id) : [...st.picked];
      const what = $$('[data-what]', root).filter((x) => x.checked).map((x) => x.value);
      if (!deals.length) return toast('Tick the box beside a deal first.', 'error');
      if (!what.length) return toast('Tick at least one thing to research.', 'error');
      const out = await post('/research', { deals, what, engine: $('#rs-engine', root).value, redo: $('#rs-redo', root).checked });
      toast(`Lined up ${out.deals} deal${out.deals === 1 ? '' : 's'}${out.panel ? '' : '. Open the agent panel on your Mac.'}`, 'success');
      await load();
      return;
    }
    if (act === 'rs-cancel') { await del('/research'); await load(); return; }
    if (act === 'use-rehab') {
      el.querySelector('[data-k="rehab"]').value = b.dataset.value;
      el.dataset.dirty = 'changed';
      toast('Filled in. Press Save to keep it.', 'success');
      return;
    }
    if (act === 'log-add' || act === 'log-del') {
      if (act === 'log-add') {
        const text = el.querySelector('[data-newnote]').value.trim();
        if (!text) return toast('Write the note first.', 'error');
        await post(`/deals/${id}/log`, { text });
      } else {
        if (!window.confirm('Remove this line from the history?')) return;
        await del(`/deals/${id}/log/${b.dataset.log}`);
      }
      // only the history is redrawn, so anything typed elsewhere on the card stays
      st.log = (await get('/dispo')).log || {};
      const box = document.createElement('div');
      box.innerHTML = card(r, st.ranked.indexOf(r));
      el.querySelector('[data-history]').replaceWith(box.querySelector('[data-history]'));
      return;
    }
    if (act === 'note-save') {
      await put(`/campaigns/${b.dataset.ca}/notes`, { notes: el.querySelector(`textarea[data-ca="${b.dataset.ca}"]`).value });
      const ca = st.campaigns.find((c) => c.id === Number(b.dataset.ca));
      if (ca) ca.notes = el.querySelector(`textarea[data-ca="${b.dataset.ca}"]`).value;
      toast('Note saved', 'success');
      return;
    }
    if (act === 'save') {
      const changed = (x) => (x.type === 'checkbox' ? x.checked !== x.defaultChecked : x.value !== x.defaultValue);
      const body = Object.fromEntries($$('[data-k]', el).filter(changed).map((x) => [x.dataset.k, x.type === 'checkbox' ? x.checked : x.value.trim()]));
      if (el.dataset.comps === 'changed') { body.comps = readComps(el, compsOf(r.deal, r.pull)); body.comps_from = r.pull?.pulled_at || ''; }
      if ($$('[data-f]', el).some((x) => (x.tagName === 'SELECT' ? !x.selectedOptions[0].defaultSelected : x.value !== x.defaultValue))) body.facts = Object.fromEntries($$('[data-f]', el).map((x) => [x.dataset.f, x.value.trim()]));
      // campaign notes typed but not saved yet go along, so Save never throws them away
      for (const t of $$('textarea[data-ca]', el)) {
        const ca = st.campaigns.find((c) => c.id === Number(t.dataset.ca));
        if (ca && t.value !== (ca.notes || '')) await put(`/campaigns/${ca.id}/notes`, { notes: t.value });
      }
      await put(`/deals/${id}/analysis`, body);
      delete el.dataset.dirty;
      toast('Saved', 'success');
      await load();
    }
  } catch (err) { toast(err.message, 'error'); }
}

export default {
  async mount(r) {
    root = r;
    st = { ranked: [], pulls: {}, campaigns: [], kpis: {}, followups: {}, log: {}, job: null, panel: false, macBusy: false, running: null, picked: new Set(), open: new Set(), alive: true, seen: null };
    root.innerHTML = `<div class="page-head"><div><h1>Deal Analysis</h1><div class="sub">Live deals, best chance to close first. Only you see this.</div></div><button class="btn" data-act="refresh">Refresh</button></div>
      <details style="margin-bottom:12px"><summary class="small muted">How the order is worked out</summary><div class="small" style="margin-top:6px">Each deal gets a score out of 100.
        <br><strong>Price room, up to 60:</strong> how far price plus rehab sits under what it is worth. Full marks at 35% under (land: 40%). Half marks if the only value is the poster's ARV.
        <br><strong>Buyer interest, up to 30:</strong> 2 for each interested buyer (up to 20), plus up to 10 for the share who replied (full at 15%).
        <br><strong>Freshness, up to 10:</strong> listed 14 days or less gets 10, then 7, 4 and 1.
        <br><strong>Research adds or takes away</strong> (nothing when unknown): market size -6 to +8, landlord math -3 to +6, flood or other risk 0 to -15, many vacant homes -3.
        <br>65 and up is Strong, 45 Possible, 25 Weak, under 25 Long shot. A deal you tick as not promoting goes to the bottom. It is a guide, not a promise. Type your own score on a deal to move it.</div></details>
      <details style="margin-bottom:12px"><summary class="small muted">Does the ranking hold up?</summary><div class="small" id="holds" style="margin-top:6px"></div></details>
      <div class="card" style="margin-bottom:12px"><strong>Research deals</strong> <span class="small muted">Tick deals below, or research all of them. Government records first (Census, FEMA), then AI for comps, repairs, rent and risks. Nothing is sent to buyers and no price is changed.</span>
        <div class="row" style="gap:10px;flex-wrap:wrap;margin:8px 0">${Object.entries(KIND_NAMES).map(([k, v]) => `<label class="inline small" style="margin:0"><input type="checkbox" data-what value="${k}" checked> ${v}</label>`).join('')}</div>
        <div class="row" style="gap:8px;flex-wrap:wrap"><select id="rs-engine" aria-label="Who answers" style="width:auto;margin:0"><option value="auto">Agent panel setting (Claude plan if on, else paid DeepSeek)</option><option value="deepseek">DeepSeek only (a few cents a deal)</option></select>
          <label class="inline small" style="margin:0"><input type="checkbox" id="rs-redo"> Redo ones from the last 7 days</label><span class="spacer"></span><button class="btn sm" data-act="rs-go">Research ticked</button><button class="btn sm primary" data-act="rs-all">Research all live deals</button></div>
        <div class="small muted" id="rs-status" style="margin-top:8px"></div></div>
      <div id="body"><div class="card empty">Loading&hellip;</div></div>`;
    root.onclick = onClick;
    root.oninput = root.onchange = (e) => {
      const pick = e.target.closest('[data-pick]');
      if (pick) { st.picked[pick.checked ? 'add' : 'delete'](Number(pick.dataset.pick)); return; }
      const el = e.target.closest('.deal-row');
      if (!el || e.target.matches('[data-newnote]')) return;
      el.dataset.dirty = 'changed';
      if (e.target.matches('[data-c]')) el.dataset.comps = 'changed';
    };
    await load();
    summarize();
    // live: a tiny check every 30 seconds; the numbers are read again only when a new text is in, at most once a minute, and never while you are typing
    timer = setInterval(async () => {
      if (document.hidden || root.querySelector('input:focus, textarea:focus, select:focus')) return;
      // H77: while research is running the screen is read again every half minute
      if (st.running || (st.job && (st.job.status === 'queued' || st.job.status === 'taken'))) { await load().catch(() => {}); return; }
      const p = await get('/pulse').catch(() => null);
      if (!p || !st.alive) return;
      const fresh = st.seen !== null && p.msg_max !== st.seen;
      if (st.seen === null || (fresh && Date.now() - st.countedAt > 300000)) st.seen = p.msg_max;
      else return;
      if (fresh) { await load().catch(() => {}); summarize(); }
    }, 30000);
  },
  unmount() { clearInterval(timer); st.alive = false; root.onclick = root.oninput = root.onchange = null; },
};
