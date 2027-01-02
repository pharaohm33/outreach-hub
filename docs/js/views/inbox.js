import { get, post, put, qs, workerUrl, api } from '../api.js';
import { openAcquisitions } from '../acquisitions.js';
import { showContactCard } from './contacts.js';
import { $, esc, fmtPhone, fullName, initials, timeAgo, fmtDateTime, modal, toast, smsInfo, statusBadge, listOptions, LISTS, STATUS_LABELS } from '../util.js';

let st, root, ctx, timer, composeDraft = '';

/** H87: the buyers and approvals waiting on you, at the top of the Inbox (the same list as /followupoverview on Telegram). */
const KIND = { followup: 'Follow-up', reply: 'Reply with details', proposal: 'Answer to a follow-up', suggestion: 'Suggested reply' };
async function loadWaiting() {
  st.waitingAt = Date.now();
  st.waiting = await get('/waiting').then((w) => ({ later: [], sorted: [], today: new Date().toISOString().slice(0, 10), ...w })).catch(() => null);   // the defaults: the page updates before the Worker is pasted
  renderWaiting();
}
function renderWaiting() {
  const box = $('#waiting', root), w = st.waiting;
  if (!box) return;
  if (!w || (!w.unanswered.length && !w.approvals.length && !w.later.length && !w.sorted.length)) { box.innerHTML = ''; return; }
  const deals = Object.keys(w.by_deal).length, hot = w.unanswered.filter((u) => u.hot).length;
  const row = (who, deal, at, words, note, buttons, idea) => `<div class="row" style="gap:8px;align-items:flex-start;flex-wrap:wrap;padding:8px 0;border-top:1px solid var(--line)"><div style="flex:1;min-width:220px"><b>${esc(who)}</b>${deal ? ` · ${esc(deal)}` : ''} <span style="color:var(--muted)">${at ? timeAgo(at) : ''}</span><div style="white-space:pre-wrap">${esc(String(words).slice(0, 400))}</div>${note ? `<div style="color:var(--muted)">${esc(note)}</div>` : ''}${idea}</div>${buttons}</div>`;
  const common = (id) => `<button class="btn sm" data-act="w-open" data-id="${id}">Open</button> <button class="btn sm" data-act="w-note" data-id="${id}">Note</button>`;
  const tomorrow = new Date(Date.parse(w.today) + 86400000).toISOString().slice(0, 10);
  const later = (id) => `<label style="display:inline-flex;gap:4px;align-items:center;font-size:12px;color:var(--muted)">Later <input type="date" data-later="${id}" min="${tomorrow}" style="width:auto"></label>`;
  const skip = (id) => `<button class="btn sm" data-act="w-mine" data-id="${id}" title="Nothing is sent. Off this list until they text again">Skip</button>`;
  const idea = (id) => {
    const x = w.sorted.find((y) => y.contact_id === id);
    return x ? `<div style="font-size:13px">🧠 ${esc(x.saying)}: ${esc(x.why)}${x.action === 'now' ? '' : ` <button class="btn sm" data-act="w-use" data-id="${id}">Use it</button>`}</div>` : '';
  };
  const person = (u, mark) => row(`${mark}${u.who}`, [u.deal, u.label].filter(Boolean).join(' · '), u.at, u.words || '', u.note, `${common(u.contact_id)} ${later(u.contact_id)} ${skip(u.contact_id)}`, idea(u.contact_id));
  const due = w.later.filter((x) => x.due), coming = w.later.filter((x) => !x.due);
  const listed = new Set([...w.unanswered, ...w.later].map((x) => x.contact_id));
  const title = (text) => `<div style="margin-top:10px;font-weight:600">${text}</div>`;
  const groups = [...new Set(coming.map((x) => x.label))].map((label) => title(`🗓 Later · ${esc(label)}`) + coming.filter((x) => x.label === label).map((x) => row(x.who, [x.deal, `on ${x.date}`].filter(Boolean).join(' · '), 0, '', x.note, `${common(x.contact_id)} ${later(x.contact_id)} ${skip(x.contact_id)}`, '')).join('')).join('');
  const others = w.sorted.filter((x) => !listed.has(x.contact_id)).map((x) => row(x.who, x.deal, 0, '', '', `${common(x.contact_id)} ${later(x.contact_id)} ${skip(x.contact_id)}`, idea(x.contact_id))).join('');
  box.innerHTML = `<div class="card" style="margin-bottom:12px"><button class="btn" data-act="w-toggle" aria-expanded="${!!st.showWaiting}">⏳ Waiting on you: ${due.length ? `📅 ${due.length} for today · ` : ''}${w.unanswered.length} unanswered${hot ? ` (🔥 ${hot} wants to buy)` : ''} · ${w.approvals.length} approval${w.approvals.length === 1 ? '' : 's'} on ${deals} deal${deals === 1 ? '' : 's'}${coming.length ? ` · ${coming.length} later` : ''} ${st.showWaiting ? '▴' : '▾'}</button>
    ${st.showWaiting ? `<div style="max-height:420px;overflow:auto;margin-top:8px"><button class="btn sm" data-act="w-sort" title="Sends your notes and the last few texts to DeepSeek, with phone numbers, emails and addresses removed. Nothing changes until you choose">🧠 Sort my notes</button>
      ${due.map((u) => person(u, '📅 ')).join('')}
      ${w.unanswered.map((u) => person(u, u.hot ? '🔥 ' : '')).join('')}
      ${w.approvals.map((a, i) => row(a.who, [a.deal, KIND[a.kind]].filter(Boolean).join(' · '), a.at, a.draft, a.note, `${common(a.contact_id)}${['followup', 'reply'].includes(a.kind) ? ` <button class="btn sm primary" data-act="w-send" data-i="${i}">Send</button>` : ''} <button class="btn sm" data-act="w-skip" data-i="${i}">Skip</button>`, '')).join('')}
      ${others}${groups}</div>` : ''}</div>`;
}
async function setLaterDay(id, date, cat) {
  await post(`/contacts/${id}/later`, { date, cat });
  toast(`Set for ${date}`, 'success');
  await loadWaiting();
}
async function useIdea(id) {
  const x = st.waiting.sorted.find((y) => y.contact_id === id);
  if (x.action === 'skip') { await post(`/contacts/${id}/handled`, {}); await loadWaiting(); } else await setLaterDay(id, x.date, x.cat);
}
async function sortMine(button) {
  button.disabled = true;
  button.textContent = 'Reading your notes…';
  try { const r = await post('/waiting/sort', {}); toast(r.sorted ? `Sorted ${r.sorted}. Nothing changes until you choose.` : 'Nothing to sort', 'success'); }
  finally { await loadWaiting(); }
}
async function decide(i, send) {
  const a = st.waiting.approvals[i];
  if (send && !confirm(`Send this text to ${a.who}?\n\n${a.draft}`)) return;
  if (a.kind === 'followup') await post(`/deals/${a.deal_id}/nudges/${a.contact_id}`, { action: send ? 'send' : 'skip' });
  else if (a.kind === 'reply') await post(`/replies/${a.id}/${send ? 'approve' : 'skip'}`, {});
  else await post(a.kind === 'proposal' ? `/proposals/${a.id}/answer` : `/suggestions/${a.id}/skip`, {});   // dismissed: nothing is sent
  toast(send ? 'Queued to send' : 'Skipped, nothing sent', 'success');
  await loadWaiting();
}
async function note(id) {
  const text = prompt('Note on this person (saved on their contact card):');
  if (!text?.trim()) return;
  await post(`/contacts/${id}/note`, { text });
  toast('Note saved', 'success');
  await loadWaiting();
}
async function loadConvs() {
  if (!st.deals || Date.now() - (st.dealsAt || 0) > 60000) { st.deals = await get('/deals').catch(() => st.deals || []); st.dealsAt = Date.now(); }
  st.convs = await get(st.read === 'starred' ? `/conversations?scope=all&starred=1&limit=${st.limit}` : `/conversations?scope=${st.scope}&limit=${st.limit}`);
  syncFilters();
  renderList();
  syncBadge();
}

/** The tag and deal pickers only list what is actually in your conversations, and keep your choice when the list reloads. */
function syncFilters() {
  const tags = [...new Set(st.convs.flatMap((c) => c.tags || []))].sort((a, b) => a.localeCompare(b));
  const dealIds = new Set(st.convs.flatMap((c) => [c.deal_id, ...(c.deal_ids || [])].filter(Boolean)));
  const deals = (st.deals || []).filter((d) => dealIds.has(d.id));
  const fill = (id, first, items, cur) => { const el = $('#' + id, root); if (!el) return; el.innerHTML = `<option value="">${first}</option>` + items.map(([v, l]) => `<option value="${esc(String(v))}" ${String(v) === String(cur) ? 'selected' : ''}>${esc(l)}</option>`).join(''); };
  fill('tag-filter', 'Any tag', tags.map((t) => [t, t]), st.tag);
  fill('deal-filter', 'Any deal', deals.map((d) => [d.id, dealLabel(d) || d.name]), st.dealF);
}

const SCOPE_NOTE = {
  recent: '<b>Reminder:</b> this Inbox shows replies, plus the last 10 texts you sent so you can see sending is working. Every other text is still saved but not listed here. Pick <b>Everything texted</b> in the first menu to see them all.',
  replied: '<b>Reminder:</b> showing only people who replied, are unread or on a list. The last-10-sent view is off. Pick <b>Replies + last 10 sent</b> to watch texts going out.',
  all: '<b>Reminder:</b> showing every thread you have texted. Pick <b>Replies + last 10 sent</b> for the usual Inbox.',
};
function renderList() {
  const note = $('#inbox-note', root);
  if (note) note.innerHTML = SCOPE_NOTE[st.scope] || '';
  const el = $('#convs', root);
  if (!el) return;
  const q = st.filter.toLowerCase();
  const hits = st.hits || new Map();
  const list = st.convs.filter((c) => (!q || (fullName(c) + c.phone).toLowerCase().includes(q) || hits.has(c.id)) && (!st.list || (st.list === 'none' ? !LISTS.includes(c.status) : c.status === st.list)) && (!st.read || (st.read === 'starred' ? c.starred : st.read === 'unread' ? c.unread > 0 : !c.unread))
    && (!st.tag || (c.tags || []).includes(st.tag)) && (!st.dealF || c.deal_id === Number(st.dealF) || (c.deal_ids || []).includes(Number(st.dealF))));
  el.innerHTML = list.length ? list.map((c) => `
    <div class="conv ${c.id === st.active ? 'active' : ''} ${c.unread ? 'unread' : ''}" data-id="${c.id}">
      <span class="avatar">${esc(initials(c))}</span>
      <div class="meta"><div class="top"><span class="name">${esc(fullName(c))}</span><span class="muted small">${timeAgo(c.last_message_at)}</span></div>
      <div class="last">${q && hits.get(c.id) ? 'Matches: ' + esc(hits.get(c.id)) : (c.last_dir === 'out' ? 'You: ' : '') + esc(c.last_body || '')}</div>${LISTS.includes(c.status) || c.deal_id ? `<div class="list-tag">${LISTS.includes(c.status) ? statusBadge(c.status) : ''} ${c.deal_id ? dealTag(c.deal_id) : ''}</div>` : ''}</div>
      ${c.unread ? `<span class="pill">${c.unread}</span>` : ''}
      <button class="readbtn" data-act="toggle-star" data-id="${c.id}" style="color:${c.starred ? '#e8a400' : 'var(--muted)'}" title="${c.starred ? 'Starred' + (c.star_why ? ': ' + esc(c.star_why) : '') + '. Tap to take it off' : 'Star this buyer'}" aria-label="${c.starred ? 'Take the star off' : 'Star this buyer'}">${c.starred ? '\u2605' : '\u2606'}</button>
      <button class="readbtn" data-act="toggle-read" data-id="${c.id}" title="${c.unread ? 'Mark as read' : 'Mark as unread'}" aria-label="${c.unread ? 'Mark as read' : 'Mark as unread'}">${c.unread ? '\u2713' : '\u25CF'}</button></div>`).join('') + (st.convs.length >= st.limit && !q ? '<div style="padding:10px;text-align:center"><button class="btn sm" data-act="more">Show more</button></div>' : '')
    : `<div class="empty">${st.scope !== 'all' && !q && !st.list && !st.tag && !st.dealF && !st.read ? 'Nothing here yet. Switch to Everything texted to see every text you sent.' : st.read === 'unread' && !q && !st.list && !st.tag && !st.dealF ? 'Nothing unread. You are all caught up.' : q || st.list || st.read || st.tag || st.dealF ? 'No matches.' : 'No conversations yet. Send a message from Contacts, or run a campaign.'}</div>`;
}

async function openThread(id, { keepScroll = false } = {}) {
  st.active = id;
  const r = await get(`/contacts/${id}/messages`);
  if (st.active !== id) return;
  const sig = (t) => (t ? t.messages.map((m) => m.id + m.status).join() + t.contact.sms_opt_out + t.contact.status : '');
  const unchanged = keepScroll && sig(st.thread) === sig(r) && st.thread.contact.id === id;
  st.thread = r;
  if (!unchanged) renderThread(keepScroll);
  if (r.contact.unread) {
    post(`/contacts/${id}/read`).then(() => { const c = st.convs.find((x) => x.id === id); if (c) c.unread = 0; renderList(); syncBadge(); });
  }
  renderList();
}

/** The nav badge counts conversations with something unread. */
function syncBadge() {
  ctx.unread = st.convs.filter((c) => c.unread).length;
  ctx.refreshNav?.();
  const b = $('#read-all', root);
  if (b) b.disabled = !ctx.unread;
}
async function markAllRead(btn) {
  btn.disabled = true;
  try {
    const r = await post('/conversations/read-all');
    st.convs.forEach((c) => { c.unread = 0; });
    if (st.thread) st.thread.contact.unread = 0;
    renderList(); syncBadge();
    toast(r.marked ? `Marked ${r.marked} conversation${r.marked === 1 ? '' : 's'} as read` : 'Everything was already read', 'success');
  } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
}
/** Closes the conversation (otherwise opening it would mark it read again) and puts it back as unread. */
/** A short label for the deal a buyer was texted about, like "PA-3 (Condo) Townhouse Asking $95k": the deal's code, its property type and its asking price. */
const shortMoney = (n) => (n >= 1e6 ? '$' + +(n / 1e6).toFixed(2) + 'M' : n >= 1000 ? '$' + Math.round(n / 1000) + 'k' : n > 0 ? '$' + n : '');
function dealLabel(d) {
  if (!d) return '';
  const code = String(d.name || '').split(' \u00b7 ')[0];
  // a dead deal shrinks to its code, "(Dead)" and the day it died: "PA-3 (Dead) Dec 10"
  if (d.status && d.status !== 'active') return `${code.replace(/\s*\([^)]*\)\s*$/, '')} (Dead)${d.closed_at > 0 ? ' ' + new Date(d.closed_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''}`;
  return [code, d.asset_type, d.price > 0 ? 'Asking ' + shortMoney(Number(d.price)) : ''].filter(Boolean).join(' ');
}
/** "9:19pm Eastern where the deal is (6:19pm for you)" and whether texts can go out now, so you never have to work out the time zone. */
function dealClock(t) {
  if (!t) return '';
  const mine = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(' ', '').toLowerCase();
  return `${t.local_now} ${t.tz_name} there (${mine} for you)${t.rule ? (t.open ? ' \u00b7 inside texting hours' : ` \u00b7 outside texting hours, opens ${t.opens}`) : ''}`;
}
const dealTag = (id) => { const l = dealLabel((st.deals || []).find((d) => d.id === id)); return l ? `<span class="badge deal-tag" title="The deal they were texted about">${esc(l)}</span>` : ''; };

/** Pictures and videos a buyer texted: shown small, tap to open full size. The file is served by your Worker through a long private link. */
function mediaHtml(raw) {
  let items = [];
  try { items = JSON.parse(raw) || []; } catch { items = []; }
  return items.filter((x) => !/^(text\/|application\/smil)/i.test(x.t || '')).map((x) => {      // an MMS also carries a tiny text part: not worth a link
    const u = `${workerUrl()}/mm/${encodeURIComponent(x.k)}`;
    return /^image\//i.test(x.t || '') || !x.t ? `<a href="${u}" target="_blank" rel="noopener"><img src="${u}" alt="Picture they sent" style="max-width:240px;max-height:240px;border-radius:8px;display:block;margin-bottom:4px"></a>`
      : `<a href="${u}" target="_blank" rel="noopener">Open ${esc(String(x.t).split('/')[0] || 'attachment')} they sent</a><br>`;
  }).join('');
}
/** Searches what was said (not just names and numbers) on the Worker, a moment after you stop typing. */
let searchTimer, searchSeq = 0;
function searchMessages() {
  clearTimeout(searchTimer);
  const q = st.filter.trim();
  if (q.length < 2) { st.hits = new Map(); renderList(); return; }
  const seq = ++searchSeq;
  searchTimer = setTimeout(async () => {
    try {
      const rows = await get('/conversations' + qs({ q }));
      if (seq !== searchSeq) return;
      st.hits = new Map(rows.map((r) => [r.id, r.hit || '']));
      for (const r of rows) if (!st.convs.some((c) => c.id === r.id)) st.convs.push(r);
      renderList();
    } catch { /* the local name/number filter still works */ }
  }, 250);
}

/** Acquisitions: your text to a listing agent about a property you found, filled in for this contact and put in the text box. */
function openAcq() {
  if (!st.thread) return;
  openAcquisitions(st.thread.contact, (text) => { const ta = $('#body', root); ta.value = text; updateSeg(); ta.focus(); });
}

/** Snippets: saved messages (like GoHighLevel). Click one and it is filled in for this buyer (their name, and the deal's words, zip, full address and deadline) and put in the text box for you to read and send. */
async function openSnippets() {
  if (!st.thread) return;
  const contactId = st.active;
  let snippets = await get('/snippets');
  let dealId = '';
  const m = modal({ title: 'Snippets', wide: true, body: '<div id="sn-body"></div>', actions: [{ label: 'Close' }] });
  const box = m.$('#sn-body');
  const draw = () => {
    box.innerHTML = `<div class="muted small" style="margin-bottom:8px">Pick one to put it in the text box (nothing is sent). It fills in their name and, for a deal, the deal's details.</div>
      <label class="small">Deal <select id="sn-deal"><option value="">Their deal (automatic)</option></select></label>
      <div id="sn-list" style="margin-top:8px">${snippets.map((x) => `<div class="card" style="padding:10px;margin-bottom:8px">
        <div class="row"><strong>${esc(x.name)}</strong><span class="spacer"></span>
          <button class="btn sm primary" data-use="${x.id}">Use</button><button class="btn sm" data-edit="${x.id}">Edit</button><button class="btn sm danger" data-del="${x.id}">Delete</button></div>
        <div class="muted small" style="white-space:pre-wrap;margin-top:6px;max-height:84px;overflow:hidden">${esc(x.body)}</div></div>`).join('') || '<div class="empty">No snippets yet.</div>'}</div>
      <div class="card" style="padding:10px"><strong class="small">New snippet</strong>
        <input id="sn-name" placeholder="Name, e.g. Follow-up with address" style="margin:6px 0">
        <textarea id="sn-text" rows="4" placeholder="Hi {{first_name}}, ... You can use {{first_name}}, {{type}}, {{city}}, {{state}}, {{zip}}, {{price}}, {{arv}}, {{rehab}}, {{numbers}}, {{extras}}, {{link}}"></textarea>
        <div class="row" style="margin-top:6px"><button class="btn sm primary" data-save>Save snippet</button></div></div>`;
    get('/deals').then((ds) => {
      const sel = m.$('#sn-deal');
      if (!sel) return;
      sel.insertAdjacentHTML('beforeend', ds.filter((d) => d.status === 'active').map((d) => `<option value="${d.id}">${esc(d.name)}</option>`).join(''));
      sel.value = dealId; sel.onchange = () => { dealId = sel.value; };
    }).catch(() => {});
  };
  draw();
  box.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    try {
      if (b.dataset.use) {
        const r = await post('/snippets/render', { id: Number(b.dataset.use), contact_id: contactId, deal_id: dealId ? Number(dealId) : undefined });
        const ta = $('#body', root);
        ta.value = r.text; updateSeg(); ta.focus();
        if (r.deal) toast(`Filled in for ${r.deal.name}. Read it, then press Send.`, 'success');
        if (r.warnings?.length) toast(r.warnings[0], 'info');
        m.close();
      } else if (b.dataset.del) {
        if (!confirm('Delete this snippet?')) return;
        await api('DELETE', `/snippets/${b.dataset.del}`);
        snippets = await get('/snippets'); draw();
      } else if (b.dataset.edit) {
        const x = snippets.find((q) => String(q.id) === b.dataset.edit);
        m.$('#sn-name').value = x.name; m.$('#sn-text').value = x.body; m.$('[data-save]').dataset.save = String(x.id);
        m.$('[data-save]').textContent = 'Save changes';
      } else if ('save' in b.dataset) {
        const name = m.$('#sn-name').value.trim(), text = m.$('#sn-text').value.trim();
        if (!name || !text) { toast('Give it a name and a message', 'error'); return; }
        if (b.dataset.save) await put(`/snippets/${b.dataset.save}`, { name, body: text }); else await post('/snippets', { name, body: text });
        snippets = await get('/snippets'); draw();
      }
    } catch (err) { toast(err.message, 'error'); }
  };
}

async function putBack() {
  const id = st.active;
  if (!id || !confirm('Put this person back on texts? Do this only if they did not really ask us to stop (a heart or thumbs up reaction is not a stop).')) return;
  try {
    const c = await post(`/contacts/${id}/opt-in`, {});
    if (st.active === id) { st.thread.contact = c; renderThread(true); }
    const row = st.convs.find((x) => x.id === id);
    if (row) { row.sms_opt_out = 0; row.status = c.status; }
    renderList();
    toast('Back on texts', 'success');
  } catch (e) { toast(e.message, 'error'); }
}
/** The star: walkthrough requests and offers get one by themselves; you take it off when an offer is denied or too low. */
async function toggleStar(id) {
  const row = st.convs.find((x) => x.id === id), open = st.thread && st.active === id ? st.thread.contact : null;
  const on = !(open || row)?.starred;
  await put(`/contacts/${id}`, { starred: on });
  for (const c of [row, open]) if (c) { c.starred = on ? 1 : 0; c.star_why = ''; }
  renderList();
  if (open) renderThread(true);
}
/** The little button on a row: unread -> read, read -> unread. */
async function toggleRead(id) {
  const c = st.convs.find((x) => x.id === id);
  if (!c) return;
  try {
    if (c.unread) {
      await post(`/contacts/${id}/read`);
      c.unread = 0;
      if (st.thread && st.active === id) st.thread.contact.unread = 0;
    } else if (st.active === id) {
      return markUnread();   // an open conversation is closed first, or opening it again would mark it read
    } else {
      await post(`/contacts/${id}/unread`);
      c.unread = 1;
    }
    renderList(); syncBadge();
  } catch (e) { toast(e.message, 'error'); }
}
async function markUnread() {
  const id = st.active;
  if (!id) return;
  try {
    await post(`/contacts/${id}/unread`);
    const c = st.convs.find((x) => x.id === id);
    if (c) c.unread = c.unread || 1;
    st.thread = null; st.active = null;
    renderThread(); renderList(); syncBadge();
    toast('Marked as unread', 'success');
  } catch (e) { toast(e.message, 'error'); }
}

function statusMark(m) {
  if (m.direction !== 'out') return '';
  const map = { queued: 'Queued', sending: 'Sending', sent: 'Sent', delivered: 'Delivered', failed: 'Failed', undelivered: 'Not delivered' };
  return ` &middot; ${map[m.status] || m.status}${m.error ? ` (${esc(m.error)})` : ''}`;
}

function renderThread(keepScroll) {
  const el = $('#thread', root);
  $('.split', root).classList.toggle('has-thread', !!st.thread);
  if (!st.thread) { el.innerHTML = '<div class="empty" style="margin:auto">Select a conversation</div>'; return; }
  const { contact: c, messages } = st.thread;
  const prev = $('.msgs', el);
  const atBottom = !prev || prev.scrollHeight - prev.scrollTop - prev.clientHeight < 60;
  const draft = $('textarea', el)?.value ?? composeDraft;
  el.innerHTML = `
    <div class="thread-head">
      <button class="btn sm back" data-act="back" style="display:none">&larr;</button>
      <button type="button" class="who" data-act="card" title="Open their contact card">
      <span class="avatar">${esc(initials(c))}</span>
      <div><strong>${esc(fullName(c))}</strong><div class="muted small">${esc(fmtPhone(c.phone))}${c.company ? ' &middot; ' + esc(c.company) : ''}</div>${c.deal_id ? `<div style="margin-top:3px">${dealTag(c.deal_id)} <span class="muted small" title="Time where the deal is">\u{1F552} ${esc(dealClock((st.deals || []).find((d) => d.id === c.deal_id)?.time))}</span></div>` : ''}</div>
      </button>
      <span class="spacer"></span>
      ${c.sms_opt_out ? '<span class="badge red">Opted out</span><button class="btn sm" data-act="optin" title="Wrongly marked? Put them back on texts">Put back on texts</button>' : ''}
      <button class="btn sm" data-act="toggle-star" data-id="${c.id}" title="${c.star_why ? esc(c.star_why) : 'Walkthrough requests and offers are starred by themselves'}">${c.starred ? '\u2605 Starred' : '\u2606 Star'}</button>
      <button class="btn sm" data-act="unread" title="Mark this conversation unread again">Mark unread</button>
      <button class="btn sm" data-act="deals">${(c.deal_ids || []).length ? 'Deals (' + c.deal_ids.length + ')' : 'Add to deal'}</button>
      <select class="list-pick" id="list-pick" aria-label="Put on a list">${listOptions(c.status)}</select>
      <button class="btn sm" data-act="call" ${c.dnc ? 'disabled' : ''}>Call</button>
    </div>
    <div class="msgs">${messages.length ? messages.map((m) => `
      <div class="msg ${m.direction === 'out' ? 'out' : ''} ${m.status === 'failed' || m.status === 'undelivered' ? 'failed' : ''}">${m.media ? mediaHtml(m.media) : ''}${m.media && m.body === '[media message]' ? '' : esc(m.body)}
        <div class="when">${fmtDateTime(m.created_at)}${statusMark(m)}</div></div>`).join('') : '<div class="empty" style="margin:auto">No messages yet. Say hello below.</div>'}</div>
    <div class="composer">
      <div style="flex:1"><textarea id="body" rows="1" placeholder="${c.sms_opt_out ? 'This contact opted out of texts' : (window.matchMedia('(max-width: 900px)').matches ? 'Write a message' : 'Write a message (Enter makes a new line; press Send to send)')}" ${c.sms_opt_out ? 'disabled' : ''}></textarea>
        <div class="muted small" id="seg"></div></div>
      <button class="btn" data-act="acquisitions" title="Your acquisitions text to a listing agent, filled in for this person">Acquisitions</button>
      <button class="btn" data-act="snippets" title="Saved messages you drop in with one click">Snippets</button>
      <button class="btn primary" data-act="send" ${c.sms_opt_out ? 'disabled' : ''}>Send</button>
    </div>`;
  const ta = $('#body', el);
  ta.value = draft;
  updateSeg();
  const msgs = $('.msgs', el);
  if (!keepScroll || atBottom) msgs.scrollTop = msgs.scrollHeight;
  else if (prev) msgs.scrollTop = prev.scrollTop;
  if (window.matchMedia('(max-width: 900px)').matches) $('.back', el).style.display = '';
}

function updateSeg() {
  const ta = $('#body', root);
  if (!ta) return;
  composeDraft = ta.value;
  const i = smsInfo(ta.value);
  $('#seg', root).textContent = i.len ? `${i.len} characters, ${i.segments} message part${i.segments === 1 ? '' : 's'}${i.unicode ? ' (special characters shorten each part)' : ''}` : '';
  ta.style.height = 'auto';
  ta.style.height = Math.min(ta.scrollHeight, 140) + 'px';
}

async function send() {
  const ta = $('#body', root);
  const body = ta.value.trim();
  if (!body || !st.thread) return;
  const btn = $('[data-act=send]', root);
  btn.disabled = true;
  try {
    const m = await post(`/contacts/${st.active}/messages`, { body });
    composeDraft = '';
    ta.value = '';
    updateSeg();
    if (m.status === 'failed') toast(`Not sent: ${m.error}`, 'error');
    await openThread(st.active);
    await loadConvs();
  } catch (e) { toast(e.message, 'error'); } finally { btn.disabled = false; }
}

async function pickDeals() {
  const id = st.active;
  const all = (await get('/deals')).filter((d) => d.status === 'active' || (st.thread.contact.deal_ids || []).includes(d.id));
  if (!all.length) { toast('No deals yet. Create one on the Deals page first.'); return; }
  const have = new Set(st.thread.contact.deal_ids || []);
  const m = modal({
    title: 'Deals for this buyer',
    body: all.map((d) => `<label class="inline" style="display:flex;gap:8px;margin:8px 0"><input type="checkbox" value="${d.id}" ${have.has(d.id) ? 'checked' : ''}> ${esc(d.name)}${d.status === 'active' ? '' : ' (closed)'}</label>`).join(''),
    actions: [{ label: 'Cancel' }, { label: 'Save', kind: 'primary', onClick: async () => {
      const ids = [...m.el.querySelectorAll('input:checked')].map((x) => Number(x.value));
      const r = await put(`/contacts/${id}/deals`, { deal_ids: ids });
      if (st.active === id) { st.thread.contact.deal_ids = r.deal_ids; renderThread(true); }
      toast('Deals updated', 'success');
    } }],
  });
}

function newConversation() {
  const m = modal({
    title: 'New message', body: '<label>Find a contact<input id="find" placeholder="Name or phone" autofocus></label><div id="hits"></div>',
    actions: [{ label: 'Close' }],
    onOpen: (m2) => {
      let t;
      m2.$('#find').oninput = (e) => {
        clearTimeout(t);
        t = setTimeout(async () => {
          const r = await get('/contacts' + qs({ q: e.target.value, limit: 8 }));
          m2.$('#hits').innerHTML = r.contacts.map((c) => `<div class="conv" data-id="${c.id}"><span class="avatar">${esc(initials(c))}</span><div class="meta"><div class="name">${esc(fullName(c))}</div><div class="last">${esc(fmtPhone(c.phone))}</div></div></div>`).join('') || '<div class="muted">No matches</div>';
        }, 200);
      };
      m2.$('#hits').onclick = (e) => {
        const row = e.target.closest('.conv');
        if (row) { m2.close(); openThread(Number(row.dataset.id)); }
      };
    },
  });
  return m;
}

export default {
  async mount(r, c, params) {
    root = r; ctx = c;
    st = { convs: [], active: null, thread: null, filter: '', list: '', read: '', tag: '', dealF: '', scope: 'recent', limit: 300 };
    composeDraft = '';
    root.innerHTML = `
      <div class="page-head"><div><h1>Inbox</h1><div class="sub">Two-way texting with your contacts</div></div><button class="btn primary" data-act="new">New message</button></div>
      <div id="waiting"></div>
      <div class="alert" id="inbox-note" style="margin-bottom:12px;background:var(--panel-2);color:var(--text);border-color:var(--line)"></div>
      <div class="card flush"><div class="split">
        <div class="conv-list"><div style="padding:10px"><div class="row" style="gap:6px;margin-bottom:8px"><input type="search" id="filter" placeholder="Search names, numbers and messages" style="flex:1"><button class="btn sm" data-act="read-all" id="read-all" title="Mark every conversation as read">Mark all read</button></div>
          <div class="filters">
          <select id="scope-filter" aria-label="Which conversations"><option value="recent">Replies + last 10 sent</option><option value="replied">Replied, unread or on a list</option><option value="all">Everything texted</option></select>
          <select id="read-filter" aria-label="Show read or unread"><option value="">Read and unread</option><option value="unread">Unread only</option><option value="read">Read only</option><option value="starred">\u2605 Starred only</option></select>
          <select id="tag-filter" aria-label="Show one tag"><option value="">Any tag</option></select>
          <select id="deal-filter" aria-label="Show one deal"><option value="">Any deal</option></select>
          <select id="list-filter" aria-label="Show a list"><option value="">All conversations</option><option value="none">No list</option>${LISTS.map((k) => `<option value="${k}">${STATUS_LABELS[k]}</option>`).join('')}</select></div></div><div id="convs"></div></div>
        <div class="thread" id="thread"></div>
      </div></div>`;
    root.onclick = (e) => {
      const sb = e.target.closest('[data-act="toggle-star"]');
      if (sb) return toggleStar(Number(sb.dataset.id)).catch((x) => toast(x.message, 'error'));
      const rb = e.target.closest('[data-act="toggle-read"]');
      if (rb) return toggleRead(Number(rb.dataset.id));
      const conv = e.target.closest('.conv[data-id]');
      if (conv && conv.closest('#convs')) return openThread(Number(conv.dataset.id)).catch((x) => toast(x.message, 'error'));
      const b = e.target.closest('[data-act]');
      if (!b) return;
      if (b.dataset.act === 'send') send();
      else if (b.dataset.act === 'new') newConversation();
      else if (b.dataset.act === 'deals') pickDeals();
      else if (b.dataset.act === 'read-all') markAllRead(b);
      else if (b.dataset.act === 'unread') markUnread();
      else if (b.dataset.act === 'snippets') openSnippets();
      else if (b.dataset.act === 'acquisitions') openAcq();
      else if (b.dataset.act === 'more') { st.limit += 300; loadConvs().catch((x) => toast(x.message, 'error')); }
      else if (b.dataset.act === 'optin') putBack();
      else if (b.dataset.act === 'card') showContactCard(st.thread.contact, { deals: st.deals || [], onSaved: async () => { await openThread(st.active); await loadConvs(); } });
      else if (b.dataset.act === 'call') ctx.go(`#/dialer?c=${st.active}`);
      else if (b.dataset.act === 'w-toggle') { st.showWaiting = !st.showWaiting; renderWaiting(); }
      else if (b.dataset.act === 'w-open') openThread(Number(b.dataset.id)).then(() => $('#thread', root)?.scrollIntoView({ block: 'nearest' })).catch((x) => toast(x.message, 'error'));
      else if (b.dataset.act === 'w-sort') sortMine(b).catch((x) => toast(x.message, 'error'));
      else if (b.dataset.act === 'w-use') useIdea(Number(b.dataset.id)).catch((x) => toast(x.message, 'error'));
      else if (b.dataset.act === 'w-note') note(Number(b.dataset.id)).catch((x) => toast(x.message, 'error'));
      else if (b.dataset.act === 'w-mine') post(`/contacts/${b.dataset.id}/handled`, {}).then(loadWaiting).catch((x) => toast(x.message, 'error'));
      else if (b.dataset.act === 'w-send' || b.dataset.act === 'w-skip') decide(Number(b.dataset.i), b.dataset.act === 'w-send').catch((x) => toast(x.message, 'error'));
      else if (b.dataset.act === 'back') { st.thread = null; st.active = null; renderThread(); renderList(); }
    };
    root.onchange = async (e) => {
      if (e.target.dataset.later) { if (e.target.value) await setLaterDay(Number(e.target.dataset.later), e.target.value).catch((x) => toast(x.message, 'error')); }
      else if (e.target.id === 'list-filter') { st.list = e.target.value; renderList(); }
      else if (e.target.id === 'scope-filter') { st.scope = e.target.value; await loadConvs().catch((x) => toast(x.message, 'error')); }
      else if (e.target.id === 'read-filter') { const was = st.read; st.read = e.target.value; if (st.read === 'starred' || was === 'starred') await loadConvs().catch((x) => toast(x.message, 'error')); else renderList(); }
      else if (e.target.id === 'tag-filter') { st.tag = e.target.value; renderList(); }
      else if (e.target.id === 'deal-filter') { st.dealF = e.target.value; renderList(); }
      else if (e.target.id === 'list-pick' && st.thread) {
        const id = st.active, pick = e.target;
        pick.disabled = true;
        try {
          const c = await put(`/contacts/${id}/list`, { list: pick.value });
          if (st.active === id) { st.thread.contact = c; renderThread(true); }
          const row = st.convs.find((x) => x.id === id);
          if (row) row.status = c.status;
          renderList();
          toast(pick.value ? `Moved to ${STATUS_LABELS[pick.value]}` : 'Taken off its list');
        } catch (err) { toast(err.message, 'error'); await openThread(id); }
      }
    };
    root.oninput = (e) => {
      if (e.target.id === 'body') updateSeg();
      else if (e.target.id === 'filter') { st.filter = e.target.value; renderList(); searchMessages(); }
    };
    root.onkeydown = (e) => {
      // Enter makes a new line; a text only goes out when you press the Send button
    };
    renderThread();
    st.showWaiting = params.get('waiting') === '1';   // the link /followupoverview sends opens the list
    await loadConvs();
    await loadWaiting();
    const want = Number(params.get('c'));
    if (want) await openThread(want);
    // the Contacts page opens a conversation straight into the Acquisitions text or the deal snippets (Dispositions)
    if (want && st.thread?.contact.id === want && !st.thread.contact.sms_opt_out) { const how = params.get('do'); if (how === 'acq') openAcq(); else if (how === 'disp') openSnippets();
      // H79: the Land Offers screen hands over a text to read and send
      else if (how === 'draft' && sessionStorage.getItem('inboxDraft')) { const ta = $('#body', root); ta.value = sessionStorage.getItem('inboxDraft'); sessionStorage.removeItem('inboxDraft'); updateSeg(); ta.focus(); } }
    // Every 10 seconds ask a tiny question ("anything new?"); reload the lists only when something changed, and at least once a minute (to catch delivery updates).
    let seen = '', quiet = 0;
    timer = setInterval(async () => {
      if (document.hidden) return;
      try {
        const p = await get('/pulse'), sig = `${p.unread}:${p.msg_max}`;
        if (sig === seen && ++quiet < 6) return;
        seen = sig; quiet = 0;
        await loadConvs();
        if (Date.now() - st.waitingAt > 300000) await loadWaiting();   // the list is a bigger question: every 5 minutes, and after anything you do in it
        if (st.active) await openThread(st.active, { keepScroll: true });
      } catch { /* retry next tick */ }
    }, 10000);
  },
  unmount() { clearInterval(timer); root.onclick = root.onchange = root.oninput = root.onkeydown = null; },
};
