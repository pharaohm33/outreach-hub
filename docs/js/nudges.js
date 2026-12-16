// The touch-point follow-up schedule for interested buyers on one deal: mode, who is on it, what each text says.
// One component, used on the Deals page and on the SMS Campaigns page, so both always show and do the same thing.
import { get, post, put } from './api.js';
import { $, esc, fmtPhone, fullName, modal, toast } from './util.js';

const INTENTS = { no: 'a clear no', pause: 'a pause with a date', pictures: 'wants pictures', price: 'price objection', yes: 'wants to move forward', question: 'a question', mixed: 'a no with a want', unclear: 'unclear' };
const MODE_TEXT = {
  manual: 'Ask me first (each text is drafted and asks you in Telegram)',
  auto: 'Send automatically',
  off: 'Off',
};

/** A text you write yourself to a buyer who answered a follow-up. It goes out at once through the normal send (opted-out buyers are refused there), and a waiting proposal about that reply is marked as answered by you. */
async function sendReplyHere(contactId, text, proposalId = 0) {
  const body = String(text || '').trim();
  if (!body) throw new Error('Write a message first.');
  const m = await post(`/contacts/${contactId}/messages`, { body });
  if (m && m.status === 'failed') throw new Error(m.error || 'The text did not go out.');
  if (proposalId) await post(`/proposals/${proposalId}/answer`).catch(() => {});   // "Already handled" is fine
  return m;
}

/** When a schedule text is due, in plain words. */
function dueIn(ms) {
  const d = ms - Date.now();
  if (d <= 0) return 'due now (goes out inside texting hours)';
  const h = Math.round(d / 3600000);
  return h < 1 ? 'in under an hour' : h < 48 ? `in about ${h} hour${h === 1 ? '' : 's'}` : `in about ${Math.round(h / 24)} days`;
}

function html(g) {
  const names = g.would_start.map((x) => esc(x.name)).join(', ');
  const status = (r) => r.status === 'draft' ? '<span class="badge red">Needs your OK</span>'
    : r.status === 'active' ? `<span class="badge">Text ${r.step} of ${g.total}</span> <span class="muted small">${esc(dueIn(r.due_at))}</span>`
    : r.status === 'paused' ? '<span class="badge">Paused</span> <span class="muted small">the schedule is off</span>'
    : r.status === 'done' ? '<span class="badge green">All sent</span>' : `<span class="badge">Stopped</span> <span class="muted small">${esc(r.note)}</span>`;
  const rows = g.rows.map((r) => `<tr><td><strong>${esc(fullName(r))}</strong><div class="muted small">${esc(fmtPhone(r.phone))}</div></td>
      <td>${status(r)}${r.last_sent_at ? `<div class="muted small">Last sent: text ${esc(r.sent_n || '?')}, ${esc(new Date(r.last_sent_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))} (${r.sent_how === 'telegram' ? 'you approved it in Telegram' : r.sent_how === 'hub' ? 'you approved it here' : r.sent_how === 'auto' ? 'went out by itself: this deal is on Send automatically' : 'how it was approved was not recorded'})</div>` : ''}${r.status === 'draft' ? `<div class="small" style="white-space:pre-wrap;margin-top:4px">${esc(r.draft)}</div>` : ''}</td>
      <td style="white-space:nowrap">${r.status === 'draft' ? `<button class="btn sm primary" data-nact="send" data-id="${r.contact_id}">Send</button> ` : ''}${r.status === 'stopped' && /replied/.test(r.note) ? `<button class="btn sm" data-nact="resume" data-id="${r.contact_id}" title="They already have what they need: keep the follow-ups going">Put back on schedule</button> ` : ''}${r.status === 'stopped' && /replied/.test(r.note) ? `<button class="btn sm primary" data-nact="reply" data-id="${r.contact_id}">Reply</button> ` : ''}${['draft', 'active'].includes(r.status) ? `<button class="btn sm" data-nact="skip" data-id="${r.contact_id}">Skip this text</button> <button class="btn sm" data-nact="stop" data-id="${r.contact_id}">Stop</button>` : ''}</td></tr>`).join('');
  return `<div class="card" style="margin-bottom:12px"><h2 style="margin:0 0 8px">Touch-point follow-ups</h2><div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px;padding:10px 12px;border-radius:8px;border:2px solid ${g.mode === 'off' ? '#f59e0b' : '#22c55e'};background:${g.mode === 'off' ? 'rgba(245,158,11,.16)' : 'rgba(34,197,94,.16)'}"><div style="flex:1;min-width:150px"><div style="font-size:15px;font-weight:700">${g.mode === 'off' ? '\u23F8 OFF' : '\u2705 ON'}</div><div class="muted small">${g.mode === 'off' ? 'Nothing goes out. Waiting buyers are paused.' : g.mode === 'auto' ? 'They send by themselves.' : 'Each one asks you in Telegram first.'}</div></div><button class="btn ${g.mode === 'off' ? 'primary' : ''}" data-nact="toggle">${g.mode === 'off' ? 'Turn ON' : 'Turn OFF'}</button></div>
    <div class="muted small" style="margin-bottom:8px">For buyers on the Interested list who got the details and then went quiet: asks if they are interested and want a walkthrough${g.deadline_sentence ? ', and says &ldquo;' + esc(g.deadline_sentence.replace(/\.$/, '')) + '&rdquo;' : ''}. It ends the moment they reply, move off the list or opt out, and nothing goes out after the offer deadline. Texts only go out inside the deal's texting hours${g.time ? ' (' + esc(g.time.window_text) + ', ' + esc(g.time.tz_name) + ')' : ''}.</div>
    <label class="inline small" style="display:flex;gap:8px;align-items:center;margin-bottom:8px">Mode <select data-nmode style="width:auto">${Object.entries(MODE_TEXT).map(([k, v]) => `<option value="${k}"${k === g.mode ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select>${g.is_default ? '<span class="muted small">your default (Settings)</span>' : ''}</label>
    ${g.mode === 'off' ? `<div class="small" style="margin-bottom:8px">${g.would_start.length ? `Turning it on starts the schedule for <b>${g.would_start.length}</b> buyer${g.would_start.length === 1 ? '' : 's'} now: ${names}.` : 'No interested buyers are waiting on a reply right now. Buyers join the schedule when you send them the deal details.'} Nothing is sent until you turn it on.</div>` : ''}
    <details style="margin-bottom:8px"><summary class="small" style="cursor:pointer">The ${g.total} texts <span class="muted">(sample name &ldquo;Alex&rdquo;)</span></summary>
      ${g.steps.map((x, i) => `<div class="small" style="margin-top:6px"><b>Text ${i + 1}</b> <span class="muted">${i === 0 ? 'first, ' : ''}${x.hours} hour${x.hours === 1 ? '' : 's'} after ${i === 0 ? 'the text they last got' : 'the one before'}${i === g.total - 1 && g.deadline ? ' (moved to the day before the deadline)' : ''}</span><div style="white-space:pre-wrap">${esc(g.previews[i])}</div></div>`).join('')}
      <div style="margin-top:8px"><button class="btn sm" data-nact="edit">Edit the texts</button> <span class="muted small">Applies to every deal.</span></div></details>
    ${g.proposals?.length ? `<div class="card" style="padding:10px;margin-bottom:10px;border-left:3px solid #f59e0b"><strong>Replies to your follow-ups</strong> <span class="muted small">(a plain no is handled by itself; anything else waits for you)</span>${g.proposals.map((p) => `<div data-prop="${p.id}" data-cid="${p.contact_id}" style="margin-top:8px;padding-top:8px;border-top:1px solid var(--border, #2a2f45)"><strong>${esc(fullName(p))}</strong> <span class="badge">${esc(INTENTS[p.intent] || p.intent)}</span><div class="small" style="margin-top:2px">&ldquo;${esc(p.reply)}&rdquo;</div>${p.draft ? `<div class="small muted" style="white-space:pre-wrap;margin-top:4px">Draft: ${esc(p.draft)}</div>` : ''}<div style="margin-top:6px">${p.status === 'auto' ? `<span class="small">Marked Not interested in this deal by itself (not on do-not-text).</span> <button class="btn sm primary" data-pact="undo" data-id="${p.id}">Undo, keep chasing</button> <button class="btn sm" data-pact="dnc" data-id="${p.id}">Also do-not-text</button>` : `${p.intent === 'pause' && p.hold_until ? `<button class="btn sm primary" data-pact="pause" data-id="${p.id}">Pause until ${esc(new Date(p.hold_until).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }))}</button> ` : ''}${p.draft ? `<button class="btn sm primary" data-pact="send" data-id="${p.id}">Send this reply</button> ` : ''}${p.intent === 'no' || (!p.draft && p.intent !== 'pause') ? `<button class="btn sm ${p.intent === 'no' ? 'primary' : ''}" data-pact="none" data-id="${p.id}">Not interested in this deal</button> ` : ''}<button class="btn sm" data-pact="keep" data-id="${p.id}">Keep chasing</button> <button class="btn sm" data-pact="answer" data-id="${p.id}">I'll answer it</button>`}</div><div style="margin-top:6px;display:flex;gap:6px;align-items:flex-end"><textarea class="np-text" rows="2" style="flex:1;min-width:0" placeholder="Or type your own reply to ${esc(p.first_name || 'them')} here"></textarea><button class="btn sm primary" data-preply="${p.id}">Send my reply</button></div></div>`).join('')}</div>` : ''}
    ${g.rows.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Buyer</th><th>Where they are</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : ''}</div>`;
}

function editTexts(g, done) {
  const rowsHtml = Array.from({ length: 6 }, (_, i) => {
    const x = g.steps[i] || { hours: 24, body: '' };
    return `<div style="margin-bottom:8px"><div class="small"><b>Text ${i + 1}</b> &middot; send <input class="nd-h" type="number" min="1" max="720" value="${x.hours}" style="width:70px"> hours after ${i === 0 ? 'the text they last got' : 'the one before'}${i >= g.steps.length ? ' <span class="muted">(leave empty to skip)</span>' : ''}</div><textarea class="nd-b" rows="3" style="width:100%">${esc(x.body)}</textarea></div>`;
  }).join('');
  const m = modal({ title: 'Edit the follow-up texts', body: `<div class="muted small" style="margin-bottom:8px">Words you can use: {{first_name}} {{type}} {{city}} {{state}} {{link}} {{pictures}} {{deadline_sentence}} (the written-offer deadline, empty when the deal has none). The opt-out line is added by itself. Empty texts are dropped. Applies to every deal.</div>${rowsHtml}`,
    actions: [{ label: 'Cancel' }, { label: 'Save', kind: 'primary', onClick: async () => {
      const hs = [...m.el.querySelectorAll('.nd-h')], bs = [...m.el.querySelectorAll('.nd-b')];
      await put('/settings', { nudge_steps: JSON.stringify(bs.map((b, i) => ({ hours: Number(hs[i].value), body: b.value.trim() })).filter((x) => x.body)) });
      toast('Saved'); await done();
    } }] });
}

/** Fill `el` with the schedule card for one deal and keep it working (buttons, mode, edit). Safe to call again on the same element. */
export async function mountNudges(el, dealId) {
  let g = null;
  const refresh = async () => {
    g = await get(`/deals/${dealId}/nudges`).catch(() => null);
    el.innerHTML = g ? html(g) : '';
  };
  el.onclick = async (e) => {
    const rb = e.target.closest('[data-preply]');
    if (rb) {
      e.stopPropagation();
      const box = rb.closest('[data-prop]'), ta = box.querySelector('.np-text');
      if (!ta.value.trim()) return toast('Write a message first.', 'error');
      rb.disabled = true;
      try { await sendReplyHere(Number(box.dataset.cid), ta.value, Number(rb.dataset.preply)); toast('Sent'); } catch (err) { toast(err.message, 'error'); }
      return refresh();
    }
    const pb = e.target.closest('[data-pact]');
    if (pb) {
      e.stopPropagation();
      try { const r = await post(`/proposals/${pb.dataset.id}/${pb.dataset.pact}`); toast(r.said || 'Done'); } catch (err) { toast(err.message, 'error'); }
      return refresh();
    }
    const b = e.target.closest('[data-nact]');
    if (!b) return;
    e.stopPropagation();
    const act = b.dataset.nact, id = Number(b.dataset.id);
    try {
      if (act === 'toggle') {
        const on = g.default_mode && g.default_mode !== 'off' ? g.default_mode : 'manual', r = await put(`/deals/${dealId}/nudges`, { mode: g.mode === 'off' ? on : 'off' });
        await refresh();
        return toast(r.mode === 'off' ? 'Touch-point follow-ups are off' : `Touch-point follow-ups are on${r.started ? ': started for ' + r.started + ' buyer' + (r.started === 1 ? '' : 's') : ''}`);
      }
      if (act === 'edit') return editTexts(g, refresh);
      if (act === 'reply') {
        const row = g.rows.find((x) => x.contact_id === id);
        const m = modal({ title: `Reply to ${fullName(row)}`, body: `<textarea id="nd-reply" rows="6" style="width:100%" placeholder="Your message"></textarea><div class="muted small">It goes out right away. Their schedule stays stopped.</div>`,
          actions: [{ label: 'Cancel' }, { label: 'Send', kind: 'primary', onClick: async () => { await sendReplyHere(id, $('#nd-reply', m.el).value); toast('Sent'); await refresh(); } }] });
        return;
      }
      if (act === 'send') {
        const row = g.rows.find((x) => x.contact_id === id);
        const m = modal({ title: `Send follow-up to ${fullName(row)}`, body: `<textarea id="nd-text" rows="7" style="width:100%">${esc(row.draft)}</textarea><div class="muted small">Edit it if you like. It goes out within a minute.</div>`,
          actions: [{ label: 'Cancel' }, { label: 'Send', kind: 'primary', onClick: async () => { await post(`/deals/${dealId}/nudges/${id}`, { action: 'send', text: $('#nd-text', m.el).value }); toast('Queued'); await refresh(); } }] });
        return;
      }
      await post(`/deals/${dealId}/nudges/${id}`, { action: act });
      toast(act === 'skip' ? 'Skipped' : act === 'resume' ? 'Back on the schedule' : 'Follow-ups stopped for them'); await refresh();
    } catch (err) { toast(err.message, 'error'); await refresh(); }
  };
  el.onchange = async (e) => {
    if (!e.target.matches('[data-nmode]')) return;
    e.stopPropagation();
    try {
      const r = await put(`/deals/${dealId}/nudges`, { mode: e.target.value });
      await refresh();
      toast(r.mode === 'off' ? 'Touch-point follow-ups are off' : `Touch-point follow-ups are on${r.started ? ': started for ' + r.started + ' buyer' + (r.started === 1 ? '' : 's') : ''}`);
    } catch (err) { toast(err.message, 'error'); await refresh(); }
  };
  await refresh();
}
