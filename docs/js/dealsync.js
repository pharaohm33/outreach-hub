// Asks the browser agent on this Mac to bring the deals in step with sendmybuyer.com.
// The agent's small helper listens on this computer only; on a phone (or when the Mac is off) it simply is not there.
import { get, post } from './api.js';
import { toast } from './util.js';

const HELPER = 'http://127.0.0.1:8799';

/** One sync. Returns {ok, result, throttled} or {ok:false, error}. Never throws. */
export async function syncNow() {
  try {   // the server reads sendmybuyer.com itself when its login is set (works with the Mac off and on a phone)
    const w = await post('/deals/site-sync', {});
    if (w && w.configured) return w.ok ? { ok: true, result: w.result } : { ok: false, error: w.error };
  } catch { /* an older Worker or no connection: fall back to the helper on this Mac */ }
  try {
    const r = await fetch(`${HELPER}/sync`, { signal: AbortSignal.timeout(90000) });
    return await r.json();
  } catch (e) {
    return { ok: false, error: e.name === 'TimeoutError' ? 'The sync took too long.' : 'The deal helper is not running on this device. On your Mac run: cd ~/browser-agent && ./run.sh hub helper-install' };
  }
}

/** "2 new, 1 closed" or '' when nothing changed. */
export function summary(res) {
  const r = res?.result || {};
  return [r.created && `${r.created} new`, r.closed && `${r.closed} closed`, r.reopened && `${r.reopened} reopened`, r.renamed && `${r.renamed} renamed`].filter(Boolean).join(', ');
}

let done = false;
/** When you open the hub, if you turned this on: sync once per page load, quietly (only says something if deals changed). */
export async function autoSync() {
  if (done) return;
  done = true;
  const s = await get('/settings').catch(() => null);
  if (!s || !s.smb_sync_on_open) return;
  const res = await syncNow();
  const sum = res.ok ? summary(res) : '';
  if (sum) toast('SendMyBuyer deals: ' + sum);
  if (res.ok && sum && location.hash.startsWith('#/deals')) window.dispatchEvent(new HashChangeEvent('hashchange'));
}
