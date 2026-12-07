import { get, post, put, del, workerUrl } from '../api.js';
import { $, esc, fmtPhone, initials, timeAgo, fmtDateTime, fmtDuration, confirmDialog, toast } from '../util.js';

let root, ctx, st, timer;

// Playing a message counts as hearing it.
async function onPlay(e) {
  const v = st.items.find((x) => x.id === Number(e.target.dataset?.id));
  if (v && v.status === 'voicemail' && !v.heard) {
    v.heard = true;
    try { await post(`/voicemails/${v.id}/heard`, { heard: true }); } catch { /* retried next load */ }
  }
}

const nameOf = (v) => [v.first_name, v.last_name].filter(Boolean).join(' ') || fmtPhone(v.from_number) || 'Unknown caller';

const BADGE = {
  voicemail: (v) => (v.heard ? '<span class="badge">Heard</span>' : '<span class="badge green">New message</span>'),
  answered: () => '<span class="badge">You answered</span>',
  missed: () => '<span class="badge red">Missed, no message</span>',
  ringing: () => '<span class="badge">Ringing</span>',
};

async function load() {
  const [list, s, recs] = await Promise.all([get('/voicemails'), get('/settings'), get('/recordings')]);
  st.items = list.items;
  st.settings = s;
  st.recs = recs;
  ctx.newVoicemails = list.items.filter((v) => v.status === 'voicemail' && !v.heard).length;
  ctx.refreshNav();
  renderSettings();
  renderList();
}

function renderSettings() {
  const s = st.settings;
  $('#greeting', root).innerHTML = `<option value="">Spoken greeting (computer voice)</option>` +
    st.recs.map((r) => `<option value="${r.id}" ${r.id === s.inbound_greeting_id ? 'selected' : ''}>${esc(r.name)} (${fmtDuration(r.seconds)})</option>`).join('');
  $('#screen', root).checked = !!s.inbound_screen;
  $('#ring', root).value = s.inbound_ring_seconds;
  $('#gtext-wrap', root).hidden = !!s.inbound_greeting_id;
  $('#gtext', root).value = s.inbound_greeting_text;
  $('#forward-to', root).textContent = s.agent_phone ? fmtPhone(s.agent_phone) : 'no phone saved yet (add it in Settings)';
}

function renderList() {
  const el = $('#list', root);
  const unread = st.items.filter((v) => v.status === 'voicemail' && !v.heard).length;
  $('#markall', root).hidden = !unread;
  $('#count', root).textContent = unread ? `${unread} new message${unread === 1 ? '' : 's'}` : 'No new messages';
  if (!st.items.length) { el.innerHTML = '<div class="card empty">No calls yet. When someone calls your number, you will see it here.</div>'; return; }
  el.innerHTML = st.items.map((v) => `
    <div class="card vm ${v.status === 'voicemail' && !v.heard ? 'new' : ''}" data-id="${v.id}" style="margin-bottom:12px">
      <div class="row" style="flex-wrap:nowrap">
        <span class="avatar">${esc(initials({ first_name: v.first_name, last_name: v.last_name, phone: v.from_number }))}</span>
        <div style="min-width:0;flex:1"><strong>${esc(nameOf(v))}</strong>
          <div class="muted small">${v.contact_id ? esc(fmtPhone(v.from_number)) + ' &middot; ' : ''}${timeAgo(v.created_at)} &middot; ${fmtDateTime(v.created_at)}</div></div>
        ${(BADGE[v.status] || BADGE.missed)(v)}
      </div>
      ${v.has_audio ? `<audio controls preload="none" src="${esc(workerUrl() + v.audio_path)}" data-id="${v.id}" style="width:100%;margin-top:10px"></audio>
        <div class="muted small" style="margin-top:2px">${fmtDuration(v.rec_seconds)} long</div>` : ''}
      <div class="row" style="margin-top:10px">
        <button class="btn sm primary" data-act="call" data-id="${v.id}">Call back</button>
        <button class="btn sm" data-act="text" data-id="${v.id}">Text</button>
        ${v.status === 'voicemail' ? `<button class="btn sm" data-act="heard" data-id="${v.id}" data-heard="${v.heard ? 0 : 1}">${v.heard ? 'Mark as new' : 'Mark as heard'}</button>` : ''}
        <span class="spacer"></span>
        <button class="btn sm danger" data-act="delete" data-id="${v.id}">Delete</button>
      </div>
    </div>`).join('');
}

async function saveSetting(patch) {
  try {
    st.settings = await put('/settings', patch);
    renderSettings();
    toast('Saved', 'success');
  } catch (e) { toast(e.message, 'error'); await load(); }
}

async function contactFor(v) {
  const r = await post(`/voicemails/${v.id}/contact`);
  v.contact_id = r.contact_id;
  return r.contact_id;
}

export default {
  async mount(r, c) {
    root = r; ctx = c;
    st = { items: [], settings: {}, recs: [] };
    root.innerHTML = `
      <div class="page-head"><div><h1>Voicemail</h1><div class="sub" id="count">&nbsp;</div></div>
        <button class="btn" data-act="markall" id="markall" hidden>Mark all as heard</button></div>
      <details class="card" style="margin-top:6px">
        <summary>Call settings and greeting</summary>
        <div style="margin-top:12px">
        <p class="muted">Your cell phone rings first (<strong id="forward-to"></strong>). If you do not pick up, the caller leaves a message here, so your personal voicemail never fills up.</p>
        <label>Greeting callers hear<select id="greeting"></select>
          <small>Record or upload greetings on the <a href="#/voicemails">Recordings</a> page, then pick one here.</small></label>
        <label id="gtext-wrap">What the computer voice says<textarea id="gtext" rows="2"></textarea></label>
        <div class="field-row">
          <label>Ring your phone for (seconds)<input id="ring" type="number" min="10" max="45"></label>
        </div>
        <label class="inline"><input type="checkbox" id="screen"> Ask me to press 1 to take a call</label>
        <div class="muted small" style="margin-top:4px">Keep this on. It stops your phone company's voicemail from answering for you. When you answer you will hear who is calling, then press 1. Hang up or ignore it to send the caller to voicemail here.</div>
      </div>
      </details>
      <div id="list" style="margin-top:12px"></div>
`;
    root.onclick = async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const a = b.dataset.act;
      const v = st.items.find((x) => x.id === Number(b.dataset.id));
      try {
        if (a === 'markall') { await post('/voicemails/heard-all'); await load(); }
        else if (a === 'heard') { await post(`/voicemails/${v.id}/heard`, { heard: b.dataset.heard === '1' }); await load(); }
        else if (a === 'call') ctx.go(`#/dialer?c=${await contactFor(v)}`);
        else if (a === 'text') ctx.go(`#/inbox?c=${await contactFor(v)}`);
        else if (a === 'delete') {
          if (await confirmDialog('Delete this call?', 'The message is removed for good.', 'Delete', true)) { await del(`/voicemails/${v.id}`); await load(); }
        }
      } catch (err) { toast(err.message, 'error'); }
    };
    root.onchange = (e) => {
      if (e.target.id === 'greeting') saveSetting({ inbound_greeting_id: e.target.value });
      else if (e.target.id === 'screen') saveSetting({ inbound_screen: e.target.checked });
      else if (e.target.id === 'ring') saveSetting({ inbound_ring_seconds: Number(e.target.value) });
      else if (e.target.id === 'gtext') saveSetting({ inbound_greeting_text: e.target.value });
    };
    root.addEventListener('play', onPlay, true);
    await load();
    // Do not redraw the list while a message is playing, or the audio would cut off.
    timer = setInterval(() => { if (!document.hidden && ![...root.querySelectorAll('audio')].some((a) => !a.paused)) load().catch(() => {}); }, 20000);
  },
  unmount() { clearInterval(timer); root.removeEventListener('play', onPlay, true); root.onclick = root.onchange = null; },
};
