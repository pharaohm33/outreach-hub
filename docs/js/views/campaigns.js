import { get, post, put, qs } from '../api.js';
import { SORTS, savedSort, saveSort, sortDeals, dealBrief, filterDeals, placeSelectHtml } from '../dealsort.js';
import { stateOfNumber } from '../areacodes.js';
import { mountNudges } from '../nudges.js';
import { $, esc, fmtPhone, fmtDateTime, mergeFields, smsInfo, confirmDialog, toast, modal, STATUS_LABELS } from '../util.js';

let st, root, ctx, timer;
const UNITS = [[1, 'minutes'], [60, 'hours'], [1440, 'days']];
const fuRow = (n, unit, body = '') => `<div class="fu card" style="padding:12px;margin-bottom:8px;background:var(--panel-2)">
  <div class="row" style="margin-bottom:8px"><span>Wait</span>
    <input class="fu-n" type="number" min="1" value="${n}" style="width:72px">
    <select class="fu-u" style="width:auto">${UNITS.map(([v, l]) => `<option value="${v}" ${v === unit ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <span class="muted small">after the previous text, then send:</span><span class="spacer"></span>
    <button type="button" class="icon-btn" data-act="rm-fu" aria-label="Remove follow-up">&times;</button></div>
  <textarea class="fu-body" rows="3" placeholder="Hi {{first_name}}, just following up...">${body}</textarea></div>`;
function readFollowups(root) {
  return [...root.querySelectorAll('.fu')].map((el) => ({
    delay_minutes: (Number(el.querySelector('.fu-n').value) || 0) * Number(el.querySelector('.fu-u').value),
    body: el.querySelector('.fu-body').value.trim(),
    label: (() => { const n = el.querySelector('.fu-n').value, u = el.querySelector('.fu-u').selectedOptions[0].textContent; return `${n} ${Number(n) === 1 ? u.replace(/s$/, '') : u}`; })(),
  }));
}
const fmtSpan = (sec) => (sec < 90 ? `${Math.round(sec)} seconds` : sec < 5400 ? `${Math.round(sec / 60)} minutes` : `${(sec / 3600).toFixed(1)} hours`);

/** Everything a running or paused campaign is using right now, loaded fresh from the hub, and the parts you can change while it keeps going. */
async function openSettings(id) {
  const [d, snippets] = await Promise.all([get(`/campaigns/${id}/settings`), get('/snippets').catch(() => [])]);
  const c = d.campaign, g = d.global, dl = d.deal;
  const hm = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
  const toMin = (v) => { const [h, mi] = String(v).split(':').map(Number); return (h || 0) * 60 + (mi || 0); };
  const from = c.from_number ? (c.from_number === 'rotate' ? 'rotate' : c.from_number === 'deal' ? 'deal' : c.from_number) : '';
  const m = modal({
    title: `Settings in use: ${c.name}`, wide: true,
    body: `<div class="card" style="padding:10px;background:var(--panel-2);margin-bottom:10px"><div class="small">
        <strong>${esc(c.status)}</strong> &middot; ${d.counts.sent} sent, ${d.counts.queued} waiting, ${d.counts.failed} failed of ${c.total}
        ${d.deal_time ? `<br>\u{1F552} <strong>${esc(d.deal_time.local_now)} ${esc(d.deal_time.tz_name)}</strong> where the deal is (${esc(new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(' ', '').toLowerCase())} for you)${d.deal_time.rule ? (d.deal_time.open ? ' &middot; inside texting hours' : ` &middot; outside texting hours, opens ${esc(d.deal_time.opens)}`) : ''}` : ''}
        ${dl ? `<br><strong>Deal:</strong> ${esc(dl.name)}${dl.address ? ' &middot; ' + esc(dl.address) : ''}${dl.offer_deadline ? ' &middot; offers due ' + esc(dl.offer_deadline) : ''}` : ''}
        ${d.followups.length ? `<br><strong>Timed follow-ups:</strong> ${d.followups.length} (not editable here)` : ''}</div></div>
      <label>First text <small>Changes the ${d.counts.queued} texts still waiting. The ${d.counts.sent} already sent are not changed. The deal's zip, deadline and opt-out line are added automatically.</small>
        <textarea id="cs-body" rows="9">${esc(c.body)}</textarea></label>
      <div class="field-row"><label>When a buyer replies
          <select id="cs-mode"><option value="off" ${c.reply_mode === 'off' ? 'selected' : ''}>Do nothing</option><option value="manual" ${c.reply_mode === 'manual' ? 'selected' : ''}>Draft the follow-up for me to approve</option><option value="auto" ${c.reply_mode === 'auto' ? 'selected' : ''}>Send the follow-up by itself on a clear yes</option></select></label>
        <label>Seconds between texts <small>Drip. Re-spaces the waiting texts from now.</small><input id="cs-drip" type="number" min="0" value="${c.drip_seconds}"></label></div>
      <label>Fill the follow-up from a template <small>Nothing is saved until you press Save changes. Read it first: a saved snippet keeps the numbers written in it.</small>
        <select id="cs-pick"><option value="">Pick one&hellip;</option><option value="tpl">My follow-up template (numbers come from the deal)</option>${snippets.map((x, i) => `<option value="${i}">${esc(x.name)}</option>`).join('')}</select></label>
      <label>Follow-up text <small>Goes out when a buyer asks for details. It includes the full address, the deadline and the opt-out line automatically.</small>
        <textarea id="cs-reply" rows="8">${esc(c.reply_body)}</textarea></label>
      <label>Send from <small>Leave empty for your default number (${esc(g.default_from_number || 'none set')}). Or: rotate, deal, or numbers like +12525551234 separated by commas.</small><input id="cs-from" value="${esc(from)}"></label>
      <label class="inline"><input type="checkbox" id="cs-stop" ${c.stop_on_reply ? 'checked' : ''}> Stop timed follow-ups to anyone who replies</label>
      <div class="card" style="padding:10px;margin-top:12px"><strong class="small">Sending hours (applies to every deal campaign)</strong>
        <div class="row" style="margin-top:6px"><label class="inline"><input type="checkbox" id="cs-hours" ${g.deal_hours ? 'checked' : ''}> Only send ${hm(g.deal_window_start)} to ${hm(g.deal_window_end)} in the deal's local time</label></div>
        <div class="row" style="margin-top:6px"><label class="inline">From <input type="time" id="cs-ws" value="${hm(g.deal_window_start)}"></label><label class="inline">to <input type="time" id="cs-we" value="${hm(g.deal_window_end)}"></label></div>
        <div class="muted small" style="margin-top:6px">Also in use: up to ${g.sms_per_minute} texts a minute, timezone ${esc(g.timezone || 'default')}, opt-out line ${g.append_footer ? '"' + esc(g.sms_footer) + '"' : 'off'}, deadline line ${g.deadline_cta ? 'on' : 'off'}.</div></div>`,
    actions: [{ label: 'Save changes', kind: 'primary', onClick: async () => {
      const body = {};
      const v = (sel) => m.$(sel).value;
      if (v('#cs-body').trim() !== c.body.trim()) body.body = v('#cs-body');
      if (v('#cs-mode') !== c.reply_mode) body.reply_mode = v('#cs-mode');
      if (v('#cs-reply').trim() !== (c.reply_body || '').trim()) body.reply_body = v('#cs-reply');
      if (Number(v('#cs-drip')) !== Number(c.drip_seconds)) body.drip_seconds = Number(v('#cs-drip'));
      if (v('#cs-from').trim() !== from) body.from_number = v('#cs-from').trim();
      if (m.$('#cs-stop').checked !== c.stop_on_reply) body.stop_on_reply = m.$('#cs-stop').checked;
      if ('reply_mode' in body || 'reply_body' in body) { body.reply_mode = body.reply_mode ?? c.reply_mode; body.reply_body = body.reply_body ?? c.reply_body; }
      const gl = {};
      if (m.$('#cs-hours').checked !== g.deal_hours) gl.deal_hours = m.$('#cs-hours').checked;
      if (toMin(v('#cs-ws')) !== g.deal_window_start) gl.deal_window_start = toMin(v('#cs-ws'));
      if (toMin(v('#cs-we')) !== g.deal_window_end) gl.deal_window_end = toMin(v('#cs-we'));
      try {
        let r = null;
        if (Object.keys(gl).length) await put('/settings', gl);
        if (Object.keys(body).length) r = await put(`/campaigns/${id}`, body);
        toast(Object.keys(body).length || Object.keys(gl).length ? `Saved${r && 'body' in body ? `. ${r.queued_texts_updated} waiting texts updated` : ''}` : 'Nothing changed', 'success');
        await loadList(true);
      } catch (err) { toast(err.message, 'error'); return false; }
    } }, { label: 'Close' }],
  });
  m.$('#cs-pick').onchange = (e) => {   // H75
    if (!e.target.value) return;
    m.$('#cs-reply').value = e.target.value === 'tpl' ? ctx.status.settings.deal_followup_template : snippets[e.target.value].body;
    if (m.$('#cs-mode').value === 'off') m.$('#cs-mode').value = 'manual';   // "Do nothing" would drop the text on save: ask-first is the safe choice
  };
}

const STATUS_BADGE = { running: 'green', paused: '', scheduled: 'blue', done: '', cancelled: 'red' };
/** H53: the group a campaign belongs to: running = active; paused with a start time = scheduled; paused without one = paused. */
const groupOf = (c) => (c.status === 'running' ? 'active' : c.status === 'paused' ? (c.start_at > 0 ? 'scheduled' : 'paused') : c.status);
const GROUPS = [['all', 'All'], ['active', 'Active'], ['scheduled', 'Scheduled'], ['paused', 'Paused'], ['done', 'Done'], ['cancelled', 'Cancelled']];
const GROUP_RANK = { active: 0, scheduled: 1, paused: 2, done: 3, cancelled: 4 };
let campFilter = (() => { try { return localStorage.getItem('campFilter') || 'all'; } catch { return 'all'; } })();
const inWords = (ms) => { const m = Math.round(ms / 60000); return m < 90 ? `${m} min` : m < 2880 ? `${Math.round(m / 60)} hours` : `${Math.round(m / 1440)} days`; };
/** The value a datetime-local box wants (your own time zone), for a time in ms. */
const localInput = (ms) => { const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };

/** What the reply box says to do, as the Worker wants it. Replies only make sense for a deal. */
function replyPayload() {
  const deal = $('#deal', root).value;
  const mode = deal ? $('#reply-mode', root).value : 'off';
  return { reply_mode: mode, reply_body: mode === 'off' ? '' : $('#reply-body', root).value.trim() };
}

let previewTimer, previewSeq = 0;
/** Only when a deal is picked: leave out buyers already texted about it, so nobody gets the same deal twice. */
const skipTexted = () => !!($('#deal', root).value && $('#skip-texted', root).checked);
/** Asks the Worker for the audience size and the first 3 texts exactly as they will go out (same code that queues them). */
async function refreshAudience() {
  const seq = ++previewSeq;
  const rp = replyPayload();
  const r = await post('/campaigns/preview', { body: $('#body', root).value, deal: $('#deal', root).value || undefined, tag: $('#tag', root).value, status: $('#status', root).value,
    append_footer: $('#footer', root).checked, skip_texted: skipTexted(), reply_body: rp.reply_body, limit: 3,
    drip_seconds: $('#drip', root).checked ? Math.max(1, Number($('#drip-s', root).value) || 60) : 0 });
  if (seq !== previewSeq) return;
  st.audience = r.total;
  st.shown = r;
  renderPreview();
}

function renderPreview() {
  const ta = $('#body', root);
  if (!ta) return;
  const r = st.shown || { previews: [], warnings: [] };
  const first = r.previews[0];
  const box = $('#preview', root);
  if (!ta.value.trim()) box.innerHTML = '<div class="bubble-preview">Your message appears here.</div>';
  else {
    box.innerHTML = (r.schedule?.on && r.schedule.text ? `<div class="alert ${r.schedule.open && !r.schedule.later ? 'good' : ''}" style="margin-bottom:8px"><strong>When it sends.</strong> ${esc(r.schedule.text)}</div>` : '')
      + (r.warnings || []).map((w) => `<div class="alert" style="margin-bottom:8px">${esc(w)}</div>`).join('')
      + `<div class="muted small" style="margin-bottom:6px"><strong>${r.previews.length === 1 ? 'First text' : `First ${r.previews.length} texts`}</strong> of ${(st.audience || 0).toLocaleString()}, exactly as they will go out:</div>`
      + r.previews.map((p) => `<div class="muted small" style="margin:8px 0 2px">To ${esc(p.name || 'a contact')}${p.phone ? ' · ' + esc(fmtPhone(p.phone)) : ''}</div><div class="bubble-preview">${esc(p.text)}</div>`).join('')
      + (r.previews.length ? '' : '<div class="muted small">Nobody matches this audience yet.</div>')
      + (r.reply_preview ? `<div class="muted small" style="margin:12px 0 2px"><strong>If they answer yes, they get:</strong></div><div class="bubble-preview">${esc(r.reply_preview)}</div>` : '');
  }
  const info = smsInfo(first ? first.text : ta.value);
  $('#count', root).textContent = ta.value.trim() ? `${info.len} characters, ${info.segments} part${info.segments === 1 ? '' : 's'} per text${info.unicode ? ' (emoji or special characters)' : ''}` : '';
  const dripOn = $('#drip', root).checked, secs = Math.max(1, Number($('#drip-s', root).value) || 60);
  $('#drip-s', root).disabled = !dripOn;
  $('#drip-note', root).textContent = dripOn && st.audience ? `About ${fmtSpan(st.audience * secs)} to send everything.` : dripOn ? '' : 'Drip is off: texts go out in fast batches.';
  $('#aud', root).textContent = st.audience == null ? '' : `${st.audience.toLocaleString()} contact${st.audience === 1 ? '' : 's'} match (anyone who replied STOP or is marked do-not-call is skipped automatically)`;
  $('#skip-box', root).style.display = $('#deal', root).value ? '' : 'none';
  $('#reply-box', root).classList.toggle('dim', !$('#deal', root).value);
  $('#reply-help', root).textContent = !$('#deal', root).value ? 'Pick a deal above to turn this on.' : { off: 'Replies are left for you to answer in the Inbox.', manual: 'Every answer that is not a clear no gets a drafted follow-up that waits for your OK (here and in Telegram).',
    auto: 'A clear yes gets the follow-up by itself. A clear no is left alone. Anything unclear is read by DeepSeek if it is set up, otherwise it waits for your OK.' }[$('#reply-mode', root).value];
}
/** Re-render soon: typing in the message or changing a filter should not hit the server on every key. */
const later = () => { clearTimeout(previewTimer); previewTimer = setTimeout(() => refreshAudience().catch((x) => toast(x.message, 'error')), 300); renderPreview(); };

/** Follow-ups waiting for your OK: edit the text, then Send or Skip. */
async function loadReplies() {
  const el = $('#replies', root);
  if (!el) return;
  const list = await get('/replies').catch(() => []);
  const key = list.map((r) => r.id).join(',');
  if (el.dataset.key === key) return; // nothing new: do not wipe what you are editing
  el.dataset.key = key;
  el.innerHTML = list.length ? `<div class="card" style="margin-bottom:12px;border-color:var(--accent,#c90)"><h2 style="margin:0 0 8px">Waiting for your OK (${list.length})</h2>${list.map((r) => `<div class="fu" style="margin-bottom:12px">
      <div class="small"><strong>${esc([r.first_name, r.last_name].filter(Boolean).join(' ') || r.company || fmtPhone(r.phone))}</strong> about ${esc(r.deal_name || 'a deal')} <span class="muted">${fmtDateTime(r.created_at)}</span></div>
      <div class="bubble-preview" style="margin:4px 0">They said: ${esc(r.reply)}</div>
      <textarea class="rp-body" rows="4" data-id="${r.id}">${esc(r.draft)}</textarea>
      <div class="row" style="margin-top:6px"><button class="btn primary sm" data-act="rp-send" data-id="${r.id}">Send this follow-up</button><button class="btn sm" data-act="rp-skip" data-id="${r.id}">Skip</button></div></div>`).join('')}</div>` : '';
}

let numList = [], fromTouched = false;
/** The numbers a "state" or "all" choice stands for: ones that can text, minus any reserved for a different deal. */
function senderList(kind) {
  const deal = $('#deal', root).selectedOptions[0];
  const dealId = Number($('#deal', root).value) || null, ds = deal?.dataset.state || '';
  const free = numList.filter((n) => n.sms && !(n.mode === 'deal' && n.deal_id !== dealId));
  return kind === 'state' ? free.filter((n) => ds && stateOfNumber(n.phone_number) === ds) : free;
}
/** Shows the deal's state in the menu and, unless you already chose a sender yourself, picks the numbers from that state. */
function syncSender() {
  const sel = $('#from', root);
  if (!sel) return;
  const ds = $('#deal', root).selectedOptions[0]?.dataset.state || '';
  const mine = senderList('state'), all = senderList('all');
  sel.querySelector('option[value="state"]')?.remove();
  sel.querySelector('option[value="all"]')?.remove();
  const at = sel.querySelector('option[value="rotate"]') || sel.querySelector('option[value="deal"]');
  const mk = (v, t) => { const o = document.createElement('option'); o.value = v; o.textContent = t; return o; };
  if (mine.length) at.before(mk('state', `Numbers in ${ds} (${mine.length}${mine.length > 1 ? ', spread evenly' : ''}) - matches the deal`));
  if (all.length > 1) at.before(mk('all', `All my numbers (${all.length}, spread evenly)`));
  if (!fromTouched) sel.value = mine.length ? 'state' : (sel.value === 'state' || sel.value === 'all' ? '' : sel.value);
  else if (![...sel.options].some((o) => o.value === sel.value)) sel.value = '';
  const note = $('#from-note', root);
  if (note) note.textContent = $('#deal', root).value && !mine.length ? `None of your numbers are in ${ds || "the deal's state"} (by area code). Pick "All my numbers" or one number.` : '';
}
/** What goes to the Worker for the Send from menu. */
function senderPayload() {
  const v = $('#from', root).value;
  if (v === 'state' || v === 'all') return { from_numbers: senderList(v).map((n) => n.phone_number) };
  return { from_number: v };
}

/** Fills the "Send from" menu with every number on the SignalWire account. A number not connected yet is hooked up when the campaign is created. */
async function loadNumbers(announce) {
  const sel = $('#from', root);
  if (!sel) return;
  const keep = sel.value;
  try {
    const nums = (await get('/numbers')).filter((n) => n.sms);
    numList = nums;
    const def = nums.find((n) => n.is_default);
    const pool = nums.filter((n) => n.mode === 'rotate').length;
    const use = (n) => (n.mode === 'rotate' ? ' - in rotation' : n.mode === 'deal' ? ` - reserved for ${n.deal_name}` : '');
    sel.innerHTML = `<option value="">${def ? `Default: ${esc(fmtPhone(def.phone_number))}` : 'Default number'}</option>`
      + (pool ? `<option value="rotate">Auto-rotate (${pool} number${pool === 1 ? '' : 's'}, spread evenly)</option>` : '')
      + '<option value="deal">The chosen deal\'s own number</option>'
      + nums.filter((n) => !n.is_default).map((n) => `<option value="${esc(n.phone_number)}">${esc(fmtPhone(n.phone_number))}${n.name ? ' (' + esc(n.name) + ')' : ''}${n.connected ? '' : ' - new, will be connected'}${esc(use(n))}</option>`).join('');
    if ([...sel.options].some((o) => o.value === keep)) sel.value = keep;
    syncSender();
    if (announce) {
      const fresh = nums.filter((n) => !n.is_default && !n.connected).length;
      toast(fresh ? `Found ${fresh} new number${fresh === 1 ? '' : 's'}. Pick it under Send from.` : `${nums.length} number${nums.length === 1 ? '' : 's'} found, nothing new.`, 'success');
    }
  } catch (e) {
    sel.innerHTML = '<option value="">Default number</option>';
    if (announce) toast(e.message, 'error');
  }
}

/** H74: what the campaign has cost, what is left, and when it should be done. */
function estimateLine(c) {
  const e = c.est;
  if (!e) return '';
  const usd = (n) => `$${n.toFixed(2)}`, on = (at) => esc(new Date(at).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }));
  const money = `spent ${usd(e.spent)} &middot; up to ${usd(e.left)} to finish &middot; <strong>total about ${usd(e.total)}</strong>`;
  let text;
  if (!e.waiting) text = `${c.status === 'cancelled' ? 'Cancelled' : 'Finished'}${e.last_sent ? `, last text ${on(e.last_sent)}` : ''} &middot; <strong>total cost about ${usd(e.total)}</strong>`;
  else if (e.held) text = `Held: the deal is no longer live, so nothing more goes out &middot; spent ${usd(e.spent)}`;
  else if (c.status === 'paused' && !(c.start_at > Date.now())) text = `Paused. If you press Resume now it finishes about <strong>${on(e.finish_at)}</strong> &middot; ${money}`;
  else text = `Should finish about <strong>${on(e.finish_at)}</strong> (your time) &middot; ${money}`;
  return `<div class="small" style="margin-bottom:6px" title="Rough. Buyers who reply get no more follow-ups, so it often ends sooner and costs less. Replies and touch-point texts are not counted.">\u{1F3C1} ${text}</div>`;
}
/** H76: this deal was cancelled before: the date, and why (your words, or DeepSeek's guess you can rewrite). */
const cancelDay = (at) => new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
function cancelBox(c, firstOfDeal) {
  const x = c.cancel, again = x && c.created_at > x.at;
  if (!x || !(firstOfDeal || again)) return '';
  return `<div class="alert" style="margin-bottom:8px">\u26A0\uFE0F <strong>Deal cancelled ${esc(cancelDay(x.at))}</strong>${again ? ' &middot; this campaign was made after that' : ''}<br>Why: ${x.why ? `${esc(x.why)} <span class="muted small">(${x.by === 'you' ? 'your words' : 'DeepSeek\u2019s guess'})</span>` : '<span class="muted">not written yet</span>'}
    <div class="row" style="gap:6px;margin-top:6px"><button class="btn sm" data-act="why-edit" data-deal="${c.deal_id}" data-why="${esc(x.why || '')}">Write it myself</button><button class="btn sm" data-act="why-ai" data-deal="${c.deal_id}">Ask DeepSeek</button></div></div>`;
}
function editWhy(dealId, why) {
  const save = async (m, body) => { try { await put(`/deals/${dealId}/cancel-why`, body); await loadList(true); } catch (err) { toast(err.message, 'error'); return false; } };
  modal({ title: 'Why this deal was cancelled', body: `<label>Reason <textarea id="why-text" rows="4" maxlength="500">${esc(why)}</textarea></label>`,
    actions: [{ label: 'Save', kind: 'primary', onClick: (m) => save(m, { why: m.$('#why-text').value }) }, { label: 'Remove the warning', onClick: (m) => save(m, { clear: true }) }, { label: 'Close' }] });
}
async function loadList(force = false) {
  const all = await get('/campaigns');
  const el = $('#list', root);
  if (!el) return;
  if (!force && (el.querySelector('.sched-panel:not([hidden])') || document.activeElement?.matches('.cnote'))) { clearTimeout(timer); timer = setTimeout(() => loadList().catch(() => {}), 10000); return; }   // do not redraw under a start time you are typing
  const counts = Object.fromEntries(GROUPS.map(([k]) => [k, k === 'all' ? all.length : all.filter((c) => groupOf(c) === k).length]));
  if (campFilter !== 'all' && !counts[campFilter]) campFilter = 'all';
  const list = (campFilter === 'all' ? all : all.filter((c) => groupOf(c) === campFilter))
    .slice().sort((a, b) => (campFilter === 'all' ? GROUP_RANK[groupOf(a)] - GROUP_RANK[groupOf(b)] : 0) || (groupOf(a) === 'scheduled' && groupOf(b) === 'scheduled' ? a.start_at - b.start_at : b.id - a.id));
  const bar = `<div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:12px" id="camp-filters">${GROUPS.map(([k, l]) => `<button class="btn sm${campFilter === k ? ' primary' : ''}" data-act="filter" data-f="${k}"${k !== 'all' && !counts[k] ? ' disabled' : ''}>${l} (${counts[k]})</button>`).join('')}</div>`;
  const openNotes = new Set([...el.querySelectorAll('details[data-note][open]')].map((x) => x.dataset.note));
  const typedNotes = [...el.querySelectorAll('.cnote[data-dirty]')].map((x) => [x.dataset.id, x.value]);   // typed but not saved: put back after the redraw
  const openNudges = new Set([...el.querySelectorAll('details[data-nudge-deal][open]')].map((x) => x.dataset.nudgeDeal)), shownDeals = new Set(), warned = new Set();
  el.innerHTML = bar + (list.length ? list.map((c) => {
    const pct = (n) => (c.total ? (n / c.total) * 100 : 0);
    return `<div class="card" style="margin-bottom:12px">
      <div class="row"><strong>${esc(c.name)}</strong><span class="badge ${STATUS_BADGE[groupOf(c)] ?? ''}">${esc(groupOf(c) === 'active' ? 'running' : groupOf(c))}</span><span class="spacer"></span><span class="muted small">${fmtDateTime(c.created_at)}</span></div>
      ${groupOf(c) === 'scheduled' ? `<div class="small" style="margin:4px 0">\u{1F4C5} <strong>Starts ${esc(new Date(c.start_at).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</strong> <span class="muted">(in ${inWords(c.start_at - Date.now())}, your time)</span></div>` : ''}
      <div class="muted small" style="margin:4px 0 8px">${c.from_number ? `From ${c.from_number === 'rotate' ? 'auto-rotate' : c.from_number === 'deal' ? "the deal's number" : c.from_number.includes(',') ? `${c.from_number.split(',').length} numbers, spread evenly` : esc(fmtPhone(c.from_number))} &middot; ` : ''}Audience: ${esc(c.audience)} &middot; ${c.drip_seconds ? `drip: 1 text every ${c.drip_seconds}s` : 'fast send'}${c.followup_count ? ` &middot; ${c.followup_count} follow-up${c.followup_count === 1 ? '' : 's'}${c.stop_on_reply ? ' (stop on reply)' : ''}` : ''}</div>
      ${c.deal_time ? `<div class="small" style="margin-bottom:6px">\u{1F552} <strong>${esc(c.deal_time.local_now)} ${esc(c.deal_time.tz_name)}</strong> where the deal is (${esc(new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(' ', '').toLowerCase())} for you)${c.deal_time.rule ? (c.deal_time.open ? ` &middot; inside texting hours (${esc(c.deal_time.window_text)})` : ` &middot; outside texting hours, texts wait until ${esc(c.deal_time.opens)} (${esc(c.deal_time.window_text)})`) : ' &middot; texting-hours rule is off'}</div>` : ''}
      ${cancelBox(c, !warned.has(c.deal_id) && !!warned.add(c.deal_id))}
      ${estimateLine(c)}
      <div class="progress" title="${c.sent} sent, ${c.queued} queued, ${c.failed} failed"><i style="width:${pct(c.sent)}%"></i><i class="f" style="width:${pct(c.failed)}%"></i><i class="q" style="width:${pct(c.queued)}%"></i></div>
      <div class="row small muted" style="margin-top:8px"><span>${c.total} total</span><span>${c.sent} sent</span><span>${c.delivered} delivered</span><span>${c.queued} waiting</span><span>${c.failed} failed</span>${c.followup_count ? `<span>${c.followups_sent} follow-ups sent</span><span>${c.followups_waiting} scheduled</span>` : ''}<span><strong>${c.replies} replied</strong></span>
        <span class="spacer"></span>
        ${c.status === 'running' || c.status === 'paused' ? `<button class="btn sm" data-act="settings" data-id="${c.id}">Settings in use</button>` : ''}
        ${c.status === 'running' ? `<button class="btn sm" data-act="pause" data-id="${c.id}">Pause</button>` : ''}
        ${c.status === 'paused' ? `<button class="btn sm" data-act="resume" data-id="${c.id}">${c.start_at > 0 ? 'Start now' : 'Resume'}</button>` : ''}
        ${c.status === 'running' || c.status === 'paused' ? `<button class="btn sm" data-act="sched-open" data-id="${c.id}">${c.start_at > 0 ? 'Change start' : 'Schedule'}</button>` : ''}
        ${c.status === 'running' || c.status === 'paused' ? `<button class="btn sm danger" data-act="cancel" data-id="${c.id}">Cancel</button>` : ''}</div>
      ${c.status === 'running' || c.status === 'paused' ? `<div class="sched-panel row" data-sched="${c.id}" hidden style="gap:8px;flex-wrap:wrap;margin-top:8px;padding:8px 10px;background:var(--panel-2);border-radius:6px"><label style="margin:0">Start sending at <input type="datetime-local" class="sched-at" value="${c.start_at > 0 ? localInput(c.start_at) : ''}" min="${localInput(Date.now() + 120000)}"></label><span class="muted small">your time; the deal's own texting hours still apply${c.status === 'running' ? '. Scheduling pauses this running campaign until then' : ''}</span><span class="spacer"></span><button class="btn sm primary" data-act="sched-save" data-id="${c.id}">Save</button>${c.start_at > 0 ? `<button class="btn sm" data-act="sched-clear" data-id="${c.id}">Clear schedule</button>` : ''}<button class="btn sm" data-act="sched-open" data-id="${c.id}">Close</button></div>` : ''}
      ${c.touch ? `<div class="small" style="margin-top:10px;padding:8px 10px;border-left:3px solid var(--accent, #7c8cf8);background:var(--panel-2);border-radius:6px"><div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px;padding:10px 12px;border-radius:8px;border:2px solid ${c.touch.mode === 'off' ? '#f59e0b' : '#22c55e'};background:${c.touch.mode === 'off' ? 'rgba(245,158,11,.16)' : 'rgba(34,197,94,.16)'}"><div style="flex:1;min-width:150px"><div style="font-size:15px;font-weight:700">${c.touch.mode === 'off' ? '\u23F8 Touch-point follow-ups are OFF' : '\u2705 Touch-point follow-ups are ON'}</div><div class="muted small">${c.touch.mode === 'off' ? 'Nothing goes out. Waiting buyers are paused.' : c.touch.mode === 'auto' ? 'They send by themselves.' : 'Each one asks you in Telegram first.'}</div></div><button class="btn ${c.touch.mode === 'off' ? 'primary' : ''}" data-act="touch-toggle" data-deal="${c.deal_id}" data-mode="${c.touch.mode}">${c.touch.mode === 'off' ? 'Turn ON' : 'Turn OFF'}</button></div><strong>Follow-ups sent: ${c.touch.sent}</strong><span class="muted"> &middot; ${c.touch.delivered} delivered &middot; ${c.touch.waiting} waiting to go out &middot; ${c.touch.failed} failed &middot; ${c.touch.on_schedule} buyer${c.touch.on_schedule === 1 ? '' : 's'} on the schedule${c.touch.needs_ok ? ` &middot; <strong>${c.touch.needs_ok} need${c.touch.needs_ok === 1 ? 's' : ''} your OK</strong>` : ''}</span><div class="muted small">Separate from the ${c.total} above: these are the touch-point texts to interested buyers who went quiet.</div></div>` : ''}
      <details data-note="${c.id}" ${openNotes.has(String(c.id)) ? 'open' : ''} style="margin-top:8px"><summary class="small ${c.notes ? '' : 'muted'}">${c.notes ? `📝 ${esc(c.notes.length > 90 ? c.notes.slice(0, 90) + '…' : c.notes)}` : 'Internal notes'}</summary><textarea class="cnote" data-id="${c.id}" rows="3" aria-label="Internal notes on this campaign" placeholder="Only you see this. It is never texted." style="margin-top:6px">${esc(c.notes || '')}</textarea><button class="btn sm" data-act="note-save" data-id="${c.id}">Save note</button></details>
      <details style="margin-top:8px"><summary class="small muted">Message</summary><div class="bubble-preview" style="margin-top:6px">${esc(c.body)}</div></details>
      ${c.deal_id && !shownDeals.has(c.deal_id) && shownDeals.add(c.deal_id) ? `<details data-nudge-deal="${c.deal_id}" ${openNudges.has(String(c.deal_id)) ? 'open' : ''} style="margin-top:8px"><summary class="small muted">Touch-point follow-ups for interested buyers</summary><div class="nudge-slot" style="margin-top:6px"></div></details>` : ''}
    </div>`;
  }).join('') : '<div class="card empty">' + (all.length ? 'No campaigns in this group.' : 'No campaigns yet.') + '</div>');
  for (const [id, text] of typedNotes) { const t = el.querySelector(`.cnote[data-id="${id}"]`); if (t) { t.value = text; t.dataset.dirty = '1'; } }
  for (const d of el.querySelectorAll('details[data-nudge-deal]')) {
    const slot = d.querySelector('.nudge-slot'), mount = () => { if (!slot.dataset.on) { slot.dataset.on = '1'; mountNudges(slot, Number(d.dataset.nudgeDeal)); } };
    if (d.open) mount(); else d.addEventListener('toggle', () => { if (d.open) mount(); });
  }
  await loadReplies();
  const running = all.some((c) => c.status === 'running' || (c.start_at > 0 && c.start_at - Date.now() < 3600000));
  clearTimeout(timer);
  timer = setTimeout(() => { if (document.hidden) { timer = setTimeout(() => loadList().catch(() => {}), 30000); return; } loadList().catch(() => {}); }, running ? 10000 : 60000);
}

async function launch() {
  const body = $('#body', root).value.trim();
  const tag = $('#tag', root).value, status = $('#status', root).value;
  if (!body) return toast('Write the message first', 'error');
  const s = ctx.status.settings;
  const n = st.audience ?? 0;
  if (!n) return toast('No contacts match this audience', 'error');
  const drip = $('#drip', root).checked ? Math.max(1, Number($('#drip-s', root).value) || 60) : 0;
  const pace = drip
    ? `1 text every ${drip} second${drip === 1 ? '' : 's'}, about ${fmtSpan(n * drip)} in total`
    : `roughly ${s.sms_per_minute || 20} per minute`;
  const followups = readFollowups(root);
  if (followups.some((f) => !f.body)) return toast('Write a message for every follow-up, or remove the empty ones.', 'error');
  if (followups.some((f) => f.delay_minutes < 1)) return toast('Follow-up delays must be at least 1 minute.', 'error');
  const fuText = followups.length
    ? ` Then ${followups.length} follow-up${followups.length === 1 ? '' : 's'}: ${followups.map((f) => `${f.label} later`).join(', ')}${$('#stop-reply', root).checked ? '. Anyone who replies stops getting follow-ups' : ''}.`
    : '';
  const startVal = $('#start-at', root).value, startAt = startVal ? new Date(startVal).getTime() : 0;
  if (startVal && !(startAt > Date.now() + 60000)) return toast('Pick a start time in the future, or clear it to start now.', 'error');
  const hours = s.enforce_hours && s.timezone ? ` Sending only happens between ${s.window_start}:00 and ${s.window_end}:00 (${s.timezone}).` : '';
  const rp = replyPayload();
  const replyText = rp.reply_mode === 'manual' ? ' When someone answers, a follow-up is drafted and waits for your OK.' : rp.reply_mode === 'auto' ? ' When someone says yes, the follow-up goes out by itself.' : '';
  const was = $('#deal', root).value && st.shown?.cancel;
  const ok = await confirmDialog('Send this campaign?',
    `${was ? `\u26A0\uFE0F This deal was cancelled on ${cancelDay(was.at)}${was.why ? `: ${was.why.replace(/\.+$/, '')}` : ''}. ` : ''}About ${n.toLocaleString()} text${n === 1 ? '' : 's'} will be queued and sent at ${pace}${startAt ? `, starting ${new Date(startAt).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} (your time); the campaign waits as Scheduled until then` : ''}.${hours} ${fuText}${replyText} You can pause or cancel any time. Only send to people who agreed to receive texts from you.`,
    'Queue and send');
  if (!ok) return;
  const btn = $('[data-act=launch]', root);
  btn.disabled = true;
  try {
    const r = await post('/campaigns', { name: $('#name', root).value.trim() || 'Campaign', body, tag, status, append_footer: $('#footer', root).checked, drip_seconds: drip, start_at: startAt || undefined,
      followups: followups.map((f) => ({ delay_minutes: f.delay_minutes, body: f.body })), stop_on_reply: $('#stop-reply', root).checked, ...senderPayload(), deal: $('#deal', root).value || undefined, skip_texted: skipTexted(), ...replyPayload() });
    const dealPicked = $('#deal', root).value, nmode = $('#nudge-mode', root);
    if (dealPicked && nmode.value !== (s.nudge_default_mode || 'manual')) await put(`/deals/${dealPicked}/nudges`, { mode: nmode.value }).catch((e) => toast(e.message, 'error'));   // only when you changed it from your default
    toast(`${r.total} texts queued`, 'success');
    post('/sms/process').catch(() => {});
    $('#body', root).value = '';
    $('#fu-list', root).innerHTML = '';
    $('#fu-stop', root).hidden = true;
    later();
    await loadList(true);
  } catch (e) { toast(e.message, 'error'); } finally { btn.disabled = false; }
}

export default {
  async mount(r, c, params) {
    root = r; ctx = c;
    st = { audience: null, shown: null, filled: '', filledName: '' }; fromTouched = false; numList = [];
    const s = c.status.settings;
    const tags = await get('/tags');
    const deals = (await get('/deals').catch(() => [])).filter((d) => d.status === 'active');
    st.dealSort = savedSort(); st.dealFilter = { state: '', city: '', type: '' };
    root.innerHTML = `
      <div class="page-head"><div><h1>SMS Campaigns</h1><div class="sub">Bulk texts that send in the background, even with this page closed</div></div>
        <button class="btn" data-act="process" title="Sends whatever is due right now">Send what is due now</button></div>
      ${c.registration && !c.registration.ready && c.registration.overall !== 'unknown' ? `<div class="alert" style="margin-bottom:14px"><strong>Not approved to text yet.</strong> ${esc(c.registration.message)} Carriers may block or filter texts until it is approved. <a href="#/dashboard">See status</a></div>` : ''}
      <div class="grid" style="grid-template-columns:minmax(300px,420px) 1fr;align-items:start">
        <div class="card">
          <h2>New campaign</h2>
          <label>Name<input id="name" placeholder="October promo"></label>
          <label>Send from <span class="muted small">(your numbers)</span><div class="row" style="gap:6px"><select id="from" style="flex:1"></select><button type="button" class="btn sm" data-act="all-nums" title="Send from every number you have, spread evenly">Use all</button><button type="button" class="btn sm" data-act="scan-nums" title="Look for numbers you just added in SignalWire">Scan</button></div><span id="from-note" class="muted small"></span></label>
          <div class="field-row">
            <label>Deal <span class="muted small">(texts only the buyers assigned to it)</span>
              <select id="deal-sort" style="margin-bottom:6px" title="How the deals below are ordered">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}" ${k === st.dealSort ? 'selected' : ''}>Sort: ${v}</option>`).join('')}</select>
              <span class="row" style="gap:6px;margin-bottom:6px"><select id="deal-state" style="flex:1" aria-label="State"></select><select id="deal-city" style="flex:1" aria-label="City"></select><select id="deal-type" style="flex:1" aria-label="Property type"></select></span>
              <select id="deal"></select></label>
          <label>Tag<select id="tag"><option value="">Everyone</option>${tags.map((t) => `<option>${esc(t)}</option>`).join('')}</select></label>
            <label>Status<select id="status"><option value="">Any</option>${Object.entries(STATUS_LABELS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
          </div>
          <label class="inline" id="skip-box" style="display:none;margin:-4px 0 6px"><input type="checkbox" id="skip-texted" checked> Skip buyers who already got a text about this deal</label>
          <div class="muted small" id="aud" style="margin:-6px 0 12px"></div>
          <div class="field-row"><label>Texts are signed by<input id="sender" value="${esc(s.sender_name || '')}" placeholder="Emmanuel"></label><label>Company named in texts<input id="company" value="${esc(s.company_name || '')}" placeholder="Suede Buffalo"></label></div>
          <div class="row" style="justify-content:space-between;margin-bottom:4px"><span>Message</span><button type="button" class="btn sm" data-act="use-tpl" title="Fills in your saved deal message">Use my deal message</button></div>
          <textarea id="body" rows="5" placeholder="Hi {{first_name}}, it's {{sender_name}} with {{company_name}}..."></textarea>
          <div class="merge-chips">${['first_name', 'last_name', 'company', 'name', 'sender_name', 'company_name', 'address', 'city', 'state', 'county', 'price', 'arv', 'rehab', 'numbers', 'extras', 'fit', 'type', 'link', 'breakdown'].map((f) => `<button type="button" class="chip btn-chip" data-act="chip" data-f="${f}">{{${f}}}</button>`).join('')}</div>
          <div class="muted small" style="margin:4px 0 12px">The deal words (address, price, type, link, breakdown) fill in from the deal you pick above.</div>
          <div class="card" id="reply-box" style="padding:12px;margin:4px 0 14px;background:var(--panel-2)">
            <strong>When a buyer answers</strong>
            <label style="margin-top:6px">What should happen<select id="reply-mode"><option value="manual" ${s.reply_mode !== 'auto' && s.reply_mode !== 'off' ? 'selected' : ''}>I approve each follow-up (drafted for me, Telegram and here)</option>
              <option value="auto" ${s.reply_mode === 'auto' ? 'selected' : ''}>Send the follow-up by itself to a clear yes</option><option value="off" ${s.reply_mode === 'off' ? 'selected' : ''}>Nothing, I answer in the Inbox</option></select></label>
            <label>Follow-up text <small>sent after they say yes, maybe or send it</small><textarea id="reply-body" rows="4">${esc(s.deal_followup_template || '')}</textarea></label>
            <div class="muted small" id="reply-help"></div>
            <div class="field-row" style="margin-top:8px"><label>Show flip profit only if at least $<input id="pmin" inputmode="numeric" value="${esc(s.profit_min ?? 30000)}"></label><label>and more than this % of the price<input id="ppct" inputmode="numeric" value="${esc(s.profit_min_pct ?? 1)}"></label><label>Buy and hold only if cash-on-cash is above %<input id="pcoc" inputmode="numeric" value="${esc(s.coc_min ?? 8)}"></label></div>
            <div class="field-row"><label>Flip down payment % <small>(if the listing does not say)</small><input id="pfd" inputmode="decimal" value="${esc(s.flip_down_pct ?? 15)}"></label><label>Flip down % if tight <small>(if the listing does not say)</small><input id="pft" inputmode="decimal" value="${esc(s.flip_down_tight_pct ?? 10)}"></label><label>Buy and hold down payment % <small>(if the listing does not say)</small><input id="phd" inputmode="decimal" value="${esc(s.hold_down_pct ?? 25)}"></label></div>
            <div class="muted small">Smaller profits are left out of the text, so the buyer makes their own offer.</div>
            <div class="row" style="margin-top:8px"><button type="button" class="btn sm" data-act="save-tpl">Save these texts and profit rule as my defaults</button></div>
          </div>
          <div class="card" style="padding:12px;margin:4px 0 14px;background:var(--panel-2)">
            <strong>Touch-point follow-ups</strong> <span class="muted small">for interested buyers who go quiet</span>
            <label style="margin-top:6px">Mode for the deal picked above<select id="nudge-mode"><option value="manual" ${s.nudge_default_mode === 'manual' || !s.nudge_default_mode ? 'selected' : ''}>Ask me first (each text is drafted and asks you in Telegram)</option><option value="auto" ${s.nudge_default_mode === 'auto' ? 'selected' : ''}>Send automatically</option><option value="off" ${s.nudge_default_mode === 'off' ? 'selected' : ''}>Off</option></select></label>
            <div class="muted small">Four short texts after the details go out: are you interested, would you like a walkthrough, and the written-offer deadline. It stops when they reply. See and edit them under the campaign once it is running. Your default is in Settings.</div>
          </div>
          <div style="margin:4px 0 14px">
            <div class="row" style="justify-content:space-between;margin-bottom:8px"><strong>Follow-up texts</strong>
              <button type="button" class="btn sm" data-act="add-fu">+ Add follow-up</button></div>
            <div class="muted small" id="fu-help" style="margin-bottom:8px">Optional. Send more texts later, for example 1 day and then 3 days after the first one.</div>
            <div id="fu-list"></div>
            <label class="inline" id="fu-stop" hidden><input type="checkbox" id="stop-reply" checked> Stop follow-ups for anyone who replies</label>
          </div>
          <label style="margin-bottom:10px">Start <small>(optional: leave empty to start right away; otherwise the campaign waits as Scheduled)</small><input type="datetime-local" id="start-at"></label>
          <label class="inline"><input type="checkbox" id="drip" checked> Drip: send 1 text every</label>
          <input id="drip-s" type="number" min="1" max="86400" value="${s.drip_seconds || 60}" style="width:84px;margin:0 6px"> seconds
          <div class="muted small" id="drip-note" style="margin:4px 0 12px"></div>
          <label class="inline"><input type="checkbox" id="footer" ${s.append_footer ? 'checked' : ''}> Add opt-out line: "${esc(s.sms_footer)}"</label>
          <div class="muted small" id="count" style="margin:10px 0 6px"></div>
          <div id="preview"></div>
          <button class="btn primary" data-act="launch" style="margin-top:14px;width:100%;justify-content:center">Review and send</button>
        </div>
        <div><div id="replies"></div><div id="list"></div></div>
      </div>`;
    root.onclick = async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const act = b.dataset.act;
      try {
        if (act === 'launch') await launch();
        else if (act === 'filter') { campFilter = b.dataset.f; try { localStorage.setItem('campFilter', campFilter); } catch { /* private mode */ } await loadList(true); }
        else if (act === 'sched-open') { const p = root.querySelector(`.sched-panel[data-sched="${b.dataset.id}"]`); if (p) { p.hidden = !p.hidden; if (!p.hidden) p.querySelector('.sched-at').focus(); } }
        else if (act === 'sched-save' || act === 'sched-clear') {
          const p = root.querySelector(`.sched-panel[data-sched="${b.dataset.id}"]`), v = act === 'sched-save' ? p.querySelector('.sched-at').value : '', at = v ? new Date(v).getTime() : 0;
          if (act === 'sched-save' && !(at > Date.now() + 60000)) return toast('Pick a start time in the future.', 'error');
          await post(`/campaigns/${b.dataset.id}/schedule`, { start_at: at });
          p.hidden = true;
          toast(at ? `Scheduled: it starts ${new Date(at).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : 'Schedule cleared (the campaign stays paused until you resume it)', 'success');
          await loadList(true);
        }
        else if (act === 'use-tpl') { $('#body', root).value = s.deal_template || ''; later(); }
        else if (act === 'save-tpl') {
          await put('/settings', { deal_template: $('#body', root).value.trim() || s.deal_template, deal_followup_template: $('#reply-body', root).value.trim() || s.deal_followup_template, reply_mode: $('#reply-mode', root).value, profit_min: parseInt($('#pmin', root).value.replace(/[^\d]/g, ''), 10) || 0, profit_min_pct: parseInt($('#ppct', root).value, 10) || 0, coc_min: parseInt($('#pcoc', root).value, 10) || 0, flip_down_pct: parseFloat($('#pfd', root).value) || 0, flip_down_tight_pct: parseFloat($('#pft', root).value) || 0, hold_down_pct: parseFloat($('#phd', root).value) || 0 });
          s.profit_min = parseInt($('#pmin', root).value.replace(/[^\d]/g, ''), 10) || 0; s.profit_min_pct = parseInt($('#ppct', root).value, 10) || 0; s.coc_min = parseInt($('#pcoc', root).value, 10) || 0; s.flip_down_pct = parseFloat($('#pfd', root).value) || 0; s.flip_down_tight_pct = parseFloat($('#pft', root).value) || 0; s.hold_down_pct = parseFloat($('#phd', root).value) || 0; later();
          s.deal_template = $('#body', root).value.trim() || s.deal_template; s.deal_followup_template = $('#reply-body', root).value.trim() || s.deal_followup_template; s.reply_mode = $('#reply-mode', root).value;
          toast('Saved as your defaults', 'success');
        } else if (act === 'rp-send' || act === 'rp-skip') {
          const id = b.dataset.id;
          if (act === 'rp-send') { await post(`/replies/${id}/approve`, { body: root.querySelector(`.rp-body[data-id="${id}"]`).value }); toast('Queued. It sends within a minute.', 'success'); } else await post(`/replies/${id}/skip`);
          $('#replies', root).dataset.key = ''; await loadReplies();
        } else if (act === 'all-nums') { fromTouched = true; const o = $('#from', root).querySelector('option[value="all"]'); if (o) $('#from', root).value = 'all'; else toast('You only have one number to send from.', 'success'); }
        else if (act === 'scan-nums') { b.disabled = true; await loadNumbers(true); b.disabled = false; }
        else if (act === 'add-fu') {
          const n = root.querySelectorAll('.fu').length;
          if (n >= 5) return toast('Up to 5 follow-ups per campaign.', 'error');
          $('#fu-list', root).insertAdjacentHTML('beforeend', fuRow(n + 1, 1440));
          $('#fu-stop', root).hidden = false;
        } else if (act === 'rm-fu') {
          b.closest('.fu').remove();
          $('#fu-stop', root).hidden = !root.querySelector('.fu');
        } else if (act === 'chip') {
          const ta = $('#body', root), tok = `{{${b.dataset.f}}}`;
          const i = ta.selectionStart ?? ta.value.length;
          ta.value = ta.value.slice(0, i) + tok + ta.value.slice(ta.selectionEnd ?? i);
          ta.focus(); ta.selectionStart = ta.selectionEnd = i + tok.length;
          renderPreview();
        } else if (act === 'process') {
          const r2 = await post('/sms/process');
          toast(r2.skipped ? ({ outside_hours: 'Outside your sending hours, nothing sent', no_sender: 'Choose your SignalWire number in Settings first' }[r2.skipped]) : `${r2.sent} sent${r2.failed ? `, ${r2.failed} failed` : ''}`);
          await loadList(true);
        } else if (act === 'touch-toggle') {
          const turnOn = b.dataset.mode === 'off', on = s.nudge_default_mode && s.nudge_default_mode !== 'off' ? s.nudge_default_mode : 'manual';
          await put(`/deals/${b.dataset.deal}/nudges`, { mode: turnOn ? on : 'off' });
          toast(turnOn ? 'Touch-point follow-ups are on' : 'Touch-point follow-ups are off (waiting ones are paused)', 'success');
          await loadList(true);
        } else if (act === 'why-edit') {
          editWhy(b.dataset.deal, b.dataset.why);
        } else if (act === 'why-ai') {
          await post(`/deals/${b.dataset.deal}/cancel-why`);
          await loadList(true);
        } else if (act === 'note-save') {
          const box = root.querySelector(`.cnote[data-id="${b.dataset.id}"]`);
          await put(`/campaigns/${b.dataset.id}/notes`, { notes: box.value });
          delete box.dataset.dirty;
          toast('Note saved', 'success');
          await loadList(true);
        } else if (act === 'settings') {
          await openSettings(Number(b.dataset.id));
        } else if (['pause', 'resume', 'cancel'].includes(act)) {
          if (act === 'cancel' && !(await confirmDialog('Cancel campaign?', 'Texts that have not been sent yet will be dropped.', 'Cancel campaign', true))) return;
          await post(`/campaigns/${b.dataset.id}/${act}`);
          await loadList(true);
        }
      } catch (err) { toast(err.message, 'error'); }
    };
    /** The deal list, in the order you picked, with what tells deals apart (flip profit, how old) next to each name. The name alone is what fills the campaign name. */
    const fillDeals = (keep) => {
      const sel = $('#deal', root), cur = keep ?? sel.value;
      const h = placeSelectHtml(deals, st.dealFilter);
      $('#deal-state', root).innerHTML = h.states; $('#deal-city', root).innerHTML = h.cities; $('#deal-type', root).innerHTML = h.types;
      // a deal that is already picked stays in the list even if the place filter would hide it
      const shown = filterDeals(deals, st.dealFilter), keepIt = deals.find((d) => String(d.id) === String(cur));
      // only deals with buyers assigned can be picked; the others are shown greyed out underneath
      const label = (d) => `${esc(d.name)} — ${d.buyers || 0} buyer${d.buyers === 1 ? '' : 's'}${dealBrief(d) ? ' · ' + esc(dealBrief(d)) : ''}`;
      const sorted = sortDeals(keepIt && !shown.includes(keepIt) ? [...shown, keepIt] : shown, st.dealSort);
      const ready = sorted.filter((d) => (d.buyers || 0) > 0), empty = sorted.filter((d) => !(d.buyers || 0));
      sel.innerHTML = '<option value="">Pick a deal</option>'
        + (ready.length ? `<optgroup label="Ready to text (buyers assigned)">${ready.map((d) => `<option value="${d.id}" data-name="${esc(d.name)}" data-state="${esc(String(d.state || '').trim().toUpperCase())}">${label(d)}</option>`).join('')}</optgroup>` : '')
        + (empty.length ? `<optgroup label="No buyers assigned yet (not selectable)">${empty.map((d) => `<option value="${d.id}" data-name="${esc(d.name)}" disabled style="color:#8a8f98;opacity:.45">${label(d)}</option>`).join('')}</optgroup>` : '');
      sel.value = ready.some((d) => String(d.id) === String(cur)) ? cur : '';
    };
    fillDeals(String(params?.get?.('deal') || ''));
    root.oninput = (e) => { if (e.target.matches('.cnote')) e.target.dataset.dirty = '1'; if (['body', 'footer', 'drip', 'drip-s', 'reply-body'].includes(e.target.id)) later(); };
    root.onchange = async (e) => {
      if (e.target.id === 'sender' || e.target.id === 'company') {
        try { await put('/settings', { sender_name: $('#sender', root).value.trim(), company_name: $('#company', root).value.trim() }); s.sender_name = $('#sender', root).value.trim(); s.company_name = $('#company', root).value.trim(); later(); } catch (x) { toast(x.message, 'error'); }
      } else if (['deal-state', 'deal-city', 'deal-type'].includes(e.target.id)) { st.dealFilter = e.target.id === 'deal-state' ? { ...st.dealFilter, state: e.target.value, city: '' } : { ...st.dealFilter, [e.target.id === 'deal-city' ? 'city' : 'type']: e.target.value }; fillDeals(); }
      else if (e.target.id === 'deal-sort') { st.dealSort = e.target.value; saveSort(st.dealSort); fillDeals(); }
      else if (e.target.id === 'deal') { autoFill(); syncSender(); later(); }
      else if (e.target.id === 'from') fromTouched = true;
      else if (['tag', 'status', 'reply-mode', 'footer', 'skip-texted'].includes(e.target.id)) later();
    };
    /** Picking a deal fills in the whole first text and the campaign name for you. Your own edits are never overwritten: it only replaces an empty box or the text it filled in itself. */
    const autoFill = () => {
      const sel = $('#deal', root), body = $('#body', root), name = $('#name', root);
      const dealName = sel.value ? (sel.selectedOptions[0].dataset.name || sel.selectedOptions[0].textContent) : '';
      if (dealName && (!body.value.trim() || body.value === st.filled)) { body.value = s.deal_template || ''; st.filled = body.value; }
      else if (!dealName && body.value === st.filled) { body.value = ''; st.filled = ''; }
      if (dealName && (!name.value.trim() || name.value === st.filledName)) { name.value = dealName; st.filledName = dealName; }
      else if (!dealName && name.value === st.filledName) { name.value = ''; st.filledName = ''; }
    };
    autoFill();
    await Promise.all([refreshAudience().catch(() => {}), loadList(), loadNumbers(false)]);
  },
  unmount() { clearTimeout(timer); clearTimeout(previewTimer); root.onclick = root.oninput = root.onchange = null; },
};
