import { get, post, put, del, qs } from '../api.js';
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
// best deals first: the order is by the flip profit (% of ARV) or the rental cap rate; a deal without that number goes last
const ORDERS = { new: null, listed: (d) => { const v = numbers(d)?.listed_days; return typeof v === 'number' ? -v : undefined; }, flip: (d) => numbers(d)?.flip_profit_pct, rental: (d) => numbers(d)?.rental_cap_rate };
function inOrder(list) {
  const key = ORDERS[st.order];
  if (!key) return list;
  const val = (d) => { const v = key(d); return typeof v === 'number' ? v : -Infinity; };
  return list.slice().sort((a, b) => val(b) - val(a));
}

function renderList() {
  const open = inOrder(st.deals.filter((d) => d.status === 'active')), done = st.deals.filter((d) => d.status !== 'active');
  const card = (d) => `<div class="card clickable" data-act="open" data-id="${d.id}" style="margin-bottom:12px;cursor:pointer">
      <div class="row"><strong>${esc(d.name)}</strong>${d.smb_id ? '<span class="badge s-voicemailed">SendMyBuyer</span>' : ''}${d.status === 'active' ? '' : '<span class="badge">Closed</span>'}<span class="spacer"></span>
      <span class="muted small">${d.buyers} buyer${d.buyers === 1 ? '' : 's'} &middot; ${d.engaged} engaged</span></div>
      ${d.notes ? `<div class="muted small" style="margin-top:6px">${esc(d.notes)}</div>` : ''}${numbersHtml(d)}</div>`;
  $('#body', root).innerHTML = (open.length ? open.map(card).join('') : '<div class="card empty">No deals yet. Press New deal, name it after the property, then add buyers to it.</div>')
    + (done.length ? `<h2 style="margin:20px 0 10px">Closed deals</h2>${done.map(card).join('')}` : '');
}

async function openDeal(id) {
  const r = await get(`/deals/${id}`);
  st.deal = r.deal; st.buyers = r.buyers;
  renderDeal();
}

function renderDeal() {
  const { deal: d, buyers } = st;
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
      <div class="muted small" style="margin-top:8px">${buyers.length} buyer${buyers.length === 1 ? '' : 's'}${summary ? ' &middot; ' + summary : ''}</div>
      <div class="row" style="margin-top:12px"><button class="btn primary sm" data-act="add-list">Add buyers from a list</button><button class="btn sm" data-act="add-find">Find a buyer to add</button></div></div>
    <div class="card flush">${buyers.length ? `<table class="table"><thead><tr><th>Buyer</th><th>List</th><th></th></tr></thead><tbody>${buyers.map((b) => `
      <tr><td><strong>${esc(fullName(b))}</strong><div class="muted small">${esc(fmtPhone(b.phone))}${b.company ? ' &middot; ' + esc(b.company) : ''}</div></td>
        <td><select class="list-pick" data-act="pick" data-id="${b.id}">${listOptions(b.status)}</select>${b.sms_opt_out ? ' <span class="badge red">No texts</span>' : ''}</td>
        <td style="white-space:nowrap"><button class="btn sm" data-act="text" data-id="${b.id}">Text</button> <button class="btn sm" data-act="remove" data-id="${b.id}">Remove</button></td></tr>`).join('')}</tbody></table>`
      : '<div class="empty">No buyers on this deal yet.</div>'}</div>`;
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
    } else if (act === 'toggle') { await put(`/deals/${st.deal.id}`, { status: st.deal.status === 'active' ? 'closed' : 'active' }); await openDeal(st.deal.id); }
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
    } else if (act === 'remove') { await del(`/deals/${st.deal.id}/buyers/${id}`); await openDeal(st.deal.id); }
    else if (act === 'text') ctx.go(`#/inbox?c=${id}`);
  } catch (err) { toast(err.message, 'error'); }
}

export default {
  async mount(r, c, params) {
    root = r; ctx = c;
    st = { deals: [], deal: null, buyers: [], order: 'new' };
    root.innerHTML = `<div class="page-head"><div><h1>Deals</h1><div class="sub">One group of buyers per property, with where each one stands</div><div class="sub" id="synced"></div></div><div class="row"><button class="btn" data-act="sync">Sync now</button><button class="btn primary" data-act="new">New deal</button></div></div>
      <label class="inline small" style="display:flex;margin-bottom:12px"><input type="checkbox" id="smb-auto"> Sync with SendMyBuyer when I open the hub (needs the deal helper on your Mac)</label>
      <label class="inline small" style="display:flex;margin-bottom:12px;gap:8px;align-items:center">Order open deals by <select id="order"><option value="new">Newest first</option><option value="listed">Listed the shortest time first</option><option value="flip">Best flip first (profit % of ARV)</option><option value="rental">Best rental first (cap rate)</option></select></label><div id="body"></div>`;
    root.onclick = onClick;
    root.onchange = async (e) => {
      if (e.target.id === 'smb-auto') {
        try { await put('/settings', { smb_sync_on_open: e.target.checked }); toast(e.target.checked ? 'Deals will sync when you open the hub' : 'Deals will not sync by themselves'); } catch (err) { e.target.checked = !e.target.checked; toast(err.message, 'error'); }
        return;
      }
      if (e.target.id === 'order') { st.order = e.target.value; renderList(); return; }
      if (!e.target.matches('select[data-act=pick]')) return;
      try { await put(`/contacts/${e.target.dataset.id}/list`, { list: e.target.value }); await openDeal(st.deal.id); toast('List updated'); } catch (err) { toast(err.message, 'error'); await openDeal(st.deal.id); }
    };
    const want = Number(params?.get?.('d'));
    if (want) await openDeal(want).catch(() => loadList()); else await loadList();
  },
  unmount() { root.onclick = root.onchange = null; },
};
