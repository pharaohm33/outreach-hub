import { get } from '../api.js';
import { esc, fmtDateTime, toast } from '../util.js';

// The Email page only SHOWS drafts the hub has saved in your mailbox and opens the mailbox for you.
// There is no send button on purpose: you read the draft in the mailbox and press Send there (rulebook H35).
const WEBMAIL = 'https://privateemail.com/';

function statusCard(s) {
  if (!s.ready) {
    return `<div class="card"><h2 style="margin:0 0 6px">Mailbox not connected</h2>
      <p class="muted">Add <code>EMAIL_USER</code> and <code>EMAIL_PASSWORD</code> as secrets on your Worker (Cloudflare, your Worker, Settings, Variables and Secrets), then reopen this page. They are never typed here.</p></div>`;
  }
  return `<div class="card">
    <div class="row"><h2 style="margin:0">Mailbox</h2><span class="badge green">Connected</span><span class="spacer"></span>
      <a class="btn primary" href="${WEBMAIL}" target="_blank" rel="noopener">Open mailbox to read and send</a></div>
    <p style="margin:10px 0 0"><strong>${esc(s.mailbox)}</strong> <span class="muted small">on ${esc(s.host)}, folder ${esc(s.folder)}</span></p>
    <p class="muted small" style="margin:6px 0 0">The hub only <strong>drafts</strong> emails here, for a buyer who asked us to email deal info. It never sends one and is never used for blasts: open the draft in your mailbox, read it and press Send yourself.
      ${s.recent ? `${s.recent} draft${s.recent === 1 ? '' : 's'} saved in the last 7 days.` : 'No drafts in the last 7 days.'}</p></div>`;
}

function draftsCard(rows) {
  if (!rows.length) return '<div class="card empty">No email drafts yet. When a buyer texts an email address, Telegram tells you and a draft can be made from the conversation.</div>';
  return `<div class="card"><h2 style="margin:0 0 8px">Drafts the hub saved</h2>
    <div class="table-wrap"><table><thead><tr><th>When</th><th>To</th><th>Buyer</th><th>Subject</th><th></th></tr></thead><tbody>${rows.map((d) => `<tr>
      <td>${esc(fmtDateTime(d.created_at))}</td><td>${esc(d.to_addr)}</td>
      <td>${esc([d.first_name, d.last_name].filter(Boolean).join(' ') || '')}</td><td>${esc(d.subject)}</td>
      <td>${d.contact_id ? `<a href="#/inbox?c=${d.contact_id}">Conversation</a>` : ''}</td></tr>`).join('')}</tbody></table></div>
    <p class="muted small" style="margin:8px 0 0">Saved is not sent. If a draft is not in your mailbox's Drafts folder, someone deleted it there.</p></div>`;
}

export default {
  async mount(root) {
    root.innerHTML = '<h1>Email</h1><div id="mail-body"><p class="muted">Loading&hellip;</p></div>';
    const body = root.querySelector('#mail-body');
    try {
      const status = await get('/email/status');
      const rows = status.ready ? await get('/email/drafts') : [];
      body.innerHTML = statusCard(status) + '<div style="height:12px"></div>' + (status.ready ? draftsCard(rows) : '');
    } catch (e) {
      body.innerHTML = `<div class="alert bad">${esc(e.message)}</div>`;
      toast(e.message, 'error');
    }
  },
};
