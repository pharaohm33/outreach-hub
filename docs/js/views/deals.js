import { get, post, put, del, qs } from '../api.js';
import { SORTS, savedSort, saveSort, sortDeals, dealBrief, filterDeals, placeSelectHtml } from '../dealsort.js';
import { $, esc, fmtPhone, fullName, initials, timeAgo, modal, confirmDialog, toast, statusBadge, listOptions, LISTS, STATUS_LABELS } from '../util.js';

let root, ctx, st;

const BUYER_LISTS = LISTS.filter((k) => k !== 'dnc');

async function loadList() {
  st.deals = await get('/deals');
  renderList();
  // when the browser agent last brought the deals in step with sendmybuyer.com
  const s = await get('/settings').catch(() => ({}));
  const el = $('#synced', root);
  if (el) el.textContent = s.smb_synced_at ? `Synced with SendMyBuyer ${timeAgo(s.smb_synced_at)}` : 'Not synced with SendMyBuyer yet';
  const box = $('#smb-auto', root);
  if (box) box.checked = !!s.smb_sync_on_open;
}

/** The site's buyer-profit summary for a deal (copied from the listing, words as the listing wrote them). Only you see the hub, like the site's admin screens. */
function numbers(d) { try { return d.smb_numbers ? JSON.parse(d.smb_numbers) : null; } catch { return null; } }
function numbersHtml(d) {
  const n = numbers(d);
  if (!n) return '';
  const bits = [[n.flipper, n.landlord].filter(Boolean).join(' · '),
    n.flip_profit_pct != null ? `Flip: ${n.flip_result || ''} ${n.flip_profit_pct}% of ARV${n.flip_profit != null ? ' ($' + Math.round(n.flip_profit).toLocaleString('en-US') + ')' : ''}`.replace('  ', ' ') : '',
    n.rental_cap_rate != null ? `Rental: ${n.rental_result || ''} ${n.rental_cap_rate}% cap rate${n.rental_cash_flow_month != null ? ' (' + (n.rental_cash_flow_month < 0 ? '-' : '') + '$' + Math.abs(Math.round(n.rental_cash_flow_month)).toLocaleString('en-US') + ' a month)' : ''}`.replace('  ', ' ') : '',
    n.exit_risk ? `Exit risk ${n.exit_risk}` : '', n.listed ? `Listed ${n.listed}` : ''].filter(Boolean);
  return bits.length ? `<div class="small" style="margin-top:6px"><span class="badge">Buyer profit check</span> ${bits.map(esc).join(' &nbsp;|&nbsp; ')}</div>` : '';
}
const inOrder = (list) => sortDeals(list, st.order);
/** The State and City boxes: only places your deals are in, with how many each has. Picking a state narrows the cities. */
function renderPlaces() {
  const h = placeSelectHtml(st.deals, st.filter);
  const a = $('#f-state', root), b = $('#f-city', root), c = $('#f-type', root);
  if (a) a.innerHTML = h.states;
  if (b) b.innerHTML = h.cities;
  if (c) c.innerHTML = h.types;
}

function renderList() {
  renderPlaces();
  const shown = filterDeals(st.deals, st.filter);
  const open = inOrder(shown.filter((d) => d.status === 'active')), done = shown.filter((d) => d.status !== 'active');
  const card = (d) => `<div class="card clickable" data-act="open" data-id="${d.id}" style="margin-bottom:12px;cursor:pointer">
      <div class="row"><strong>${esc(d.name)}</strong>${d.smb_id ? '<span class="badge s-voicemailed">SendMyBuyer</span>' : ''}${d.status === 'active' ? '' : '<span class="badge">Closed</span>'}<span class="spacer"></span>
      <span class="muted small">${dealBrief(d) ? esc(dealBrief(d)) + ' &middot; ' : ''}${d.buyers} buyer${d.buyers === 1 ? '' : 's'} &middot; ${d.texted || 0} texted &middot; ${d.replied || 0} replied${d.waiting ? ` &middot; <strong>${d.waiting} need your OK</strong>` : ''} &middot; ${d.engaged} engaged</span></div>
      ${d.notes ? `<div class="muted small" style="margin-top:6px">${esc(d.notes)}</div>` : ''}${numbersHtml(d)}</div>`;
  $('#body', root).innerHTML = (open.length ? open.map(card).join('') : `<div class="card empty">${st.filter.state || st.filter.city || st.filter.type ? 'No open deals match those filters. Pick Any state / city / type to see them all.' : 'No deals yet. Press New deal, name it after the property, then add buyers to it.'}</div>`)
    + (done.length ? `<h2 style="margin:20px 0 10px">Closed deals</h2>${done.map(card).join('')}` : '');
}

async function openDeal(id) {
  const r = await get(`/deals/${id}`);
  st.deal = r.deal; st.buyers = r.buyers; st.funnel = r.funnel || {}; st.stage = '';
  st.nudges = await get(`/deals/${id}/nudges`).catch(() => null);
  renderDeal();
}

/** When a schedule text is due, in plain words. */
function dueIn(ms) {
  const d = ms - Date.now();
  if (d <= 0) return 'due now (goes out inside texting hours)';
  const h = Math.round(d / 3600000);
  return h < 1 ? 'in under an hour' : h < 48 ? `in about ${h} hour${h === 1 ? '' : 's'}` : `in about ${Math.round(h / 24)} days`;
}
const MODE_TEXT = { off: 'Off', manual: 'Ask me first (a draft goes to Telegram and shows here)', auto: 'Send automatically' };
/** The follow-up schedule for interested buyers: who is on it, what each text says, and the controls. */
function nudgesCard() {
  const g = st.nudges;
  if (!g) return '';
  const names = g.would_start.map((x) => esc(x.name)).join(', ');
  const status = (r) => r.status === 'draft' ? '<span class="badge red">Needs your OK</span>' : r.status === 'active' ? `<span class="badge">Text ${r.step} of ${g.total}</span> <span class="muted small">${esc(dueIn(r.due_at))}</span>`
    : r.status === 'done' ? '<span class="badge green">All sent</span>' : `<span class="badge">Stopped</span> <span class="muted small">${esc(r.note)}</span>`;
  const rows = g.rows.map((r) => `<tr><td><strong>${esc(fullName(r))}</strong><div class="muted small">${esc(fmtPhone(r.phone))}</div></td>
      <td>${status(r)}${r.status === 'draft' ? `<div class="small" style="white-space:pre-wrap;margin-top:4px">${esc(r.draft)}</div>` : ''}</td>
      <td style="white-space:nowrap">${r.status === 'draft' ? `<button class="btn sm primary" data-act="nudge-send" data-id="${r.contact_id}">Send</button> ` : ''}${['draft', 'active'].includes(r.status) ? `<button class="btn sm" data-act="nudge-skip" data-id="${r.contact_id}">Skip this text</button> <button class="btn sm" data-act="nudge-stop" data-id="${r.contact_id}">Stop</button>` : ''}</td></tr>`).join('');
  return `<div class="card" style="margin-bottom:12px"><h2 style="margin:0 0 4px">Follow-up schedule</h2>
    <div class="muted small" style="margin-bottom:8px">For buyers on the Interested list who got the details and then went quiet: asks if they are interested and want a walkthrough${g.deadline_sentence ? ', and says &ldquo;' + esc(g.deadline_sentence.replace(/\.$/, '')) + '&rdquo;' : ''}. It ends the moment they reply, move off the list or opt out, and nothing goes out after the offer deadline. Texts only go out inside the deal's texting hours${g.time ? ' (' + esc(g.time.window_text) + ', ' + esc(g.time.tz_name) + ')' : ''}.</div>
    <label class="inline small" style="display:flex;gap:8px;align-items:center;margin-bottom:8px">Mode <select id="nudge-mode" style="width:auto">${Object.entries(MODE_TEXT).map(([k, v]) => `<option value="${k}"${k === g.mode ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
    ${g.mode === 'off' ? `<div class="small" style="margin-bottom:8px">${g.would_start.length ? `Turning it on starts the schedule for <b>${g.would_start.length}</b> buyer${g.would_start.length === 1 ? '' : 's'} now: ${names}.` : 'No interested buyers are waiting on a reply right now. Buyers join the schedule when you send them the deal details.'} Nothing is sent until you turn it on.</div>` : ''}
    <details style="margin-bottom:8px"><summary class="small" style="cursor:pointer">The ${g.total} texts <span class="muted">(sample name &ldquo;Alex&rdquo;)</span></summary>
      ${g.steps.map((x, i) => `<div class="small" style="margin-top:6px"><b>Text ${i + 1}</b> <span class="muted">${i === 0 ? 'first, ' : ''}${x.hours} hour${x.hours === 1 ? '' : 's'} after ${i === 0 ? 'the text they last got' : 'the one before'}${i === g.total - 1 && g.deadline ? ' (moved to the day before the deadline)' : ''}</span><div style="white-space:pre-wrap">${esc(g.previews[i])}</div></div>`).join('')}
      <div style="margin-top:8px"><button class="btn sm" data-act="nudge-edit">Edit the texts</button> <span class="muted small">Applies to every deal.</span></div></details>
    ${g.rows.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Buyer</th><th>Where they are</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : ''}</div>`;
}

/** Where each buyer stands on one deal, in the order a buyer moves through it. */
const STAGES = { not_texted: 'Not texted yet', texted: 'Texted', replied: 'Replied', waiting: 'Needs your OK', details_sent: 'Details sent', said_no: 'Said no', no_texts: 'No texts' };
function renderDeal() {
  const { deal: d } = st;
  const all = st.buyers, buyers = st.stage ? all.filter((b) => b.stage === st.stage) : all;
  const counts = {};
  buyers.forEach((b) => { counts[b.status] = (counts[b.status] || 0) + 1; });
  const summary = BUYER_LISTS.filter((k) => counts[k]).map((k) => `${STATUS_LABELS[k]} ${counts[k]}`).join(' &middot; ');
  $('#body', root).innerHTML = `
    <div class="row" style="margin-bottom:12px"><button class="btn sm" data-act="back">&larr; All deals</button><span class="spacer"></span>
      <button class="btn sm" data-act="edit">Rename / notes</button>
      <button class="btn sm" data-act="toggle">${d.status === 'active' ? 'Close deal' : 'Reopen deal'}</button>
      <button class="btn sm danger" data-act="delete">Delete</button></div>
    <div class="card" style="margin-bottom:12px"><h2 style="margin:0">${esc(d.name)} ${d.status === 'active' ? '' : '<span class="badge">Closed</span>'}</h2>
      ${d.notes ? `<div class="muted" style="margin-top:6px;white-space:pre-wrap">${esc(d.notes)}</div>` : ''}${numbersHtml(d)}
      <div class="small" style="margin-top:8px">${propertyLine(d)}</div>
      <div class="muted small" style="margin-top:8px">${all.length} buyer${all.length === 1 ? '' : 's'}${summary ? ' &middot; ' + summary : ''}</div>
      <div class="row" style="margin-top:8px;flex-wrap:wrap;gap:6px"><span class="muted small">Track:</span>${Object.keys(STAGES).filter((k) => st.funnel[k]).map((k) => `<button class="btn sm ${st.stage === k ? 'primary' : ''}" data-act="stage" data-stage="${k}">${STAGES[k]} ${st.funnel[k]}</button>`).join('')}${st.stage ? '<button class="btn sm" data-act="stage" data-stage="">Show all</button>' : ''}</div>
      <div class="row" style="margin-top:12px"><button class="btn primary sm" data-act="matches">Find likely buyers</button><button class="btn sm" data-act="details">Property details</button>
        <button class="btn sm" data-act="text-all" ${buyers.length ? '' : 'disabled'}>Text this deal's buyers</button><button class="btn sm" data-act="add-list">Add buyers from a list</button><button class="btn sm" data-act="add-find">Find a buyer to add</button></div></div>
    ${nudgesCard()}
    <div class="card flush">${buyers.length ? `<table class="table"><thead><tr><th>Buyer</th><th>On this deal</th><th>List</th><th></th></tr></thead><tbody>${buyers.map((b) => `
      <tr><td><strong>${esc(fullName(b))}</strong><div class="muted small">${esc(fmtPhone(b.phone))}${b.company ? ' &middot; ' + esc(b.company) : ''}</div></td>
        <td><span class="badge ${b.stage === 'waiting' ? 'red' : ''}">${STAGES[b.stage] || ''}</span>${b.texted_at ? `<div class="muted small">texted ${esc(timeAgo(b.texted_at))}</div>` : ''}</td>
        <td><select class="list-pick" data-act="pick" data-id="${b.id}">${listOptions(b.status)}</select>${b.sms_opt_out ? ' <span class="badge red">No texts</span>' : ''}</td>
        <td style="white-space:nowrap"><button class="btn sm" data-act="text" data-id="${b.id}">Text</button> <button class="btn sm" data-act="remove" data-id="${b.id}">Remove</button></td></tr>`).join('')}</tbody></table>`
      : '<div class="empty">No buyers on this deal yet.</div>'}</div>`;
}

const money = (n) => (Number(n) > 0 ? '$' + Math.round(Number(n)).toLocaleString('en-US') : '');
/** Where the deal is and what it costs: what a text about it can say, and what buyers are matched on. */
function propertyLine(d) {
  const place = [d.address, [d.city, d.state].filter(Boolean).join(', '), d.county ? d.county + ' County' : ''].filter(Boolean).join(' · ');
  const bits = [place, d.asset_type, money(d.price) && 'Asking ' + money(d.price), money(d.arv) && 'ARV ' + money(d.arv), money(d.rehab) && 'Rehab ' + money(d.rehab), d.photos > 0 && `${d.photos} photo${d.photos === 1 ? '' : 's'}`].filter(Boolean);
  const missing = [!d.address && 'street address', !d.link && 'link', !(d.price > 0) && 'price', !(d.arv > 0) && 'ARV', !(d.rehab > 0) && 'rehab estimate', !(d.photos > 0) && 'photos'].filter(Boolean);
  return (bits.length ? esc(bits.join(' · ')) : '<span class="muted">No property details yet.</span>')
    + (missing.length ? ` <span class="muted">(missing: ${missing.join(', ')}. Texts use what is filled in.)</span>` : '');
}
function propertyForm(d) {
  const f = (id, label, v, extra = '') => `<label>${label}<input id="${id}" value="${esc(v ?? '')}" ${extra}></label>`;
  return `${f('p-address', 'Street address', d.address, 'placeholder="105 Beachcomber Ct"')}
    <div class="field-row">${f('p-city', 'City', d.city)}${f('p-state', 'State', d.state, 'maxlength="2" placeholder="NC"')}${f('p-county', 'County', d.county, 'placeholder="Dare"')}</div>
    <div class="field-row">${f('p-type', 'Type', d.asset_type, 'placeholder="Single Family"')}${f('p-price', 'Asking price', d.price > 0 ? d.price : '', 'inputmode="numeric" placeholder="185000"')}</div>
    <div class="field-row">${f('p-arv', 'ARV', d.arv > 0 ? d.arv : '', 'inputmode="numeric" placeholder="300000"')}${f('p-rehab', 'Rehab estimate', d.rehab > 0 ? d.rehab : '', 'inputmode="numeric" placeholder="40000"')}${f('p-photos', 'Photos we have', d.photos > 0 ? d.photos : '', 'inputmode="numeric" placeholder="0"')}</div>
    ${f('p-link', 'Link to the deal page', d.link, 'placeholder="https://sendmybuyer.com/deals/..."')}
    <div class="muted small">SendMyBuyer fills city, state, county, type, price, ARV, rehab estimate, photo count and the page link by itself. Type the street address here if the sync has not brought it in.</div>`;
}
const WHY_SHORT = (w) => (w || []).join(', ');

/** Buyers on file ranked for this deal, tick the ones to add. */
async function showMatches() {
  const r = await get(`/deals/${st.deal.id}/matches`);
  const fresh = r.matches.filter((x) => !x.on_deal);
  if (!r.matches.length) return toast(st.deal.state ? 'No buyers on file bought in this state yet. Import a buyer list with the property each one last bought.' : 'Add the deal\'s state under Property details first.', 'error');
  const row = (x) => `<tr><td><input type="checkbox" class="mpick" value="${x.id}" ${x.on_deal ? 'disabled' : 'checked'}></td>
    <td><strong>${esc(fullName(x) || x.company || fmtPhone(x.phone))}</strong>${x.company && fullName(x) ? `<div class="muted small">${esc(x.company)}</div>` : ''}
      <div class="muted small">${esc(fmtPhone(x.phone))}${x.buy_city ? ` · last bought ${esc(x.buy_city)}${x.buy_price ? ' for ' + money(x.buy_price) : ''}` : ''}</div></td>
    <td><span class="badge">${x.score}</span></td><td class="muted small">${x.on_deal ? '<span class="badge">On this deal</span> ' : ''}${esc(WHY_SHORT(x.why))}</td></tr>`;
  const m = modal({ title: `Likely buyers for ${st.deal.name}`, wide: true,
    body: `<p class="muted small">Ranked by where each buyer last bought (county, city), the kind of property, price paid, how recently, and past interest. ${r.total} found; people marked do-not-call or opted out are never shown.</p>
      <div class="card flush" style="max-height:50vh;overflow:auto"><table class="table"><thead><tr><th></th><th>Buyer</th><th>Fit</th><th>Why</th></tr></thead><tbody>${r.matches.map(row).join('')}</tbody></table></div>`,
    actions: [{ label: 'Close' }, { label: fresh.length ? `Add ticked buyers to this deal` : 'Nobody new to add', kind: 'primary', onClick: async () => {
      const ids = [...m.el.querySelectorAll('.mpick:checked')].map((x) => Number(x.value));
      if (!ids.length) { toast('Tick at least one buyer', 'error'); return false; }
      for (let i = 0; i < ids.length; i += 400) await post(`/deals/${st.deal.id}/buyers`, { ids: ids.slice(i, i + 400) });
      toast(`${ids.length} buyer${ids.length === 1 ? '' : 's'} added`, 'success');
      await openDeal(st.deal.id);
    } }] });
}

function dealForm(d = {}) {
  return `<label>Deal name<input id="dn" value="${esc(d.name || '')}" placeholder="123 Main St, Tucson" autofocus></label>
    <label>Notes<textarea id="dt" rows="3" placeholder="Price, terms, closing date...">${esc(d.notes || '')}</textarea></label>`;
}

async function onClick(e) {
  const b = e.target.closest('[data-act]');
  if (!b || b.tagName === 'SELECT') return;
  const act = b.dataset.act, id = Number(b.dataset.id);
  try {
    if (act === 'sync') {
      b.disabled = true; b.textContent = 'Syncing...';
      const { syncNow, summary } = await import('../dealsync.js');
      const res = await syncNow();
      b.disabled = false; b.textContent = 'Sync now';
      if (!res.ok) toast(res.error, 'error');
      else { const sum = summary(res); toast(sum ? 'SendMyBuyer deals: ' + sum : 'Deals are already up to date'); await loadList(); }
    } else if (act === 'stage') {
      st.stage = b.dataset.stage || ''; renderDeal();
    } else if (act === 'new') {
      const m = modal({ title: 'New deal', body: dealForm(), actions: [{ label: 'Cancel' }, { label: 'Create', kind: 'primary', onClick: async () => {
        const d = await post('/deals', { name: $('#dn', m.el).value, notes: $('#dt', m.el).value });
        await openDeal(d.id);
      } }] });
    } else if (act === 'open') await openDeal(id);
    else if (act === 'back') { st.deal = null; await loadList(); }
    else if (act === 'edit') {
      const m = modal({ title: 'Edit deal', body: dealForm(st.deal), actions: [{ label: 'Cancel' }, { label: 'Save', kind: 'primary', onClick: async () => {
        await put(`/deals/${st.deal.id}`, { name: $('#dn', m.el).value, notes: $('#dt', m.el).value });
        await openDeal(st.deal.id);
      } }] });
    } else if (act === 'details') {
      const m = modal({ title: 'Property details', body: propertyForm(st.deal), actions: [{ label: 'Cancel' }, { label: 'Save', kind: 'primary', onClick: async () => {
        const g = (k) => $(`#p-${k}`, m.el).value.trim();
        await put(`/deals/${st.deal.id}`, { address: g('address'), city: g('city'), state: g('state').toUpperCase(), county: g('county'), asset_type: g('type'), price: g('price'), arv: g('arv'), rehab: g('rehab'), photos: g('photos'), link: g('link') });
        await openDeal(st.deal.id);
      } }] });
    } else if (act === 'matches') await showMatches();
    else if (act === 'text-all') ctx.go(`#/campaigns?deal=${st.deal.id}`);
    else if (act === 'toggle') { await put(`/deals/${st.deal.id}`, { status: st.deal.status === 'active' ? 'closed' : 'active' }); await openDeal(st.deal.id); }
    else if (act === 'delete') {
      if (await confirmDialog('Delete this deal?', 'The buyers stay in your contacts. Only the deal and its roster are removed.', 'Delete', true)) {
        await del(`/deals/${st.deal.id}`); st.deal = null; await loadList();
      }
    } else if (act === 'add-list') {
      const m = modal({ title: 'Add buyers from a list', body: `<label>List<select id="l">${BUYER_LISTS.map((k) => `<option value="${k}">${STATUS_LABELS[k]}</option>`).join('')}</select></label>
        <div class="muted small" style="margin-top:6px">Everyone on that list who can be texted is added. Do Not Call and opted-out numbers are skipped.</div>`, actions: [{ label: 'Cancel' }, { label: 'Add', kind: 'primary', onClick: async () => {
        const r = await post(`/deals/${st.deal.id}/buyers`, { list: $('#l', m.el).value });
        toast(r.added ? `Added ${r.added} buyer${r.added === 1 ? '' : 's'}` : 'Nobody new to add');
        await openDeal(st.deal.id);
      } }] });
    } else if (act === 'add-find') {
      const m = modal({ title: 'Add a buyer', body: '<label>Find a contact<input id="find" placeholder="Name or phone" autofocus></label><div id="hits"></div>', actions: [{ label: 'Close' }], onOpen: (m2) => {
        let t;
        m2.$('#find').oninput = (ev) => {
          clearTimeout(t);
          t = setTimeout(async () => {
            const r = await get('/contacts' + qs({ q: ev.target.value, limit: 8 }));
            m2.$('#hits').innerHTML = r.contacts.map((c) => `<div class="conv" data-id="${c.id}"><span class="avatar">${esc(initials(c))}</span><div class="meta"><div class="name">${esc(fullName(c))}</div><div class="last">${esc(fmtPhone(c.phone))}</div></div></div>`).join('') || '<div class="muted">No matches</div>';
          }, 200);
        };
        m2.$('#hits').onclick = async (ev) => {
          const row = ev.target.closest('.conv');
          if (!row) return;
          try { await post(`/deals/${st.deal.id}/buyers`, { ids: [Number(row.dataset.id)] }); m2.close(); await openDeal(st.deal.id); toast('Buyer added'); } catch (x) { toast(x.message, 'error'); }
        };
      } });
      return m;
    } else if (act === 'nudge-send' || act === 'nudge-skip' || act === 'nudge-stop') {
      const row = st.nudges.rows.find((x) => x.contact_id === id);
      if (act === 'nudge-send') {
        const m = modal({ title: `Send follow-up to ${fullName(row)}`, body: `<textarea id="nd-text" rows="7" style="width:100%">${esc(row.draft)}</textarea><div class="muted small">Edit it if you like. It goes out within a minute.</div>`,
          actions: [{ label: 'Cancel' }, { label: 'Send', kind: 'primary', onClick: async () => { await post(`/deals/${st.deal.id}/nudges/${id}`, { action: 'send', text: $('#nd-text', m.el).value }); toast('Queued'); await openDeal(st.deal.id); } }] });
      } else {
        await post(`/deals/${st.deal.id}/nudges/${id}`, { action: act === 'nudge-skip' ? 'skip' : 'stop' });
        toast(act === 'nudge-skip' ? 'Skipped' : 'Follow-ups stopped for them'); await openDeal(st.deal.id);
      }
    } else if (act === 'nudge-edit') {
      const rowsHtml = Array.from({ length: 6 }, (_, i) => { const x = st.nudges.steps[i] || { hours: 24, body: '' }; return `<div style="margin-bottom:8px"><div class="small"><b>Text ${i + 1}</b> &middot; send <input class="nd-h" type="number" min="1" max="720" value="${x.hours}" style="width:70px"> hours after ${i === 0 ? 'the text they last got' : 'the one before'}${i >= st.nudges.steps.length ? ' <span class="muted">(leave empty to skip)</span>' : ''}</div><textarea class="nd-b" rows="3" style="width:100%">${esc(x.body)}</textarea></div>`; }).join('');
      const m = modal({ title: 'Edit the follow-up texts', body: `<div class="muted small" style="margin-bottom:8px">Words you can use: {{first_name}} {{type}} {{city}} {{state}} {{link}} {{deadline_sentence}} (the written-offer deadline, empty when the deal has none). The opt-out line is added by itself. Empty texts are dropped. Applies to every deal.</div>${rowsHtml}`,
        actions: [{ label: 'Cancel' }, { label: 'Save', kind: 'primary', onClick: async () => {
          const hs = [...m.el.querySelectorAll('.nd-h')], bs = [...m.el.querySelectorAll('.nd-b')];
          const steps = bs.map((b, i) => ({ hours: Number(hs[i].value), body: b.value.trim() })).filter((x) => x.body);
          await put('/settings', { nudge_steps: JSON.stringify(steps) });
          toast('Saved'); await openDeal(st.deal.id);
        } }] });
    } else if (act === 'remove') { await del(`/deals/${st.deal.id}/buyers/${id}`); await openDeal(st.deal.id); }
    else if (act === 'text') ctx.go(`#/inbox?c=${id}`);
  } catch (err) { toast(err.message, 'error'); }
}

export default {
  async mount(r, c, params) {
    root = r; ctx = c;
    st = { deals: [], deal: null, buyers: [], order: savedSort(), filter: { state: '', city: '', type: '' } };
    root.innerHTML = `<div class="page-head"><div><h1>Deals</h1><div class="sub">One group of buyers per property, with where each one stands</div><div class="sub" id="synced"></div></div><div class="row"><button class="btn" data-act="sync">Sync now</button><button class="btn primary" data-act="new">New deal</button></div></div>
      <label class="inline small" style="display:flex;margin-bottom:12px"><input type="checkbox" id="smb-auto"> Sync with SendMyBuyer when I open the hub (needs the deal helper on your Mac)</label>
      <label class="inline small" style="display:flex;margin-bottom:12px;gap:8px;align-items:center">Sort open deals by <select id="order" style="width:auto">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}" ${k === st.order ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <div class="row" style="margin-bottom:12px;gap:8px;flex-wrap:wrap"><select id="f-state" style="width:auto" aria-label="State"><option value="">Any state</option></select><select id="f-city" style="width:auto" aria-label="City"><option value="">Any city</option></select><select id="f-type" style="width:auto" aria-label="Property type"><option value="">Any type</option></select></div><div id="body"></div>`;
    root.onclick = onClick;
    root.onchange = async (e) => {
      if (e.target.id === 'nudge-mode') {
        try { const r = await put(`/deals/${st.deal.id}/nudges`, { mode: e.target.value }); await openDeal(st.deal.id); toast(r.mode === 'off' ? 'Follow-up schedule is off' : `Follow-up schedule is on${r.started ? ': started for ' + r.started + ' buyer' + (r.started === 1 ? '' : 's') : ''}`); } catch (err) { toast(err.message, 'error'); await openDeal(st.deal.id); }
        return;
      }
      if (e.target.id === 'smb-auto') {
        try { await put('/settings', { smb_sync_on_open: e.target.checked }); toast(e.target.checked ? 'Deals will sync when you open the hub' : 'Deals will not sync by themselves'); } catch (err) { e.target.checked = !e.target.checked; toast(err.message, 'error'); }
        return;
      }
      if (['f-state', 'f-city', 'f-type'].includes(e.target.id)) { if (e.target.id === 'f-state') st.filter = { ...st.filter, state: e.target.value, city: '' }; else st.filter[e.target.id === 'f-city' ? 'city' : 'type'] = e.target.value; renderList(); return; }
      if (e.target.id === 'order') { st.order = e.target.value; saveSort(st.order); renderList(); return; }
      if (!e.target.matches('select[data-act=pick]')) return;
      try { await put(`/contacts/${e.target.dataset.id}/list`, { list: e.target.value }); await openDeal(st.deal.id); toast('List updated'); } catch (err) { toast(err.message, 'error'); await openDeal(st.deal.id); }
    };
    const want = Number(params?.get?.('d'));
    if (want) await openDeal(want).catch(() => loadList()); else await loadList();
  },
  unmount() { root.onclick = root.onchange = null; },
};
