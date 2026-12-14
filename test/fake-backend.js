// Dev harness: runs the real Worker code in the browser against an in-memory SQLite (sql.js)
// with a fake SignalWire, so the whole app can be exercised without any account.
// Not part of the deployed site.
import worker from '../worker/src/index.js';

export const WORKER_ORIGIN = 'https://worker.test';
export const PASSWORD = 'hunter2';

export async function createBackend() {
  const SQL = await initSqlJs({ locateFile: (f) => `https://cdn.jsdelivr.net/npm/sql.js@1.10.3/dist/${f}` });
  const sdb = new SQL.Database();

  class Stmt {
    constructor(sql) { this.sql = sql; this.vals = []; }
    bind(...v) { this.vals = v.map((x) => (x === undefined ? null : x)); return this; }
    _rows() {
      const st = sdb.prepare(this.sql);
      st.bind(this.vals);
      const rows = [];
      while (st.step()) rows.push(st.getAsObject());
      st.free();
      return rows;
    }
    async all() { return { results: this._rows(), meta: {} }; }
    async first() { return this._rows()[0] ?? null; }
    async run() {
      const rows = /\bRETURNING\b/i.test(this.sql) ? this._rows() : (sdb.run(this.sql, this.vals), []);
      const id = sdb.exec('SELECT last_insert_rowid()')[0].values[0][0];
      return { results: rows, meta: { changes: sdb.getRowsModified(), last_row_id: id } };
    }
  }
  const DB = {
    prepare: (sql) => new Stmt(sql),
    batch: async (stmts) => { const out = []; for (const s of stmts) out.push(await s.run()); return out; },
  };

  const env = { DB, APP_PASSWORD: PASSWORD, SIGNALWIRE_SPACE: 'test', SIGNALWIRE_PROJECT_ID: 'PJtest', SIGNALWIRE_API_TOKEN: 'tok', ALLOWED_ORIGIN: '*' };
  const swLog = [];
  const tgLog = [];
  const tgFail = { on: false };
  const dsLog = [], dsAnswer = { text: 'UNSURE' };
  // Mutable fake of SignalWire's 10DLC registry so tests can move through the approval stages.
  const registry = { brands: [], campaigns: [], assignments: [], numberSms: true, fail: 0 };
  // The SignalWire numbers on the fake account; sms_url fills in once a number is hooked up to the Worker.
  const numbers = [
    { sid: 'PN1', phone_number: '+14155550100', friendly_name: 'Main line', sms_url: '' },
    { sid: 'PN2', phone_number: '+14155550200', friendly_name: 'Second line', sms_url: '' },
    { sid: 'PN3', phone_number: '+14155550300', friendly_name: 'Third line', sms_url: '' },
    { sid: 'PN4', phone_number: '+14155550400', friendly_name: 'Fourth line', sms_url: '' },
  ];
  const realFetch = window.fetch.bind(window);
  let n = 1000;
  const fakeSignalWire = async (url, init) => {
    const u = new URL(url);
    if (u.pathname.startsWith('/api/relay/rest/registry/beta')) {
      const rp = u.pathname.replace('/api/relay/rest/registry/beta', '');
      swLog.push({ method: init?.method, path: 'REGISTRY' + rp, params: {}, sid: null });
      if (registry.fail) return new Response('{}', { status: registry.fail });
      const data = (d) => new Response(JSON.stringify({ links: {}, data: d }), { status: 200 });
      let m;
      if (rp === '/brands') return data(registry.brands);
      if ((m = /^\/brands\/([^/]+)\/campaigns$/.exec(rp))) return data(registry.campaigns.filter((c) => c.brand_id === m[1]));
      if ((m = /^\/campaigns\/([^/]+)\/numbers$/.exec(rp))) return data(registry.assignments.filter((a) => a.campaign_id === m[1]).map((a) => ({ id: 'A1', state: a.state, campaign_id: a.campaign_id, phone_number: { id: 'P1', number: a.number } })));
      return new Response('{}', { status: 404 });
    }
    if (u.pathname === '/api/space/balance') return new Response(JSON.stringify({ type: 'balance', balance_in_microdollars: 41270000, current_balance: 41.27, low_balance_threshold_in_microdollars: 5000000, low_balance_threshold: 5, auto_topup_enabled: false }), { status: 200 });
    const params = Object.fromEntries(new URLSearchParams(init?.body || ''));
    const path = u.pathname.replace(/^\/api\/laml\/2010-04-01\/Accounts\/PJtest/, '');
    const entry = { method: init?.method, path, params, sid: null };
    swLog.push(entry);
    const ok = (o, status = 200) => new Response(JSON.stringify(o), { status });
    if (path === '/Messages') {
      if (params.To === '+15550000000') return ok({ code: 21610, message: 'Unsubscribed recipient' }, 400);
      return ok({ sid: (entry.sid = 'SM' + n++) }, 201);
    }
    if (path === '/Messages.json') { // the priced list of texts (what the Usage page reads)
      const at = (h) => new Date(Date.now() - h * 3600000).toUTCString();
      return ok({ messages: [
        { direction: 'outbound-api', from: '+14155550001', num_segments: '1', price: '-0.00800', date_sent: at(2), status: 'delivered' },
        { direction: 'outbound-api', from: '+14155550001', num_segments: '2', price: '-0.01600', date_sent: at(30), status: 'delivered' },
        { direction: 'outbound-api', from: '+14155550002', num_segments: '1', price: null, date_sent: at(1), status: 'sent' },
        { direction: 'outbound-api', from: '+14155550002', num_segments: '1', price: '-0.01000', date_sent: at(24 * 20), status: 'delivered' },
        { direction: 'outbound-api', from: '+14155550002', num_segments: '1', price: '-0.50000', date_sent: at(3), status: 'failed' },
        { direction: 'inbound', from: '+14155559999', num_segments: '1', price: '-0.00400', date_sent: at(3), status: 'received' },
      ], next_page_uri: null });
    }
    if (path === '/Calls') return ok({ sid: (entry.sid = 'CA' + n++), status: 'queued' }, 201);
    if (path.startsWith('/Calls/')) return ok({ sid: path.split('/')[2] });
    if (path.startsWith('/Recordings/')) {
      if (init?.method === 'DELETE') return new Response(null, { status: 204 });
      return new Response(new Uint8Array(Array.from({ length: 100 }, (_, i) => i)), { status: 200, headers: { 'content-type': 'audio/mpeg' } });
    }
    if (path === '/IncomingPhoneNumbers') return ok({ incoming_phone_numbers: numbers.map((x) => ({ ...x, capabilities: { sms: registry.numberSms, voice: true } })) });
    if (path.startsWith('/IncomingPhoneNumbers/')) {
      const num = numbers.find((x) => x.sid === path.split('/')[2]);
      if (num && params.SmsUrl) num.sms_url = params.SmsUrl;
      return ok({ sid: num?.sid || 'PN1' });
    }
    return ok({ message: 'not faked: ' + path }, 404);
  };

  window.fetch = async (input, init) => {
    const req = input instanceof Request ? input : new Request(input, init);
    const url = new URL(req.url);
    if (url.origin === WORKER_ORIGIN) return worker.fetch(req, env);
    if (url.hostname === 'api.telegram.org') {
      const b = JSON.parse(await req.text());
      tgLog.push({ path: url.pathname, ...b });
      if (tgFail.on) return new Response(JSON.stringify({ ok: false, description: 'Bad Request: chat not found' }), { status: 400 });
      return new Response(JSON.stringify({ ok: true, result: { message_id: url.pathname.endsWith('/sendMessage') ? 9000 + tgLog.length : b.message_id } }), { status: 200 });
    }
    if (url.hostname === 'api.deepseek.com' && url.pathname === '/user/balance') return new Response(JSON.stringify({ is_available: true, balance_infos: [{ currency: 'USD', total_balance: '7.50', granted_balance: '0.00', topped_up_balance: '7.50' }] }), { status: 200 });
    if (url.hostname === 'api.deepseek.com') { // the cheap yes/no reader for unclear replies
      const b = JSON.parse(await req.text());
      dsLog.push({ auth: req.headers.get('authorization'), ...b });
      return new Response(JSON.stringify({ choices: [{ message: { content: dsAnswer.text } }], usage: { prompt_tokens: 120, completion_tokens: 1 } }), { status: 200 });
    }
    if (url.hostname === 'test.signalwire.com') return fakeSignalWire(req.url, { method: req.method, body: await req.text() });
    return realFetch(input, init);
  };

  const webhookKey = () => JSON.parse(sdb.exec("SELECT value FROM settings WHERE key = 'webhook_key'")[0].values[0][0]);

  // Simulate SignalWire calling a webhook on the Worker. `path` is like '/hook/lead-answer?call=1'.
  async function webhook(path, params, { key = true } = {}) {
    const sep = path.includes('?') ? '&' : '?';
    const full = WORKER_ORIGIN + path + (key ? `${sep}k=${key === true ? webhookKey() : key}` : '');
    const res = await fetch(full, { method: 'POST', body: new URLSearchParams(params) });
    return { status: res.status, text: await res.text() };
  }
  // Simulate Telegram calling the Worker (JSON, like the real Bot API).
  async function webhookJson(path, obj) {
    const res = await fetch(WORKER_ORIGIN + path + `${path.includes('?') ? '&' : '?'}k=${webhookKey()}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj) });
    return { status: res.status, text: await res.text() };
  }
  const lastSid = (path) => swLog.filter((l) => l.path === path && l.sid).pop()?.sid;

  return { env, worker, webhook, webhookJson, numbers, swLog, tgLog, tgFail, dsLog, dsAnswer, sdb, lastSid, registry };
}
