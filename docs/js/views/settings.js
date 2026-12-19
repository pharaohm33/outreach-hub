import { get, put, post, workerUrl } from '../api.js';
import { $, esc, fmtPhone, toast, TIMEZONES } from '../util.js';

let root, ctx;

function render() {
  const st = ctx.status, s = st.settings;
  const tzs = !s.timezone || TIMEZONES.includes(s.timezone) ? TIMEZONES : [s.timezone, ...TIMEZONES];
  const hm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const hours = (sel, max) => Array.from({ length: max + 1 }, (_, h) => `<option value="${h}" ${h === sel ? 'selected' : ''}>${h === 0 || h === 24 ? 'Midnight' : h === 12 ? 'Noon' : h < 12 ? h + ' AM' : h - 12 + ' PM'}</option>`).join('');
  root.innerHTML = `
    <div class="page-head"><div><h1>Settings</h1></div></div>
    <div class="grid cols-2" style="align-items:start">
      <div class="grid">
        <div class="card">
          <h2>SignalWire</h2>
          <ul class="steps">
            <li><span class="tick ${st.configured ? 'ok' : ''}">${st.configured ? '&#10003;' : ''}</span><div><strong>Credentials on your Worker</strong>
              <div class="muted small">${st.configured ? 'Found SIGNALWIRE_SPACE, SIGNALWIRE_PROJECT_ID and SIGNALWIRE_API_TOKEN.' : 'In Cloudflare, add <code>SIGNALWIRE_SPACE</code>, <code>SIGNALWIRE_PROJECT_ID</code> and <code>SIGNALWIRE_API_TOKEN</code> as secrets on your Worker, then reload.'}</div></div></li>
            <li><span class="tick ${st.sms_ready && st.voice_ready ? 'ok' : ''}">${st.sms_ready && st.voice_ready ? '&#10003;' : ''}</span><div><strong>Number and your phone</strong>
              <div class="muted small">${s.from_number ? `Sending from ${esc(fmtPhone(s.from_number))}${s.agent_phone ? `, calling you at ${esc(fmtPhone(s.agent_phone))}` : ''}` : 'Pick the SignalWire number to text and call from, and give your own cell phone.'}</div></div></li>
          </ul>
          <label style="margin-top:8px">Your cell phone <small>The dialer rings this number and connects each answered lead to you there.</small>
            <input id="agent_phone" type="tel" value="${esc(s.agent_phone)}" placeholder="(415) 555-0100"></label>
          <div class="row"><button class="btn" data-act="numbers" ${st.configured ? '' : 'disabled'}>${s.from_number ? 'Scan for new numbers' : 'Load my SignalWire numbers'}</button></div>
          <div id="numbers" style="margin-top:12px"></div>
          <p class="muted small" style="margin:12px 0 0">Connecting a number points its texting and calling webhooks at your Worker, replacing whatever they pointed to before. Added a number in SignalWire? Press Scan, then Connect. Under Use, choose how each number is used: only when you pick it, in the auto-rotate pool (texts spread evenly), or reserved for one deal. Use a number that is not in use elsewhere. US numbers also need 10DLC registration in SignalWire before carriers deliver marketing texts.</p>
        </div>

        <div class="card">
          <h2>Texting</h2>
          <div class="field-row">
            <label>Default drip: 1 text every (seconds)<small>Used when you drip a campaign. 60 = one text a minute.</small><input id="drip_seconds" type="number" min="1" max="86400" value="${s.drip_seconds || 60}"></label>
            <label>Fast send: texts per minute<small>Only when drip is off. Free Cloudflare plan: keep at 20 or below.</small><input id="sms_per_minute" type="number" min="1" max="90" value="${s.sms_per_minute}"></label>
            <label>Messaging Service SID <small>Optional, overrides the number</small><input id="messaging_service_sid" value="${esc(s.messaging_service_sid)}" placeholder="MG..."></label>
          </div>
          <label class="inline"><input type="checkbox" id="append_footer" ${s.append_footer ? 'checked' : ''}> Add an opt-out line to campaign texts</label>
          <label style="margin-top:10px">Opt-out line<input id="sms_footer" value="${esc(s.sms_footer)}"></label>
        </div>
      </div>

      <div class="grid">
        <div class="card">
          <h2>Deal texting hours</h2>
          <p class="muted small">Texts about a deal only go out between these times in the deal's own local time (taken from its state; Eastern for North Carolina, and so on). A text that would go out later waits and starts the next morning. Replies you approve are not held. Turn it off to text at any hour.</p>
          <label class="inline"><input type="checkbox" id="deal_hours" ${s.deal_hours === false ? '' : 'checked'}> Only text a deal's buyers during these hours</label>
          <div id="deal-hours-fields" class="field-row" style="margin-top:12px;${s.deal_hours === false ? 'opacity:.5' : ''}">
            <label>From<input type="time" id="deal_window_start" value="${hm(s.deal_window_start ?? 420)}"></label><label>Until<input type="time" id="deal_window_end" value="${hm(s.deal_window_end ?? 1230)}"></label></div>
        </div>

        <div class="card">
          <h2>Holidays</h2>
          <p class="muted small">By default <strong>no deal texts go out on major US holidays</strong> (federal holidays and Easter Sunday), on the calendar day where the deal is; the texts wait and go out the next day. The list comes from DeepSeek once a year and is checked against a built-in calendar. Texts you write by hand are never blocked.</p>
          <div class="row" style="flex-wrap:wrap;gap:8px;align-items:center"><button class="btn ${s.holiday_texts === true ? '' : 'primary'}" data-act="holiday-toggle" id="holiday-toggle">Texts on holidays: ${s.holiday_texts === true ? 'ON' : 'OFF (holidays skipped)'}</button>
            <button class="btn sm" data-act="holiday-refresh">Ask DeepSeek for this year's holidays</button></div>
          <div id="holiday-info" class="muted small" style="margin-top:10px">Checking today's date…</div>
        </div>

        <div class="card">
          <h2>New deal defaults</h2>
          <p class="muted small">How every new deal campaign starts, set up the way the PA deal ran. You can change either one on the campaign or on the deal.</p>
          <label>When a buyer answers a deal text<select id="reply_mode"><option value="auto" ${s.reply_mode === 'auto' ? 'selected' : ''}>Send the follow-up by itself to a clear yes</option><option value="manual" ${s.reply_mode === 'manual' ? 'selected' : ''}>I approve each follow-up (drafted for me, Telegram and here)</option><option value="off" ${s.reply_mode === 'off' ? 'selected' : ''}>Nothing, I answer in the Inbox</option></select></label>
          <label>When an Interested buyer answers a follow-up text<select id="touch_reply_mode"><option value="obvious" ${(s.touch_reply_mode || 'obvious') === 'obvious' ? 'selected' : ''}>A plain "No" closes them for that deal by itself; anything unclear asks me on Telegram</option><option value="ask" ${s.touch_reply_mode === 'ask' ? 'selected' : ''}>Everything asks me on Telegram first</option></select></label>
          <label>Touch-point follow-ups for interested buyers who go quiet<select id="nudge_default_mode"><option value="manual" ${(s.nudge_default_mode || 'manual') === 'manual' ? 'selected' : ''}>Ask me first (each text is drafted and asks you in Telegram)</option><option value="auto" ${s.nudge_default_mode === 'auto' ? 'selected' : ''}>Send automatically</option><option value="off" ${s.nudge_default_mode === 'off' ? 'selected' : ''}>Off</option></select></label>
        </div>

        <div class="card">
          <h2>Contact hours</h2>
          <p class="muted small">Off by default: texts and calls go out at any hour. Turn it on to hold campaign texts and block dialer calls outside a window (US rules generally allow 8 AM to 9 PM in the contact's own time zone).</p>
          <label class="inline"><input type="checkbox" id="enforce_hours" ${s.enforce_hours ? 'checked' : ''}> Only text and call during these hours</label>
          <div id="hours-fields" style="margin-top:12px;${s.enforce_hours ? '' : 'opacity:.5'}">
            <label>Time zone<select id="timezone"><option value="">(not set)</option>${tzs.map((t) => `<option ${t === s.timezone ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
            <div class="field-row"><label>From<select id="window_start">${hours(s.window_start, 23)}</select></label><label>Until<select id="window_end">${hours(s.window_end, 24)}</select></label></div>
          </div>
        </div>

        <div class="card">
          <h2>Dialer</h2>
          <div class="field-row">
            <label>Max call attempts<input id="max_attempts" type="number" min="1" max="20" value="${s.max_attempts}"></label>
            <label>Wait between attempts (hours)<input id="min_hours" type="number" min="0" max="720" value="${s.min_hours}"></label>
          </div>
          <label class="inline"><input type="checkbox" id="auto_vm" ${s.auto_vm ? 'checked' : ''}> Drop my default voicemail automatically when a machine answers</label>
          <label style="margin-top:10px">Call script <small>Shown while you talk. Supports {{first_name}}, {{last_name}}, {{company}}.</small>
            <textarea id="call_script" rows="5" placeholder="Hi {{first_name}}, this is Sam from ...">${esc(s.call_script)}</textarea></label>
        </div>

        <div class="card">
          <h2>Telegram alerts</h2>
          <p class="muted small">Get a Telegram message on your phone when someone texts you or leaves a voicemail.</p>
          ${st.telegram_ready ? '<div class="alert good" style="margin-bottom:10px">Telegram is connected to your Worker.</div>' : `<div class="alert" style="margin-bottom:10px">Not connected yet. <details><summary class="small">How to connect it (5 minutes)</summary>
            <ol class="small" style="margin:8px 0 0;padding-left:18px">
              <li>In Telegram, message <strong>@BotFather</strong>, send <code>/newbot</code>, and follow the steps. Copy the token it gives you. (You can reuse a bot you already have.)</li>
              <li>Open a chat with your new bot and send it any message, like "hi".</li>
              <li>Get your chat number: message <strong>@userinfobot</strong> in Telegram and it replies with your <em>Id</em>.</li>
              <li>In Cloudflare, open your Worker, <strong>Settings, Variables and Secrets</strong>, and add two secrets: <code>TELEGRAM_BOT_TOKEN</code> (the token) and <code>TELEGRAM_CHAT_ID</code> (your Id). Deploy, then come back and press <strong>Send test alert</strong>.</li>
            </ol></details></div>`}
          <label class="inline" style="display:flex"><input type="checkbox" id="tg_texts" ${s.tg_texts ? 'checked' : ''}> Alert me when someone texts me</label>
          <label class="inline" style="display:flex;margin-top:6px"><input type="checkbox" id="tg_optouts" ${s.tg_optouts ? 'checked' : ''}> Also alert me when someone replies STOP (off by default; they are still removed from texting). In Telegram: <code>/optouts on</code> or <code>/optouts off</code></label>
          <label class="inline" style="display:flex;margin-top:6px"><input type="checkbox" id="tg_voicemails" ${s.tg_voicemails ? 'checked' : ''}> Alert me about new voicemails</label>
          <label class="inline" style="display:flex;margin-top:6px"><input type="checkbox" id="tg_missed" ${s.tg_missed ? 'checked' : ''}> Alert me about missed calls with no message</label>
          <div class="row" style="margin-top:12px"><button class="btn" data-act="tgtest">Send test alert</button></div>
          <p class="muted small" style="margin:10px 0 0">Alerts include the sender's name or number and the text. They are sent only to your own Telegram chat.</p>
        </div>
      </div>
    </div>
    <div class="row" style="margin:16px 0"><button class="btn primary lg" data-act="save">Save settings</button></div>

    <div class="card">
      <h2>This browser</h2>
      <p class="muted small">Connected to <code>${esc(workerUrl())}</code>. The password is kept only in this browser.</p>
      <details><summary class="small">Webhook URLs (set automatically when you connect a number)</summary>
        <pre>Texts in:  ${esc(st.origin)}/hook/sms?k=(secret, set for you)
Calls in:  ${esc(st.origin)}/hook/inbound-call?k=(secret, set for you)</pre></details>
      <div class="row" style="margin-top:10px"><button class="btn danger" data-act="signout">Sign out</button></div>
    </div>`;
}

const val = (id) => { const el = $('#' + id, root); return el.type === 'checkbox' ? el.checked : el.value; };


async function loadHolidays() {
  const box = $('#holiday-info', root);
  if (!box) return;
  try {
    const h = await get('/holidays');
    const c = h.check;
    box.innerHTML = `${c.blocked ? `<strong>Today (${esc(c.date)}) is ${esc(c.holiday || 'a no-texting day')}: deal texts are on hold until tomorrow.</strong>` : `Today (${esc(c.date)}) is not a holiday, texts go out as usual.`}`
      + `<br>Next: ${h.upcoming.map((x) => `${esc(x.name)} ${esc(x.date)}`).join(' · ')}`
      + `<br>Source: ${esc(h.source)}${h.asked_at ? `, asked ${new Date(h.asked_at).toLocaleDateString()}` : ''}. Holiday texts are <strong>${h.holiday_texts ? 'ON' : 'OFF'}</strong>.`;
  } catch (err) { box.textContent = err.message; }
}

async function loadNumbers() {
  const box = $('#numbers', root);
  box.textContent = 'Scanning your SignalWire account…';
  const [nums, deals] = await Promise.all([get('/numbers'), get('/deals').catch(() => [])]);
  if (!nums.length) { box.innerHTML = '<div class="alert">No phone numbers on this SignalWire project yet. Buy one in your SignalWire dashboard first.</div>'; return; }
  const fresh = nums.filter((n) => !n.connected && !n.is_default).length;
  box.innerHTML = `<div class="muted small" style="margin-bottom:8px">${nums.length} number${nums.length === 1 ? '' : 's'} found${fresh ? `, <strong>${fresh} not connected yet</strong>` : ', all connected'}.</div>`
    + nums.map((n) => `<div class="row" style="margin-bottom:8px;flex-wrap:wrap">
      <strong>${esc(fmtPhone(n.phone_number))}</strong> <span class="muted small">${esc(n.name)}${n.sms ? '' : ' (no SMS)'}${n.voice ? '' : ' (no voice)'}</span>
      ${n.is_default ? '<span class="badge green">Default sender</span>' : ''}
      ${n.connected || n.is_default ? '<span class="badge green">Receiving texts and calls</span>' : '<span class="badge red">New: not connected</span>'}
      <span class="spacer"></span>
      ${n.sms ? `<label class="small muted" style="display:flex;align-items:center;gap:6px">Use <select data-act="rule" data-phone="${esc(n.phone_number)}" style="width:auto;padding:5px 8px;font-size:13px">
        <option value="general" ${n.mode === 'general' ? 'selected' : ''}>Only when I pick it</option>
        <option value="rotate" ${n.mode === 'rotate' ? 'selected' : ''}>Auto-rotate pool</option>
        ${deals.filter((d) => d.status === 'active' || d.id === n.deal_id).map((d) => `<option value="deal:${d.id}" ${n.mode === 'deal' && n.deal_id === d.id ? 'selected' : ''}>Reserved for: ${esc(d.name)}</option>`).join('')}</select></label>` : ''}
      ${n.connected || n.is_default ? '' : `<button class="btn sm primary" data-act="connect-num" data-sid="${esc(n.sid)}">Connect</button>`}
      ${n.is_default ? '' : `<button class="btn sm" data-act="default-num" data-sid="${esc(n.sid)}" data-phone="${esc(n.phone_number)}">Make default sender</button>`}</div>`).join('');
}

export default {
  async mount(r, c) {
    root = r; ctx = c;
    await ctx.refreshStatus();
    render();
    loadHolidays();
    root.onchange = async (e) => {
      if (e.target.matches('select[data-act=rule]')) {
        const [mode, dealId] = e.target.value.split(':');
        try {
          await put('/numbers/rule', { phone_number: e.target.dataset.phone, mode, deal_id: dealId ? Number(dealId) : undefined });
          toast('Saved', 'success');
          await loadNumbers();
        } catch (err) { toast(err.message, 'error'); await loadNumbers(); }
      } else if (e.target.id === 'enforce_hours') $('#hours-fields', root).style.opacity = e.target.checked ? '' : '.5';
      else if (e.target.id === 'deal_hours') $('#deal-hours-fields', root).style.opacity = e.target.checked ? '' : '.5';
      else if (/^tg_/.test(e.target.id)) { // alert switches save as soon as you flip them
        try { ctx.status.settings = await put('/settings', { [e.target.id]: e.target.checked }); toast('Saved', 'success'); } catch (err) { toast(err.message, 'error'); e.target.checked = !e.target.checked; }
      }
    };
    root.onclick = async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const act = b.dataset.act;
      try {
        if (act === 'numbers') await loadNumbers();
        else if (act === 'connect-num') {
          b.disabled = true;
          await post('/numbers/connect', { phone_sid: b.dataset.sid });
          toast('Connected. Texts and calls to that number now reach this app.', 'success');
          await loadNumbers();
        } else if (act === 'default-num') {
          b.disabled = true;
          await post('/setup', { phone_sid: b.dataset.sid, phone_number: b.dataset.phone, agent_phone: $('#agent_phone', root).value.trim() });
          toast('Default sender changed.', 'success');
          await ctx.refreshStatus();
          render();
          await loadNumbers();
        } else if (act === 'save') {
          const body = {};
          for (const id of ['agent_phone', 'drip_seconds', 'enforce_hours', 'sms_per_minute', 'messaging_service_sid', 'append_footer', 'sms_footer', 'timezone', 'window_start', 'window_end', 'max_attempts', 'min_hours', 'auto_vm', 'call_script', 'tg_texts', 'tg_optouts', 'tg_voicemails', 'tg_missed']) body[id] = val(id);
          const mins = (id) => { const [h, m] = ($('#' + id, root).value || '').split(':').map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : undefined; };
          body.reply_mode = $('#reply_mode', root).value; body.touch_reply_mode = $('#touch_reply_mode', root).value; body.nudge_default_mode = $('#nudge_default_mode', root).value;
          body.deal_hours = $('#deal_hours', root).checked; body.deal_window_start = mins('deal_window_start'); body.deal_window_end = mins('deal_window_end');
          ctx.status.settings = await put('/settings', body);
          toast('Settings saved', 'success');
          await ctx.refreshStatus();
        } else if (act === 'holiday-toggle') {
          b.disabled = true;
          const on = !(ctx.status.settings.holiday_texts === true);
          ctx.status.settings = await put('/settings', { holiday_texts: on });
          toast(on ? 'Holiday texts are ON: texts will also go out on holidays.' : 'Holiday texts are OFF: no deal texts on major holidays.', 'success');
          await ctx.refreshStatus();
          render();
          await loadHolidays();
          await loadNumbers();
        } else if (act === 'holiday-refresh') {
          b.disabled = true;
          const r = await post('/holidays/refresh', {});
          toast(`DeepSeek gave ${r.count} holidays for ${r.year}.`, 'success');
          await loadHolidays();
          b.disabled = false;
        } else if (act === 'tgtest') {
          b.disabled = true;
          const tg = await post('/telegram/test', { app_url: location.origin + location.pathname });
          if (tg.buttons) toast('Test alert sent. List buttons on text alerts are on.', 'success');
          else toast(`Alert sent, but the list buttons did not connect: ${tg.buttons_error || 'unknown reason'}`, 'error');
          b.disabled = false;
        } else if (act === 'signout') ctx.signOut();
      } catch (err) { toast(err.message, 'error'); if (b) b.disabled = false; }
    };
  },
  unmount() { root.onclick = root.onchange = null; },
};
