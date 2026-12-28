import { get, config, workerUrl, lastUrl } from './api.js';
import { $, esc, toast } from './util.js';

const VIEWS = {
  dashboard: { label: 'Dashboard', load: () => import('./views/dashboard.js') },
  contacts: { label: 'Contacts', load: () => import('./views/contacts.js') },
  inbox: { label: 'Inbox', load: () => import('./views/inbox.js') },
  voicemail: { label: 'Voicemail', load: () => import('./views/voicemail.js') },
  deals: { label: 'Deals', load: () => import('./views/deals.js') },
  analysis: { label: 'Deal Analysis', load: () => import('./views/analysis.js') },
  land: { label: 'Land Offers', load: () => import('./views/land.js') },
  campaigns: { label: 'SMS Campaigns', load: () => import('./views/campaigns.js') },
  dialer: { label: 'Dialer', load: () => import('./views/dialer.js') },
  voicemails: { label: 'Recordings', load: () => import('./views/voicemails.js') },
  email: { label: 'Email', load: () => import('./views/email.js') },
  settings: { label: 'Settings', load: () => import('./views/settings.js') },
};

const REG_KEY = 'outreach-hub.registration';
const ctx = {
  status: null,
  registration: null,
  unread: 0,
  newVoicemails: 0,
  go(hash) { location.hash = hash; },
  async refreshStatus() { ctx.status = await get('/status'); renderBanner(); return ctx.status; },
  /** Asks SignalWire whether your Brand, Campaign and number are approved for texting. */
  async refreshRegistration() {
    try { ctx.registration = await get('/registration'); } catch (e) { ctx.registration = { overall: 'unknown', message: e.message, steps: [], ready: false }; }
    const r = ctx.registration;
    try {
      const prev = localStorage.getItem(REG_KEY);
      if (r.overall !== 'unknown') localStorage.setItem(REG_KEY, r.overall);
      if (r.ready && prev && prev !== 'ready') toast('Texting is now approved for your number. You can send campaigns.', 'success');
    } catch { /* storage unavailable */ }
    renderBanner();
    return r;
  },
  refreshNav() { renderNav(current?.name); },
  signOut() { config.clear(); showLogin(); },
};
let current = null; // { name, mod }
let lastHash = '#/dashboard';
let navToken = 0;

function showLogin(message = '') {
  $('#app').hidden = true;
  $('#login').hidden = false;
  $('#login-error').textContent = message;
  const c = config.get();
  const f = $('#login-form');
  const known = c.url || lastUrl();
  if (known) { f.url.value = c.url || ''; f.url.placeholder = known; f.url.dataset.suggest = known; }   // shown greyed (or already filled); Tab fills it in
  setTimeout(() => f.url.focus(), 0);                                                                     // so the first key you press can be Tab, then your password
}
document.addEventListener('keydown', (e) => {
  const u = e.target;
  if (e.key === 'Tab' && !e.shiftKey && u && u.name === 'url' && u.closest('#login-form') && !u.value && u.dataset.suggest) u.value = u.dataset.suggest;
});

const badge = (k, tag = 'span') => {
  const n = k === 'inbox' ? ctx.unread : k === 'voicemail' ? ctx.newVoicemails : 0;
  return n ? `<${tag} class="pill">${n}</${tag}>` : '';
};

function renderNav(active) {
  $('#nav').innerHTML = Object.entries(VIEWS).map(([k, v]) =>
    `<a href="#/${k}" class="${k === active ? 'active' : ''}">${esc(v.label)}${badge(k)}</a>`).join('');
  $('#conn').textContent = workerUrl().replace(/^https?:\/\//, '');
  renderTabbar(active);
}

// Phone layout: five buttons along the bottom, the rest under "More".
const ICONS = {
  inbox: '<path d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-8l-4 3.5V17H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/>',
  contacts: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c0-3.6 3-6 7-6s7 2.4 7 6"/>',
  campaigns: '<path d="M4 12l16-7-6 15-3-6-7-2z"/>',
  voicemail: '<circle cx="7" cy="12" r="3.5"/><circle cx="17" cy="12" r="3.5"/><path d="M7 15.5h10"/>',
  dialer: '<path d="M6 3h3l2 5-2.2 1.4a11 11 0 0 0 5.8 5.8L16 13l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 4 5a2 2 0 0 1 2-2z"/>',
  land: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14"/>',
  more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
};
const TABS = ['inbox', 'voicemail', 'contacts', 'dialer'];
const MORE = ['dashboard', 'deals', 'analysis', 'land', 'campaigns', 'email', 'voicemails', 'settings'];

function renderTabbar(active) {
  const tab = (k) => `<a href="#/${k}" class="${k === active ? 'active' : ''}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[k]}</svg><span>${esc(VIEWS[k].label)}</span>${badge(k, 'b')}</a>`;
  const moreActive = MORE.includes(active);
  $('#tabbar').innerHTML = TABS.map(tab).join('') +
    `<button type="button" id="more-btn" class="${moreActive ? 'active' : ''}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS.more}</svg><span>More</span></button>`;
  $('#more-sheet .sheet').innerHTML = MORE.map((k) => `<a href="#/${k}" class="${k === active ? 'active' : ''}">${esc(VIEWS[k].label)}</a>`).join('') +
    '<button type="button" data-close class="muted">Close</button>';
}

$('#tabbar').addEventListener('click', (e) => { if (e.target.closest('#more-btn')) $('#more-sheet').hidden = false; });
$('#more-sheet').addEventListener('click', (e) => { if (e.target.id === 'more-sheet' || e.target.closest('a,[data-close]')) $('#more-sheet').hidden = true; });

function renderBanner() {
  const s = ctx.status;
  const el = $('#banner');
  if (!s) { el.innerHTML = ''; return; }
  let msg = '';
  if (!s.configured) msg = 'Your Worker has no SignalWire credentials yet. Add <code>SIGNALWIRE_SPACE</code>, <code>SIGNALWIRE_PROJECT_ID</code> and <code>SIGNALWIRE_API_TOKEN</code> as secrets, then <a href="#/settings">finish setup in Settings</a>.';
  else if (!s.voice_ready || !s.sms_ready) msg = 'Almost there: <a href="#/settings">pick your SignalWire number and add your cell phone in Settings</a> to enable texting and calling.';
  const r = ctx.registration;
  const reg = s.configured && r && !r.ready && r.overall !== 'unknown'
    ? `<div class="alert" style="margin-top:${msg ? '8px' : '0'}">Texting approval: ${esc(r.message)} <a href="#/dashboard">See status</a></div>` : '';
  el.innerHTML = (msg ? `<div class="alert">${msg}</div>` : '') + reg;
}

async function route() {
  const token = ++navToken;
  const raw = location.hash.replace(/^#\/?/, '') || 'dashboard';
  const [name, query = ''] = raw.split('?');
  const def = VIEWS[name] || VIEWS.dashboard;
  const key = VIEWS[name] ? name : 'dashboard';

  if (current?.mod.canLeave && !current.mod.canLeave()) {
    history.replaceState(null, '', lastHash); // stay put, e.g. during a live call
    return;
  }
  if (current?.mod.unmount) { try { current.mod.unmount(); } catch (e) { console.error(e); } }
  current = null;
  lastHash = location.hash || '#/dashboard';
  renderNav(key);
  const root = $('#view');
  root.innerHTML = '<p class="muted">Loading&hellip;</p>';
  try {
    const mod = (await def.load()).default;
    if (token !== navToken) return;
    root.innerHTML = '';
    current = { name: key, mod };
    await mod.mount(root, ctx, new URLSearchParams(query));
  } catch (e) {
    console.error(e);
    if (token === navToken) root.innerHTML = `<div class="alert bad">Could not load this page: ${esc(e.message)}</div>`;
  }
}

async function pollUnread() {
  if (document.hidden || $('#app').hidden) return;
  try {
    const st = await get('/pulse');
    if (st.unread !== ctx.unread || st.new_voicemails !== ctx.newVoicemails) { ctx.unread = st.unread; ctx.newVoicemails = st.new_voicemails || 0; renderNav(current?.name); }
  } catch { /* ignore transient errors */ }
}

async function enter() {
  try {
    await ctx.refreshStatus();
  } catch (e) {
    showLogin(e.status === 401 ? 'Wrong password.' : e.message);
    return false;
  }
  $('#login').hidden = true;
  $('#app').hidden = false;
  ctx.refreshRegistration().catch(() => {}); // does not hold up the page
  await route();
  pollUnread();
  import('./dealsync.js').then((m) => m.autoSync()).catch(() => {}); // only does anything if you turned on "sync deals when I open the hub"
  return true;
}

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  config.set({ url: f.url.value.trim().replace(/\/+$/, ''), password: f.password.value });
  const btn = f.querySelector('button');
  btn.disabled = true;
  btn.textContent = 'Connecting…';
  const ok = await enter();
  btn.disabled = false;
  btn.textContent = 'Connect';
  if (ok) f.password.value = '';
});
window.addEventListener('auth-failed', () => showLogin('Your password was rejected. Sign in again.'));
window.addEventListener('hashchange', route);
setInterval(pollUnread, 60000);   // a cheap check once a minute (the Inbox checks more often while it is open)

if (config.get().url) enter(); else showLogin();

// Keeps the full-screen conversation above the iPhone keyboard.
if (window.visualViewport) {
  const sync = () => {
    const r = document.documentElement.style;
    r.setProperty('--vvh', window.visualViewport.height + 'px');
    r.setProperty('--vvt', window.visualViewport.offsetTop + 'px');
  };
  window.visualViewport.addEventListener('resize', sync);
  window.visualViewport.addEventListener('scroll', sync);
  sync();
}

// Makes the app installable and lets it open with no signal. Skipped when opened as a plain file.
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
