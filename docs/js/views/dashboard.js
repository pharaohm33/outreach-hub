import { get } from '../api.js';
import { esc, fullName, fmtDateTime, fmtDuration, fmtPhone, toast, download } from '../util.js';

const CALL_LABEL = (c) => {
  if (c.vm_dropped) return '<span class="badge s-voicemailed">Voicemail dropped</span>';
  if (c.answered_by === 'human') return '<span class="badge green">Answered</span>';
  if (c.status === 'no-answer' || c.status === 'busy' || c.status === 'failed' || c.status === 'canceled') return '<span class="badge">No answer</span>';
  if (c.answered_by) return '<span class="badge">Machine</span>';
  return `<span class="badge">${esc(c.status)}</span>`;
};

const usd = (n, d = 2) => (n == null ? 'n/a' : '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
const PERIODS = [['24h', 'Last 24 hours'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days']];
const balText = (b, name, where) => (b && b.amount != null ? `${b.currency && b.currency !== 'USD' ? `${b.amount.toFixed(2)} ${b.currency}` : usd(b.amount)}${b.available === false ? ' (not available for use)' : ''}${b.low_threshold != null && b.amount < b.low_threshold ? ' (below your low-balance alert)' : ''}`
  : b && b.configured === false ? 'Not set up' : b && b.missing ? 'Not set up' : b && b.error ? esc(b.error) : b && b.needs_token ? `Add a Personal Access Token as the Worker secret <code>SIGNALWIRE_PAT</code> to show it, or check ${where}.` : `Not shown by ${name}'s API. Check ${where}.`);
/** Activity score vs what actually happened to the first text, so you can see which scores are worth texting. */
function scoreCard(r) {
  if (!r) return '<h2>Activity score vs delivery</h2><p class="muted">Loading&hellip;</p>';
  if (r.error) return `<h2>Activity score vs delivery</h2><p class="muted">${esc(r.error)}</p>`;
  if (!r.bands.length) return '<h2>Activity score vs delivery</h2><p class="muted">Nothing to show yet. Import a file that has activity scores and send a campaign.</p>';
  const pct = (n, d) => (d ? Math.round((n / d) * 100) + '%' : '');
  return `<h2 style="margin:0 0 6px">Activity score vs delivery</h2>
    <p class="muted small" style="margin:0 0 8px">First text to each person, grouped by the skip-trace file's activity score. "Not delivered" is a bounced text (disconnected or non-mobile number).</p>
    <div class="table-wrap"><table><thead><tr><th>Score</th><th>Texted</th><th>Delivered</th><th>Not delivered</th><th>No report yet</th><th>Replied</th><th>Said stop</th></tr></thead><tbody>${r.bands.map((b) => `<tr><td>${esc(b.band)}</td><td>${b.texted}</td><td>${b.delivered} <span class="muted small">${pct(b.delivered, b.texted)}</span></td><td>${b.not_delivered} <span class="muted small">${pct(b.not_delivered, b.texted)}</span></td><td>${b.no_report}</td><td>${b.replied} <span class="muted small">${pct(b.replied, b.texted)}</span></td><td>${b.stopped}</td></tr>`).join('')}</tbody></table></div>`;
}
/** Texts that did not go through: why, the person's activity score, whether they replied or opted out, and how each of your numbers is doing. */
const FAILED_PAGE = 25;
function failedCard(r, ui = { open: true, camp: '', page: 0 }) {
  const campId = ui.camp;
  const head = '<h2 style="margin:0 0 6px">Failed texts</h2>';
  if (!r) return head + '<p class="muted">Loading&hellip;</p>';
  if (r.error) return head + `<p class="muted">${esc(r.error)}</p>`;
  const f = r.failed;
  if (!f || !f.summary.texts) return head + '<p class="muted">No failed texts. When a text bounces it is listed here with the reason and the activity score.</p>';
  const m = f.summary, avg = (a, n) => (a == null ? 'n/a' : `${a.toFixed(0)} <span class="muted small">(${n} scored)</span>`);
  const rate = (n, d) => (d ? Math.round((n / d) * 100) + '%' : '');
  const kind = (k) => `<span class="badge${k === 'permanent' ? '' : ' green'}">${k === 'permanent' ? 'Dead number' : k === 'opted out' ? 'Opted out' : 'Temporary'}</span>`;
  const nums = f.by_number.map((n) => `<tr><td>${esc(fmtPhone(n.number))}</td><td>${n.texted}</td><td>${n.failed}</td><td>${rate(n.failed, n.texted)}</td></tr>`).join('');
  const people = campId ? f.people.filter((x) => String(x.campaign_id) === String(campId)) : f.people;
  const camps = f.by_campaign.map((c) => `<tr><td>${esc(c.name)}</td><td>${c.texted}</td><td>${c.failed} <span class="muted small">${rate(c.failed, c.texted)}</span></td><td>${c.permanent}</td><td>${c.temporary}</td><td>${c.avg_score == null ? '<span class="muted">none</span>' : c.avg_score.toFixed(0) + ` <span class="muted small">(${c.scored})</span>`}</td><td>${c.replied}</td><td>${c.stopped}</td></tr>`).join('');
  const pages = Math.max(1, Math.ceil(people.length / FAILED_PAGE)), page = Math.min(ui.page, pages - 1), shown = people.slice(page * FAILED_PAGE, (page + 1) * FAILED_PAGE);
  const rowsHtml = shown.map((x) => `<tr><td>${fmtDateTime(x.at)}</td><td>${esc(x.name)}</td><td>${esc(fmtPhone(x.phone))}</td><td>${x.score == null ? '<span class="muted">none</span>' : x.score}</td>
    <td>${kind(x.kind)} <span class="muted small">${esc(x.why)}${x.texts > 1 ? ` (${x.texts} texts)` : ''}</span></td><td>${esc(x.campaign)}</td><td>${esc(fmtPhone(x.from_number))}</td><td>${x.replied ? 'Yes' : '<span class="muted">No</span>'}</td><td>${x.stopped ? 'Yes' : '<span class="muted">No</span>'}</td></tr>`).join('');
  const toggle = `<button class="btn sm" id="failed-toggle" aria-expanded="${ui.open}">${ui.open ? 'Minimize' : 'Show details'}</button>`;
  const summary = `<p style="margin:0 0 8px"><b>${m.people}</b>`;
  if (!ui.open) return `<div class="row" style="justify-content:space-between;gap:8px">${head}${toggle}</div>
    <p class="muted" style="margin:0"><b>${m.people}</b> ${m.people === 1 ? 'person' : 'people'} failed (${m.permanent} dead numbers, ${m.temporary} temporary, ${m.replied} replied, ${m.stopped} opted out). Minimized.</p>`;
  return `<div class="row" style="justify-content:space-between;gap:8px">${head}${toggle}</div>
    <p style="margin:0 0 8px"><b>${m.people}</b> ${m.people === 1 ? 'person' : 'people'} had a text that did not go through (${m.texts} failed ${m.texts === 1 ? 'text' : 'texts'}):
      <b>${m.permanent}</b> dead or non-mobile numbers, <b>${m.temporary}</b> temporary. <b>${m.replied}</b> replied anyway, <b>${m.stopped}</b> opted out.</p>
    <p class="muted small" style="margin:0 0 8px">Average activity score: failed ${avg(m.avg_score_failed, m.scored_failed)} vs delivered ${avg(m.avg_score_delivered, m.scored_delivered)}. A group of fewer than 50 texts is only a rough guide.</p>
    ${nums ? `<div class="table-wrap" style="margin-bottom:8px"><table><thead><tr><th>Your number</th><th>Texted</th><th>Failed</th><th>Failure rate</th></tr></thead><tbody>${nums}</tbody></table></div>` : ''}
    ${camps ? `<h3 style="margin:8px 0 6px">By campaign</h3><div class="table-wrap" style="margin-bottom:8px"><table><thead><tr><th>Campaign</th><th>People texted</th><th>Failed</th><th>Dead number</th><th>Temporary</th><th>Avg activity score of failed</th><th>Replied</th><th>Opted out</th></tr></thead><tbody>${camps}</tbody></table></div>` : ''}
    <div class="row" style="justify-content:space-between;margin:8px 0 6px;gap:8px"><h3 style="margin:0">Every failed person${campId ? ' in this campaign' : ''} <span class="muted small">(${people.length})</span></h3>
      <span class="row" style="gap:6px"><select id="failed-camp" aria-label="Show one campaign"><option value="">All campaigns</option>${f.by_campaign.filter((c) => c.failed).map((c) => `<option value="${c.id}"${String(c.id) === String(campId) ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select><button class="btn sm" id="failed-csv">Download all as CSV</button></span></div>
    <div class="table-wrap"><table><thead><tr><th>When</th><th>Name</th><th>Number</th><th>Activity score</th><th>Why</th><th>Campaign</th><th>Sent from</th><th>Replied</th><th>Opted out</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>
    ${people.length > FAILED_PAGE ? `<div class="row" style="justify-content:space-between;margin-top:8px;gap:8px"><span class="muted small">Showing ${page * FAILED_PAGE + 1}&ndash;${Math.min(people.length, (page + 1) * FAILED_PAGE)} of ${people.length}</span>
      <span class="row" style="gap:6px"><button class="btn sm" id="failed-prev"${page === 0 ? ' disabled' : ''}>Previous ${FAILED_PAGE}</button><span class="muted small">Page ${page + 1} of ${pages}</span><button class="btn sm" id="failed-next"${page >= pages - 1 ? ' disabled' : ''}>Next ${FAILED_PAGE}</button></span></div>` : ''}
`;
}
/** H51: what campaigns cost: spent so far against what is still in the pipeline, as three figures and a row per campaign (an estimate; the pipeline is the most it can cost). */
function costCard(u) {
  if (!u) return '<h2>Campaign cost</h2><p class="muted">Loading&hellip;</p>';
  const cc = u.campaign_cost;
  if (u.error || !cc) return `<h2>Campaign cost</h2><p class="muted">${esc(u.error || 'The hub did not send the campaign cost yet: deploy the newest Worker.')}</p>`;
  if (!cc.sent && !cc.waiting) return '<h2>Campaign cost</h2><p class="muted">No campaign has sent or queued any texts yet.</p>';
  const big = (label, value, sub) => `<div class="card stat" style="margin:0"><div class="num">${value}</div><div class="lbl">${label}</div><div class="muted small">${sub}</div></div>`;
  const rows = cc.campaigns.map((c) => `<tr><td>${esc(c.name)}</td><td>${esc(c.status)}</td><td>${c.sent}</td><td>${usd(c.spent)}</td><td>${c.waiting}</td><td>${usd(c.pipeline)}</td><td>${usd(c.spent + c.pipeline)}</td></tr>`).join('');
  return `<h2 style="margin:0 0 10px">Campaign cost</h2>
    <div class="grid cols-3">${big('Spent so far', usd(cc.spent), `${cc.sent} texts sent`)}${big('In the pipeline', usd(cc.pipeline), `${cc.waiting} texts waiting`)}${big('Total when all are sent', usd(cc.total), 'spent + pipeline')}</div>
    <div class="table-wrap" style="margin-top:10px"><table><thead><tr><th>Campaign</th><th>Status</th><th>Sent</th><th>Spent</th><th>Waiting</th><th>Pipeline</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="muted small" style="margin:6px 0 0">Estimated at about ${usd(cc.rate, 4)} a text segment. The pipeline counts every queued first text and follow-up, so it is the most it can cost: buyers who reply are not texted again, and a paused campaign sends nothing until you resume it.</p>`;
}
function usageCard(u) {
  if (!u) return '<h2>Usage and cost</h2><p class="muted">Loading&hellip;</p>';
  if (u.error) return `<h2>Usage and cost</h2><p class="muted">${esc(u.error)}</p>`;
  const sms = u.sms, ds = u.deepseek;
  const smsRows = PERIODS.map(([k, label]) => { const p = sms.periods[k]; return `<tr><td>${label}</td><td>${p.count}</td><td>${usd(p.cost)}</td><td>${p.avg == null ? 'n/a' : usd(p.avg, 4)}${p.estimated ? ` <span class="muted small">(${p.estimated} not priced yet)</span>` : ''}</td></tr>`; }).join('');
  const numRows = sms.by_number.map((n) => `<tr><td>${esc(n.number)}</td><td>${n.count}</td><td>${usd(n.cost)}</td><td>${usd(n.avg, 4)}</td></tr>`).join('');
  const dsRows = PERIODS.map(([k, label]) => { const p = ds.periods[k]; return p.calls ? `<tr><td>${label}</td><td>${p.calls}</td><td>${p.tokens.toLocaleString('en-US')}</td><td>about ${usd(p.cost, 4)}</td><td>about ${usd(p.avg, 4)}</td></tr>` : ''; }).join('');
  return `<div class="row" style="justify-content:space-between"><h2 style="margin:0">Usage and cost</h2><span class="muted small">Also in Telegram: send <code>/usage</code></span></div>
    <div class="grid cols-2" style="margin-top:12px">
      <div><h3 style="margin:0 0 6px">Texts (SignalWire)</h3>
        <div class="alert" style="margin:0 0 8px"><strong>Available funds:</strong> ${balText(sms.balance, 'SignalWire', 'the SignalWire dashboard')}</div>
        <div class="table-wrap"><table><thead><tr><th></th><th>Texts</th><th>Cost</th><th>Average per text</th></tr></thead><tbody>${smsRows}</tbody></table></div>
        ${numRows ? `<div class="table-wrap" style="margin-top:8px"><table><thead><tr><th>Your number (30 days)</th><th>Texts</th><th>Cost</th><th>Average per text</th></tr></thead><tbody>${numRows}</tbody></table></div>` : ''}
        <p class="muted small" style="margin:6px 0 0">${sms.source === 'estimate' ? 'SignalWire prices could not be read, so these are estimates.' : 'Prices are what SignalWire charged; a text not priced yet is estimated.'}</p></div>
      <div><h3 style="margin:0 0 6px">DeepSeek (reads unclear replies)</h3>
        <div class="alert" style="margin:0 0 8px"><strong>Available funds:</strong> ${balText(ds.balance, 'DeepSeek', 'platform.deepseek.com')}</div>
        ${ds.used ? `<div class="table-wrap"><table><thead><tr><th></th><th>Replies read</th><th>Tokens</th><th>Cost</th><th>Average per reply</th></tr></thead><tbody>${dsRows}</tbody></table></div>`
          : `<p class="muted" style="margin:0">${ds.configured ? 'Not used yet. It only costs money when it reads an unclear reply.' : 'Not set up (optional). Without it, unclear replies simply wait for you.'}</p>`}
        <p class="muted small" style="margin:6px 0 0">DeepSeek cost is an estimate from the tokens it reported.</p></div>
    </div>`;
}

const TICK = { done: '&#10003;', waiting: '&hellip;', problem: '!', todo: '' };
function regCard(r) {
  if (!r) return '<h2>Texting approval</h2><p class="muted">Checking with SignalWire&hellip;</p>';
  const steps = (r.steps || []).map((x) => `<li><span class="tick ${x.state === 'done' ? 'ok' : ''}" style="${x.state === 'waiting' ? 'background:var(--warn);border-color:var(--warn)' : x.state === 'problem' ? 'background:var(--bad);border-color:var(--bad)' : ''}">${TICK[x.state]}</span>
    <div><strong>${esc(x.label)}</strong><div class="muted small">${{ done: 'Done', waiting: 'In review', problem: 'Needs attention', todo: 'Not done yet' }[x.state]}</div></div></li>`).join('');
  return `<div class="row" style="justify-content:space-between"><h2 style="margin:0">Texting approval</h2>
      <span class="row"><button class="btn sm" data-act="reg-refresh">Check again</button></span></div>
    <div class="alert ${r.ready ? 'good' : r.overall === 'unknown' || r.overall.endsWith('inactive') || r.overall.endsWith('unverified') || r.overall === 'number_failed' ? 'bad' : ''}" style="margin:12px 0">${esc(r.message || 'Could not check.')}</div>
    ${steps ? `<ul class="steps">${steps}</ul>` : ''}
    <p class="muted small" style="margin:10px 0 0">Checked each time you open this app. <a href="${esc(r.dashboard_url)}" target="_blank" rel="noopener">Open the SignalWire registry</a>.
      ${r.number_sms === false ? ' Your number does not report SMS capability yet.' : ''}</p>`;
}

export default {
  async mount(root, ctx) {
    const [st, calls, recs, contacts] = await Promise.all([
      get('/stats'), get('/calls?limit=8'), get('/recordings'), get('/contacts?limit=1'),
    ]);
    const s = ctx.status;
    const steps = [
      [s.configured, 'SignalWire credentials added to your Worker', 'Add <code>SIGNALWIRE_SPACE</code>, <code>SIGNALWIRE_PROJECT_ID</code> and <code>SIGNALWIRE_API_TOKEN</code> as Worker secrets.'],
      [s.voice_ready && s.sms_ready, 'Number and your phone connected', '<a href="#/settings">Pick your number and add your cell phone in Settings.</a>'],
      [contacts.total > 0, 'Contacts imported', '<a href="#/contacts">Import a CSV of your subscribers.</a>'],
      [recs.length > 0, 'Voicemail recorded', '<a href="#/voicemails">Record or upload your voicemail drop.</a>'],
    ];
    const done = steps.filter((x) => x[0]).length;
    const tile = (n, l, href) => `<a class="card stat" ${href ? `href="${href}" style="text-decoration:none;color:inherit"` : ''}><div class="num">${n ?? 0}</div><div class="lbl">${l}</div></a>`;
    root.innerHTML = `
      <div class="page-head"><div><h1>Dashboard</h1><div class="sub">Last 24 hours</div></div></div>
      ${s.configured ? `<div class="card" id="reg-card" style="margin-bottom:14px">${regCard(ctx.registration)}</div>` : ''}
      <div class="card" id="cost-card" style="margin-bottom:14px">${costCard(null)}</div>
      <div class="card" id="usage-card" style="margin-bottom:14px">${usageCard(null)}</div>
      <div class="card" id="score-card" style="margin-bottom:14px">${scoreCard(null)}</div>
      <div class="card" id="failed-card" style="margin-bottom:14px">${failedCard(null)}</div>
      <div class="grid cols-4" style="margin-bottom:14px">
        ${tile(st.sms_sent, 'Texts sent')}
        ${tile(st.replies, 'Replies received', '#/inbox')}
        ${tile(st.calls, 'Calls placed', '#/dialer')}
        ${tile(st.voicemails, 'Voicemails dropped')}
        ${tile(st.answered, 'Live answers')}
        ${tile(st.unread, 'Unread conversations', '#/inbox')}
        ${tile(st.queued, 'Texts waiting to send', '#/campaigns')}
        ${tile(st.contacts, 'Total contacts', '#/contacts')}
      </div>
      <div class="grid cols-2">
        ${done < steps.length ? `<div class="card"><h2>Get started (${done}/${steps.length})</h2><ul class="steps">
          ${steps.map(([ok, t, hint]) => `<li><span class="tick ${ok ? 'ok' : ''}">${ok ? '&#10003;' : ''}</span><div><strong>${t}</strong>${ok ? '' : `<div class="muted small">${hint}</div>`}</div></li>`).join('')}
        </ul></div>` : ''}
        <div class="card flush" style="${done < steps.length ? '' : 'grid-column:1/-1'}">
          <div style="padding:16px 16px 0"><h2>Recent calls</h2></div>
          ${calls.length ? `<div class="table-wrap"><table><thead><tr><th>Contact</th><th>Result</th><th>Length</th><th>When</th></tr></thead><tbody>
            ${calls.map((c) => `<tr><td>${esc(c.first_name || c.last_name ? fullName(c) : c.to_number || 'Unknown')}</td><td>${CALL_LABEL(c)}</td><td>${c.duration ? fmtDuration(c.duration) : ''}</td><td class="muted">${fmtDateTime(c.started_at)}</td></tr>`).join('')}
          </tbody></table></div>` : '<div class="empty">No calls yet. Open the Dialer to start.</div>'}
        </div>
      </div>
      <div class="card" style="margin-top:14px">
        <h2>Stay compliant</h2>
        <p class="muted" style="margin:0">Only text people who agreed to hear from you, honour STOP replies (this app does it automatically), and keep calls inside the hours set in Settings.
        Prerecorded voicemail drops count as calls under US rules (TCPA): only use them on numbers you have the right to contact, and scrub against the Do Not Call registry yourself.</p>
      </div>`;
    const uc = root.querySelector('#usage-card'), cost = root.querySelector('#cost-card');
    const sc = root.querySelector('#score-card');
    const fc = root.querySelector('#failed-card');
    let fui = { open: true, camp: '', page: 0 };
    try { fui.open = localStorage.getItem('failedOpen') !== '0'; } catch { /* private mode: stays open */ }
    const showFailed = (r) => {
      fc.innerHTML = failedCard(r, fui);
      const on = (id, fn) => { const el = fc.querySelector(id); if (el) el.onclick = fn; };
      const go = (patch) => { fui = { ...fui, ...patch }; showFailed(r); };
      on('#failed-toggle', () => { try { localStorage.setItem('failedOpen', fui.open ? '0' : '1'); } catch { /* ignore */ } go({ open: !fui.open }); });
      on('#failed-prev', () => go({ page: fui.page - 1 }));
      on('#failed-next', () => go({ page: fui.page + 1 }));
      const sel = fc.querySelector('#failed-camp');
      if (sel) sel.onchange = () => go({ camp: sel.value, page: 0 });
      const csv = fc.querySelector('#failed-csv');
      if (csv) csv.onclick = () => {
        const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`, head = ['When', 'Name', 'Number', 'Activity score', 'Kind', 'Error code', 'Why', 'Campaign', 'Sent from', 'Failed texts', 'Replied', 'Opted out', 'Status'];
        download('failed-texts.csv', [head.map(q).join(','), ...r.failed.people.map((x) => [new Date(x.at).toISOString(), x.name, x.phone, x.score, x.kind, x.code, x.why, x.campaign, x.from_number, x.texts, x.replied ? 'yes' : 'no', x.stopped ? 'yes' : 'no', x.status].map(q).join(','))].join('\n'));
      };
    };
    if (sc || fc) get('/score-report').then((r) => { if (sc) sc.innerHTML = scoreCard(r); if (fc) showFailed(r); }).catch((e) => { if (sc) sc.innerHTML = scoreCard({ error: e.message }); if (fc) fc.innerHTML = failedCard({ error: e.message }); });
    if (uc || cost) get('/usage').then((u) => { if (uc) uc.innerHTML = usageCard(u); if (cost) cost.innerHTML = costCard(u); }).catch((e) => { if (uc) uc.innerHTML = usageCard({ error: e.message }); if (cost) cost.innerHTML = costCard({ error: e.message }); });
    const card = root.querySelector('#reg-card');
    if (card) {
      const refresh = async () => { card.innerHTML = regCard(null); card.innerHTML = regCard(await ctx.refreshRegistration()); };
      card.onclick = (e) => { if (e.target.closest('[data-act=reg-refresh]')) refresh().catch((x) => toast(x.message, 'error')); };
      if (!ctx.registration) refresh(); else ctx.refreshRegistration().then((r) => { card.innerHTML = regCard(r); });
    }
  },
};
