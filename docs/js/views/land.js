// Land Offers (rule H79): upload your Propwire / Redfin file, get sold comps, see your offers beside the asking price, then text the listing agent and make the written offer. Nothing is sent from this screen.
import { sizeDiff } from '../comprule.js';
import { get, post, put, del, workerUrl } from '../api.js';
import { $, $$, esc, toast } from '../util.js';
import { RULES, rulesOf, sortLots, lotsFromCsv, money, dataOf, TEXTS, FOLLOW_UP, fillText, replyTexts, loiLink, textScores, packetOf } from '../landmath.js';

let root, ctx, st, timer;
const SHOW = 40;
const BADGE = { 'Text now': 'b-finished', Close: 'b-running', 'Long shot': 'b-paused', 'Check the comps': 'b-paused', 'Needs comps': 'b-paused', 'Add asking price': 'b-paused', 'Too thin': 'b-cancelled', 'Skip: cheap and still unsold': 'b-cancelled' };
const STATUS = { new: 'Not texted yet', texted: 'Texted', send_offer: 'Wants the offer', offer_sent: 'Offer sent', countered: 'They countered', accepted: 'Accepted', passed: 'They passed', dead: 'Not pursuing' };
const RULE_LABELS = { first: 'First offer %', counter: 'Counter %', max: 'Max % (needs you)', resale: 'Builder pays %', hotResale: 'Builder pays %, hot market', closingFixed: 'Closing costs you pay $', closingPct: 'plus % of resale', minProfit: 'Smallest profit worth it $', deepDiscount: 'Skip rule: asking at or under %', staleDays: 'and days since price cut', emd: 'Earnest money $', ddDays: 'Due diligence days', expiryDays: 'Offer open, days', loiPhone: 'Phone on the offer', loiEmail: 'Email on the offer' };
const PULL_NOTE = `<ol class="small" style="margin:6px 0 10px;padding-left:18px">
  <li><strong>Pick where.</strong> Counties that permitted the most new single-family homes in 2025 (Census) and record sale prices publicly: Maricopa AZ, Lee FL, Wake NC, Manatee FL, Polk FL, Pinal AZ, Horry SC, Marion FL. Growth with cheaper lots: Lee, Marion, Horry.</li>
  <li><strong>In Propwire:</strong> search that county, lead type <strong>Vacant Land</strong> + <strong>MLS Active</strong> + <strong>High Equity</strong>, select 100 to 500, export to CSV.</li>
  <li><strong>Upload it below.</strong> Propwire’s file has no asking price, days listed or agent phone. Upload a Redfin “Download All” file of vacant land for the same area too and they are matched by address. Agent name and mobile come from the listing page.</li>
  <li><strong>If Propwire gives you any trouble,</strong> pull the list however you can (Redfin file, your own sheet with Address, City, State, Zip, Acres) and upload that. Everything after this works the same.</li></ol>`;

async function load() {
  const d = await get('/land');
  if (!st.alive) return;
  Object.assign(st, { leads: d.leads, rules: d.rules, job: d.job, panel: d.panel });
  render();
}

function jobLine() {
  const j = st.job;
  if (!j) return st.panel ? 'Your Mac’s agent panel is checking in.' : 'Open the browser agent panel on your Mac (./run.sh ui) so comps can run.';
  if (j.status === 'queued') return `${st.panel ? 'Lined up: your Mac picks it up within a minute.' : 'Waiting: open the agent panel on your Mac. It gives up after 2 hours.'} <button class="btn sm" data-act="cancel-comps">Cancel</button>`;
  if (j.status === 'taken') return `Getting comps for ${j.lots} lot${j.lots === 1 ? '' : 's'}${j.note ? ` (${esc(j.note)})` : ''}. This page updates by itself.`;
  return `Last run: ${esc(j.note || j.status)}`;
}

const pct = (x) => (x === null ? '' : `${Math.abs(Math.round(x * 100))}% ${x >= 0 ? 'above' : 'under'}`);

function detail({ lead: l, a }) {
  const d = dataOf(l), field = (k, label, extra = '') => `<label>${label}<input data-k="${k}" value="${esc(l[k] ?? '')}" ${extra}></label>`;
  const log = (() => { try { return JSON.parse(l.log || '[]'); } catch { return []; } })();
  return `<div style="border-top:1px solid var(--line);margin-top:10px;padding-top:10px">
    ${a.flags.map((f) => `<div class="small">⚠️ ${esc(f)}</div>`).join('')}
    ${a.why.length ? `<div class="small muted" style="margin:4px 0">${a.why.map(esc).join(' · ')}${d.model?.post_value ? ` · AI says a finished home here is worth about ${money(d.model.post_value)}` : ''}</div>` : ''}
    <div class="field-row">${field('asking', 'Asking price', 'inputmode="decimal"')}${field('dom', 'Days on market', 'inputmode="numeric"')}${field('reduced_on', 'Last price cut', 'type="date"')}${field('acres', 'Acres', 'inputmode="decimal"')}${field('zoning', 'Zoning')}</div>
    <div class="field-row">${field('agent_name', 'Agent name')}${field('agent_phone', 'Agent mobile')}${field('agent_email', 'Agent email')}${field('value_override', 'Your own value', 'inputmode="decimal"')}<label class="inline" style="margin-top:22px"><input type="checkbox" data-k="hot" ${Number(l.hot) ? 'checked' : ''}> Hot market</label></div>
    <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn sm primary" data-act="save">Save</button><button class="btn sm" data-act="deep" title="Also new-home sales and finished-home value. Costs more: for a lot under contract.">${d.depth === 'deep' ? 'Run full analysis again' : 'Full analysis'}</button>${l.listing_url ? `<a class="btn sm" target="_blank" rel="noopener" href="${esc(/^https?:/i.test(l.listing_url) ? l.listing_url : '#')}">Open listing</a>` : ''}<span class="spacer"></span><button class="btn sm" data-act="remove">Remove lot</button></div>
    ${d.comps?.length ? `<h3 style="margin:14px 0 4px">Comps <span class="muted small">untick one to leave it out</span></h3>${d.comps.filter((c) => c.kind !== 'built').map((c, i) => `<label class="inline small" style="display:flex;gap:6px;margin:2px 0"><input type="checkbox" data-comp="${d.comps.indexOf(c)}" ${c.excluded ? '' : 'checked'}> <span>${c.kind === 'sold' ? 'Sold' : 'For sale'} ${money(Number(c.price))} · ${esc(c.acres)} ac · ${esc(c.address)} ${c.distance_mi ? `· ${c.distance_mi} mi` : ''} ${sizeDiff(c, Number(l.acres), 'lot') === null ? '' : `· size ${sizeDiff(c, Number(l.acres), 'lot') > 0 ? '+' : ''}${sizeDiff(c, Number(l.acres), 'lot')}% vs this lot`} ${c.date_sold ? `· ${esc(c.date_sold)}` : ''} ${c.zoning ? `· ${esc(c.zoning)}` : ''} ${c.note ? `<span class="muted">(${esc(c.note)})</span>` : ''}</span></label>`).join('')}` : ''}
    ${a.first ? `<h3 style="margin:14px 0 4px">Text the agent <span class="muted small">opens the inbox with the text in the box; you press Send</span></h3>
    ${TEXTS.map((t) => `<div class="card small" style="padding:8px;margin-bottom:6px;white-space:pre-wrap"><strong>${esc(t.name)}</strong>\n${esc(fillText(t.body, l, a.first))}\n<button class="btn sm" data-act="text" data-t="${t.id}">Use this one</button></div>`).join('')}
    <button class="btn sm" data-act="text" data-t="follow">Follow-up text (2 days later)</button>
    <h3 style="margin:14px 0 4px">When they answer <span class="muted small">tap to copy</span></h3>
    <div class="row" style="gap:6px;flex-wrap:wrap">${replyTexts(l, a).map((t) => `<button class="btn sm" data-act="copy" data-copy="${esc(t.body)}" title="${esc(t.body)}">${esc(t.name)}</button>`).join('')}</div>
    <h3 style="margin:14px 0 4px">Written offer <span class="muted small">all cash, no appraisal contingency, earnest money due end of due diligence</span></h3>
    <div class="row" style="gap:8px;flex-wrap:wrap">${[['First', a.first], ['Counter', a.counter], ['Max', a.max]].map(([n, v]) => `<a class="btn sm" target="_blank" rel="noopener" href="${esc(loiLink(l, v, st.rules))}" ${n === 'Max' ? 'data-act="max"' : ''}>${n} offer letter (${money(v)})</a>`).join('')}</div>
    <div class="small muted" style="margin-top:4px">The link is for you only: send them the letter it writes, not the link.</div>` : ''}
    ${l.status === 'accepted' ? buyerBlock({ lead: l, a }) : ''}
    ${log.length ? `<h3 style="margin:14px 0 4px">History</h3>${log.map((x) => `<div class="small"><span class="muted">${new Date(x.at).toLocaleDateString()}</span> ${esc(x.text)}</div>`).join('')}` : ''}</div>`;
}

const pageUrl = (l) => `${workerUrl()}/pk/${l.share_token}`;
function buyerBlock({ lead: l, a }) {
  let p = {};
  try { p = JSON.parse(l.packet || '{}'); } catch { /* none yet */ }
  return `<h3 style="margin:14px 0 4px">For your buyers <span class="muted small">one private page: the lot, sold comps, map checks and your price. Your offer and the agent are never on it.</span></h3>
    ${dataOf(l).depth === 'deep' ? '' : '<div class="small">⚠️ Run <strong>Full analysis</strong> first, so buyers get the full numbers.</div>'}
    <div class="field-row"><label>Price to buyers<input data-buyer="price" inputmode="decimal" value="${esc(p.price || packetOf(l, a).price || '')}"></label><label>Note to buyers<input data-buyer="note" value="${esc(p.note || '')}"></label><label class="inline" style="margin-top:22px"><input type="checkbox" data-buyer="address" ${p.address ? 'checked' : ''}> Show the street address</label></div>
    <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn sm primary" data-act="page">${l.share_token ? 'Update the page' : 'Make buyer link'}</button>${l.share_token ? `<a class="btn sm" target="_blank" rel="noopener" href="${esc(pageUrl(l))}">Look at it</a><button class="btn sm" data-act="copy" data-copy="${esc(`Vacant lot in ${l.city}${l.acres ? `, ${l.acres} ac` : ''}, ${money(p.price)} cash. Sold comps and details: ${pageUrl(l)}`)}">Copy text for buyers</button><button class="btn sm" data-act="page-off">Switch off</button>` : ''}</div>`;
}

function card(x) {
  const { lead: l, a } = x, open = st.open.has(l.id);
  return `<div class="card land-row" data-id="${l.id}" style="margin-bottom:10px">
    <div class="row" style="gap:8px;flex-wrap:wrap"><input type="checkbox" data-pick="${l.id}" aria-label="Pick ${esc(l.address)}" ${st.picked.has(l.id) ? 'checked' : ''} style="width:auto"><strong>${esc(l.address)}</strong><span class="muted small">${esc([l.city, l.state].filter(Boolean).join(', '))}${l.acres ? ` · ${l.acres} ac` : ''}</span><span class="badge ${BADGE[a.verdict] || ''}">${esc(a.verdict)}</span><span class="spacer"></span>
      <select data-status aria-label="Where it stands" style="width:auto;margin:0">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${(l.status === 'new' && l.texted ? 'texted' : l.status) === k ? 'selected' : ''}>${v}</option>`).join('')}</select><button class="btn sm" data-act="open">${open ? 'Close' : 'Open'}</button></div>
    <div class="small" style="margin-top:6px">Asking <strong>${a.ask ? money(a.ask) : '?'}</strong> · Value <strong>${a.value ? money(a.value) : '?'}</strong>${a.value ? ` <span class="muted">(confidence ${a.grade})</span>` : ''}
      ${a.value ? ` · Offer <strong>${money(a.first)}</strong>, counter ${money(a.counter)}, max ${money(a.max)} · Profit at first <strong>${money(a.profit.first)}</strong> (counter ${money(a.profit.counter)}, max ${money(a.profit.max)})` : ''}</div>
    ${a.askVsFirst !== null ? `<div class="small muted">Asking is ${pct(a.askVsFirst)} your first offer and ${pct(a.askVsMax)} your max${a.askVsValue ? `; ${Math.round(a.askVsValue * 100)}% of value` : ''}</div>` : ''}
    ${l.replied ? '<div class="small">💬 They wrote back</div>' : ''}${open ? detail(x) : ''}</div>`;
}

function render() {
  const all = sortLots(st.leads, st.rules), shown = st.filter ? all.filter((x) => x.a.verdict === st.filter) : all;
  const counts = all.reduce((m, x) => ({ ...m, [x.a.verdict]: (m[x.a.verdict] || 0) + 1 }), {});
  // a card being edited is left as it is
  const typed = $$('.land-row[data-dirty]', root);
  $('#land-job', root).innerHTML = jobLine();
  $('#land-scores', root).innerHTML = textScores(st.leads).map((t) => `${esc(t.name)}: ${t.sent} texted, ${t.replied} answered, ${t.accepted} accepted`).join('<br>') + '<br>Judge after about 30 texts each.';
  $('#land-filter', root).innerHTML = `<option value="">All ${all.length} lots</option>` + Object.entries(counts).map(([k, n]) => `<option value="${esc(k)}" ${st.filter === k ? 'selected' : ''}>${esc(k)} (${n})</option>`).join('');
  $('#land-body', root).innerHTML = shown.length ? shown.slice(0, st.show).map(card).join('') + (shown.length > st.show ? `<button class="btn" data-act="more">Show more (${shown.length - st.show} left)</button>` : '') : '<div class="card empty">No lots yet. Upload a list above.</div>';
  for (const el of typed) root.querySelector(`.land-row[data-id="${el.dataset.id}"]`)?.replaceWith(el);
  st.byId = new Map(all.map((x) => [x.lead.id, x]));
}

async function upload(files) {
  let added = 0, updated = 0, buildings = 0, skipped = 0;
  const missing = new Set();
  for (const file of files) {
    const got = lotsFromCsv(await file.text());
    if (!got.lots.length) { toast(`${file.name}: no lots found. It needs an Address column.`, 'error'); continue; }
    buildings += got.buildings;
    if (!got.has.asking) missing.add('asking price'); if (!got.has.agent) missing.add('agent phone'); if (!got.has.zoning) missing.add('zoning');
    for (let i = 0; i < got.lots.length; i += 250) {
      const r = await post('/land/import', { rows: got.lots.slice(i, i + 250) });
      added += r.added; updated += r.updated; skipped += r.skipped;
    }
  }
  $('#land-upload-note', root).textContent = `${added} new lots, ${updated} updated${buildings ? `, ${buildings} with a building left out` : ''}${skipped ? `, ${skipped} without a city or ZIP skipped` : ''}${missing.size ? `. A file had no ${[...missing].join(', ')}.` : '.'}`;
  await load();
}

async function onClick(e) {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const el = b.closest('.land-row'), id = Number(el?.dataset.id), x = st.byId?.get(id), act = b.dataset.act;
  if (act === 'open') { if (el.dataset.dirty) return toast('Press Save first, so what you typed is kept.', 'error'); st.open[st.open.has(id) ? 'delete' : 'add'](id); render(); return; }
  if (act === 'more') { st.show += SHOW; render(); return; }
  if (act === 'comps') {
    const ids = [...st.picked].slice(0, 25);
    if (!ids.length) return toast('Tick up to 25 lots first.', 'error');
    const r = await post('/land/comps', { ids, engine: $('#land-engine', root).value });
    st.picked.clear();
    toast(`Lined up ${r.lots} lot${r.lots === 1 ? '' : 's'}${r.panel ? '' : '. Open the agent panel on your Mac.'}`, 'success');
    return load();
  }
  if (act === 'deep') {
    await post('/land/comps', { ids: [id], depth: 'deep', engine: $('#land-engine', root).value });
    toast('Full analysis lined up', 'success');
    return load();
  }
  if (act === 'cancel-comps') { await del('/land/comps'); return load(); }
  if (act === 'rules') {
    const rules = {};
    for (const input of $$('[data-rule]', root)) { const k = input.dataset.rule; rules[k] = typeof RULES[k] === 'number' ? Number(input.value) : input.value.trim(); }
    if (Object.entries(rules).some(([k, v]) => typeof RULES[k] === 'number' && !(v >= 0))) return toast('Numbers only in the rules.', 'error');
    await put('/land/rules', { rules });
    toast('Rules saved', 'success');
    return load();
  }
  if (act === 'save') {
    const body = {};
    for (const input of $$('[data-k]', el)) body[input.dataset.k] = input.type === 'checkbox' ? input.checked : input.value.trim();
    if (body.dom === String(x.lead.dom ?? '')) delete body.dom;
    await put(`/land/${id}`, body);
    delete el.dataset.dirty;
    toast('Saved', 'success');
    return load();
  }
  if (act === 'remove') { if (!window.confirm(`Remove ${x.lead.address} and its history?`)) return; await del(`/land/${id}`); delete el.dataset.dirty; return load(); }
  if (act === 'max') { if (!window.confirm('Above your counter needs your own judgment. Make the letter at your max?')) e.preventDefault(); return; }
  if (act === 'page') {
    const v = (k) => el.querySelector(`[data-buyer="${k}"]`);
    await post(`/land/${id}/packet`, { packet: packetOf(x.lead, x.a, { price: v('price').value, note: v('note').value.trim(), showAddress: v('address').checked }) });
    toast('Buyer page ready. Look at it before you send it.', 'success');
    return load();
  }
  if (act === 'page-off') { await del(`/land/${id}/packet`); toast('Switched off: the link no longer works.', 'success'); return load(); }
  if (act === 'copy') { await navigator.clipboard.writeText(b.dataset.copy); toast('Copied', 'success'); return; }
  if (act === 'text') {
    if (el.dataset.dirty) return toast('Press Save first.', 'error');
    const t = TEXTS.find((y) => y.id === b.dataset.t);
    const { contact_id } = await post(`/land/${id}/contact`);
    if (t) await put(`/land/${id}`, { template: t.id });
    sessionStorage.setItem('inboxDraft', fillText(t ? t.body : FOLLOW_UP, x.lead, x.a.first, !!t));
    ctx.go(`#/inbox?c=${contact_id}&do=draft`);
  }
}

export default {
  async mount(r, c) {
    root = r; ctx = c;
    st = { leads: [], rules: {}, job: null, panel: false, open: new Set(), picked: new Set(), filter: '', show: SHOW, byId: new Map(), alive: true };
    root.innerHTML = `
      <div class="page-head"><div><h1>Land Offers</h1><div class="sub">Lots on the market: value from sold lots, your offers beside the asking price. Nothing is sent from here.</div></div></div>
      <div class="card" style="margin-bottom:12px"><strong>Get your list</strong>${PULL_NOTE}<input type="file" id="land-file" accept=".csv,text/csv,.txt" multiple><div class="small muted" id="land-upload-note" style="margin-top:6px"></div></div>
      <details style="margin-bottom:12px"><summary class="small muted">Offer rules</summary><div class="card" style="margin-top:6px"><div class="field-row" style="flex-wrap:wrap" id="land-rules"></div><button class="btn sm primary" data-act="rules">Save rules</button></div></details>
      <details style="margin-bottom:12px"><summary class="small muted">Which first text works better?</summary><div class="small" id="land-scores" style="margin-top:6px"></div></details>
      <div class="card" style="margin-bottom:12px"><div class="row" style="gap:8px;flex-wrap:wrap"><select id="land-filter" aria-label="Show" style="width:auto;margin:0"></select><span class="spacer"></span>
        <select id="land-engine" aria-label="Who answers" style="width:auto;margin:0"><option value="auto">Agent panel setting (Claude plan if on, else paid DeepSeek)</option><option value="deepseek">DeepSeek only (a few cents a lot)</option></select><button class="btn sm primary" data-act="comps">Quick comps for ticked (25 at most)</button></div><div class="small muted" id="land-job" style="margin-top:8px"></div></div>
      <div id="land-body"><div class="card empty">Loading&hellip;</div></div>`;
    root.onclick = (e) => { onClick(e).catch((x) => toast(x.message, 'error')); };
    root.oninput = (e) => { const el = e.target.closest('.land-row'); if (el && e.target.matches('[data-k]')) el.dataset.dirty = '1'; };
    root.onchange = async (e) => {
      try {
        const el = e.target.closest('.land-row'), id = Number(el?.dataset.id);
        if (e.target.id === 'land-file') { await upload([...e.target.files]); e.target.value = ''; }
        else if (e.target.id === 'land-filter') { st.filter = e.target.value; st.show = SHOW; render(); }
        else if (e.target.matches('[data-pick]')) st.picked[e.target.checked ? 'add' : 'delete'](Number(e.target.dataset.pick));
        else if (e.target.matches('[data-status]')) { await put(`/land/${id}`, { status: e.target.value }); await load(); }
        else if (e.target.matches('[data-comp]')) {
          const comps = dataOf(st.byId.get(id).lead).comps;
          comps[Number(e.target.dataset.comp)].excluded = !e.target.checked;
          await put(`/land/${id}`, { comps });
          await load();
        } else if (el && e.target.matches('[data-k]')) el.dataset.dirty = '1';
      } catch (x) { toast(x.message, 'error'); }
    };
    await load();
    const rules = rulesOf(st.rules);
    $('#land-rules', root).innerHTML = Object.entries(RULE_LABELS).map(([k, label]) => `<label style="min-width:140px">${label}<input data-rule="${k}" value="${esc(rules[k])}"></label>`).join('');
    timer = setInterval(() => {
      if (document.hidden || root.querySelector('input:focus, textarea:focus, select:focus')) return;
      if (st.job && (st.job.status === 'queued' || st.job.status === 'taken')) load().catch(() => {});
    }, 30000);
  },
  unmount() { clearInterval(timer); st.alive = false; root.onclick = root.oninput = root.onchange = null; },
};
