import { get, post, put, del, qs } from '../api.js';
import { detectPhoneColumns, buildPeople } from '../phones.js';
import { $, $$, esc, fmtPhone, fullName, initials, modal, confirmDialog, toast, parseCSV, toCSV, download, statusBadge, STATUS_LABELS, listOptions } from '../util.js';

const PAGE = 50;
const FIELD_HINTS = {
  first_name: ['first name', 'first_name', 'firstname', 'first', 'fname', 'given name'],
  last_name: ['last name', 'last_name', 'lastname', 'last', 'lname', 'surname', 'family name'],
  name: ['name', 'full name', 'fullname', 'contact', 'contact name'],
  phone: ['phone', 'phone number', 'mobile', 'cell', 'cell phone', 'mobile phone', 'number', 'tel', 'telephone'],
  email: ['email', 'e-mail', 'email address'],
  company: ['company', 'organization', 'organisation', 'business', 'company name'],
  tags: ['tags', 'tag', 'labels', 'list'],
  // what the buyer last bought: lets the hub match them to deals in the same area
  buy_address: ['property address', 'propertyaddress', 'site address', 'purchase address'],
  buy_city: ['property city', 'propertycity', 'site city'],
  buy_state: ['property state', 'propertystate', 'site state'],
  buy_county: ['county', 'property county'],
  buy_price: ['last sales price', 'lastsalesprice', 'sale price', 'sales price', 'purchase price'],
  buy_type: ['property type', 'propertytype', 'asset type'],
  buy_date: ['last sales date', 'lastsalesdate', 'sale date', 'sales date', 'purchase date'],
};
const FIELD_LABELS = { first_name: 'First name', last_name: 'Last name', name: 'Full name (split in two)', email: 'Email', company: 'Company or LLC', tags: 'Tags' };
const BUY_LABELS = { buy_address: 'Property bought: address', buy_city: 'Property bought: city', buy_state: 'Property bought: state', buy_county: 'Property bought: county',
  buy_price: 'Price paid', buy_type: 'Property type', buy_date: 'Date bought' };

let st, root, ctx, searchTimer;

// Looser matching for headers like "Owner First Name", "Email 1", "Company Name".
const FUZZY = {
  first_name: /(first.?name|fname|given.?name)/,
  last_name: /(last.?name|lname|surname|family.?name)/,
  name: /^(owner|contact|full)?[ _-]*(full)?[ _-]*name$/,
  email: /e-?mail/,
  company: /(company|organization|organisation|business|entity|\bllc\b|grantee|buyer.?name|owner.?name)/,
  buy_address: /(property|site|situs|purchase).?address/,
  buy_city: /(property|site|situs|purchase).?city/,
  buy_state: /(property|site|situs|purchase).?state/,
  buy_county: /county/,
  buy_price: /(last.?)?(sale|sales|purchase).?price/,
  buy_type: /(property|asset).?type/,
  buy_date: /(last.?)?(sale|sales|purchase).?date/,
};

function guessMapping(headers) {
  const map = {};
  const norm = headers.map((h) => h.trim().toLowerCase());
  map.phones = detectPhoneColumns(headers);
  const used = new Set(map.phones);
  for (const [field, hints] of Object.entries(FIELD_HINTS)) {
    if (field === 'phone') continue;
    let i = norm.findIndex((h, k) => !used.has(k) && hints.includes(h));
    const skip = field === 'buy_type' ? /(dnc|status|verified)/ : /(type|dnc|status|verified)/;
    if (i < 0 && FUZZY[field]) i = norm.findIndex((h, k) => !used.has(k) && FUZZY[field].test(h) && !skip.test(h) && !/contact\d/.test(h.replace(/\s+/g, '')));
    if (i >= 0) { map[field] = i; used.add(i); }
  }
  if (map.first_name != null || map.last_name != null) delete map.name;
  return map;
}

async function load() {
  const r = await get('/contacts' + qs({ q: st.q, tag: st.tag, status: st.status, limit: PAGE, offset: st.page * PAGE }));
  st.contacts = r.contacts;
  st.total = r.total;
  renderTable();
}

function renderShell() {
  root.innerHTML = `
    <div class="page-head">
      <div><h1>Contacts</h1><div class="sub" id="count"></div></div>
      <div class="row">
        <button class="btn" data-act="export">Export CSV</button>
        <button class="btn" data-act="import">Import CSV</button>
        <button class="btn primary" data-act="add">Add contact</button>
      </div>
    </div>
    <div class="toolbar">
      <input type="search" id="q" placeholder="Search name, phone, email, company" value="${esc(st.q)}">
      <select id="tag"><option value="">All tags</option>${st.tags.map((t) => `<option ${t === st.tag ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>
      <select id="status"><option value="">Any status</option>${Object.entries(STATUS_LABELS).map(([k, v]) => `<option value="${k}" ${k === st.status ? 'selected' : ''}>${v}</option>`).join('')}</select>
    </div>
    <div id="bulk" class="toolbar" hidden></div>
    <div class="card flush"><div class="table-wrap" id="table"></div></div>
    <div class="row" style="justify-content:space-between;margin-top:12px" id="pager"></div>`;
}

function renderTable() {
  $('#count', root).textContent = `${st.total.toLocaleString()} contact${st.total === 1 ? '' : 's'}`;
  const t = $('#table', root);
  if (!st.contacts.length) {
    t.innerHTML = `<div class="empty">${st.q || st.tag || st.status ? 'No contacts match these filters.' : 'No contacts yet. Import a CSV or add one.'}</div>`;
  } else {
    t.innerHTML = `<table><thead><tr>
      <th style="width:30px"><input type="checkbox" id="all" aria-label="Select all on this page"></th>
      <th>Name</th><th>Phone</th><th>Company</th><th>Deals</th><th>Tags</th><th>Status</th><th></th></tr></thead><tbody>
      ${st.contacts.map((c) => `<tr class="click" data-id="${c.id}">
        <td><input type="checkbox" class="sel" data-id="${c.id}" ${st.selected.has(c.id) ? 'checked' : ''} aria-label="Select ${esc(fullName(c))}"></td>
        <td><div class="row" style="flex-wrap:nowrap"><span class="avatar">${esc(initials(c))}</span><div><strong>${c.starred ? '<span style="color:#e8a400" title="Starred">\u2605</span> ' : ''}${esc(fullName(c))}</strong><div class="muted small">${esc(c.email)}</div></div></div></td>
        <td style="white-space:nowrap">${esc(fmtPhone(c.phone))}${c.phone_score != null ? ` <span class="chip" title="Activity score from the skip-trace file (0-100)">score ${c.phone_score}</span>` : ''}${c.alt_phones?.length ? ` <span class="chip" title="${esc(c.alt_phones.map(fmtPhone).join(', '))}">+${c.alt_phones.length}</span>` : ''}</td>
        <td>${esc(c.company)}</td>
        <td>${dealChips(c)}</td>
        <td>${c.tags.map((x) => `<span class="chip">${esc(x)}</span>`).join('')}</td>
        <td>${statusBadge(c.status)} ${c.sms_opt_out ? '<span class="badge red" title="Replied STOP">No texts</span>' : ''} ${c.dnc ? '<span class="badge red">DNC</span>' : ''}</td>
        <td><div style="display:flex;flex-wrap:wrap;gap:4px;min-width:150px"><button class="btn sm" data-act="text" data-id="${c.id}" ${c.sms_opt_out ? 'disabled' : ''}>Text</button>
          <button class="btn sm" data-act="acq" data-id="${c.id}" ${c.sms_opt_out ? 'disabled' : ''} title="Acquisitions: your text to a listing agent about a property you found">Acquisitions</button>
          <button class="btn sm" data-act="disp" data-id="${c.id}" ${c.sms_opt_out ? 'disabled' : ''} title="Dispositions: a deal text to a buyer (your saved deal messages)">Dispositions</button>
          <button class="btn sm" data-act="call" data-id="${c.id}" ${c.dnc ? 'disabled' : ''}>Call</button></div></td></tr>`).join('')}
      </tbody></table>`;
    const all = $('#all', t);
    all.checked = st.contacts.every((c) => st.selected.has(c.id));
    all.onchange = () => { st.contacts.forEach((c) => (all.checked ? st.selected.add(c.id) : st.selected.delete(c.id))); renderTable(); };
  }
  const pages = Math.max(1, Math.ceil(st.total / PAGE));
  $('#pager', root).innerHTML = `<span class="muted">Page ${st.page + 1} of ${pages}</span>
    <span class="row"><button class="btn sm" data-act="prev" ${st.page === 0 ? 'disabled' : ''}>Previous</button><button class="btn sm" data-act="next" ${st.page + 1 >= pages ? 'disabled' : ''}>Next</button></span>`;
  renderBulk();
}

function renderBulk() {
  const el = $('#bulk', root);
  const n = st.selected.size;
  el.hidden = !n;
  if (!n) return;
  el.innerHTML = `<strong>${n} selected</strong><button class="btn sm" data-act="bulk-tag">Add tag</button><button class="btn sm" data-act="bulk-untag">Remove tag</button><button class="btn sm" data-act="bulk-list">Move to list</button>
    <button class="btn sm danger" data-act="bulk-delete">Delete</button><button class="btn sm" data-act="bulk-clear">Clear</button>
    ${n >= 90 ? '<span class="muted small">(bulk actions apply to 90 contacts at a time)</span>' : ''}`;
}

async function refreshTags() { st.tags = await get('/tags'); }

/** The deals a contact is a buyer on, as small tags. */
const dealChips = (c) => String(c.deal_names || '').split(' | ').filter(Boolean).map((n) => `<span class="chip" title="${esc(n)}">${esc(n.length > 26 ? n.slice(0, 25) + '…' : n)}</span>`).join('');
const money = (n) => (Number(n) > 0 ? '$' + Math.round(Number(n)).toLocaleString('en-US') : '');
/** At the top of a contact: the deals they are on and the property they last bought (what buyer matching uses). */
function contactSummary(c) {
  if (!c.id) return '';
  const bought = [c.buy_address, [c.buy_city, c.buy_state].filter(Boolean).join(', '), c.buy_county ? c.buy_county + ' County' : '', c.buy_type, money(c.buy_price), c.buy_date ? 'on ' + c.buy_date : '', c.buy_value > 0 ? 'worth about ' + money(c.buy_value) + ' (AVM)' : ''].filter(Boolean).join(' · ');
  return `<div class="card" style="padding:10px 12px;margin-bottom:12px;background:var(--panel-2)">
    <div class="small"><strong>Deals:</strong> ${dealChips(c) || '<span class="muted">not on any deal yet</span>'}</div>
    ${c.buy_box ? `<div class="small" style="margin-top:4px"><strong>Buy box:</strong> ${esc(c.buy_box)}</div>` : ''}
    <div class="small" style="margin-top:4px"><strong>Last bought:</strong> ${bought ? esc(bought) : '<span class="muted">nothing on file</span>'}</div></div>`;
}

function contactForm(c = {}) {
  return `${contactSummary(c)}
    <div class="field-row"><label>First name<input name="first_name" value="${esc(c.first_name)}"></label><label>Last name<input name="last_name" value="${esc(c.last_name)}"></label></div>
    <div class="field-row"><label>Phone<input name="phone" value="${esc(c.phone)}" placeholder="(415) 555-0101" required></label><label>Email<input name="email" type="email" value="${esc(c.email)}"></label></div>
    <div class="field-row"><label>Company<input name="company" value="${esc(c.company)}"></label>
      ${c.id ? `<label>Status<select name="status">${Object.entries(STATUS_LABELS).map(([k, v]) => `<option value="${k}" ${k === c.status ? 'selected' : ''}>${v}</option>`).join('')}</select></label>` : ''}</div>
    <label>Other numbers <small>Optional, comma separated. Only the main number above is texted and called.</small><input name="alt_phones" value="${esc((c.alt_phones || []).join(', '))}"></label>
    <label>Buy box <small>What they told us they want, e.g. multifamily 1-4 units, up to $300,000. Buyers who asked for a kind of property are only matched to that kind.</small><input name="buy_box" value="${esc(c.buy_box)}"></label>
    <label>Tags <small>Comma separated, e.g. subscriber, webinar</small><input name="tags" value="${esc((c.tags || []).join(', '))}"></label>
    <label>Notes<textarea name="notes">${esc(c.notes)}</textarea></label>
    ${c.id ? `<div class="row"><label class="inline"><input type="checkbox" name="sms_opt_out" ${c.sms_opt_out ? 'checked' : ''}> Opted out of texts</label>
      <label class="inline"><input type="checkbox" name="dnc" ${c.dnc ? 'checked' : ''}> Do not call</label></div>` : ''}`;
}
function readForm(m) {
  const g = (n) => m.el.querySelector(`[name=${n}]`);
  const out = { first_name: g('first_name').value.trim(), last_name: g('last_name').value.trim(), phone: g('phone').value.trim(), email: g('email').value.trim(),
    company: g('company').value.trim(), notes: g('notes').value, buy_box: g('buy_box').value.trim(), alt_phones: g('alt_phones').value.split(',').map((x) => x.trim()).filter(Boolean), tags: g('tags').value.split(',').map((x) => x.trim()).filter(Boolean) };
  if (g('status')) out.status = g('status').value;
  if (g('sms_opt_out')) { out.sms_opt_out = g('sms_opt_out').checked; out.dnc = g('dnc').checked; }
  return out;
}

/** H69: the contact card: everything on one person, to read, from wherever you tap their name. Edit opens the usual editor. */
export function showContactCard(c, { deals = [], onSaved } = {}) {
  const names = deals.filter((d) => (c.deal_ids || []).includes(d.id)).map((d) => d.name).join(' | ');
  const line = (label, html) => (html ? `<div style="margin-top:8px"><strong>${label}:</strong> ${html}</div>` : '');
  const tel = (p) => `<a href="tel:${esc(p)}">${esc(fmtPhone(p))}</a>`;
  modal({
    title: fullName(c),
    body: contactSummary({ ...c, deal_names: c.deal_names || names })
      + line('Phone', tel(c.phone)) + line('Other numbers', (c.alt_phones || []).map(tel).join(', '))
      + line('Email', c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : '')
      + line('Company', esc(c.company || '')) + line('List', esc(STATUS_LABELS[c.status] || c.status || ''))
      + line('Tags', esc((c.tags || []).join(', '))) + line('Notes', c.notes ? `<div style="white-space:pre-wrap">${esc(c.notes)}</div>` : '')
      + line('Do not contact', [c.sms_opt_out && 'opted out of texts', c.dnc && 'do not call'].filter(Boolean).join(', ')),
    actions: [{ label: 'Close' }, { label: 'Edit', kind: 'primary', onClick: () => openEditor(c, onSaved) }],
  });
}

/** `onSaved` is given when another screen opens the editor: it reloads that screen, and Delete stays on the Contacts page. */
function openEditor(c, onSaved) {
  const isNew = !c;
  const m = modal({
    title: isNew ? 'Add contact' : fullName(c), body: contactForm(c || {}), wide: true,
    actions: [
      ...(isNew || onSaved ? [] : [{ label: 'Delete', kind: 'danger', keepOpen: true, onClick: async () => {
        if (!(await confirmDialog('Delete contact?', `${fullName(c)} and their text history will be removed.`, 'Delete', true))) return;
        await del(`/contacts/${c.id}`); m.close(); toast('Contact deleted'); await refreshTags(); await load();
      } }]),
      { label: 'Cancel' },
      { label: 'Save', kind: 'primary', onClick: async () => {
        try {
          if (isNew) await post('/contacts', readForm(m)); else await put(`/contacts/${c.id}`, readForm(m));
          toast('Saved', 'success');
          if (onSaved) await onSaved(); else { await refreshTags(); renderShell(); await load(); }
        } catch (e) { toast(e.message, 'error'); return false; }
      } },
    ],
  });
}

function openImport() {
  let parsed = null, mapping = { phones: [] };
  const m = modal({
    title: 'Import contacts', wide: true,
    body: `<p class="muted">Choose a CSV with a header row. Phone numbers can be written any way (US numbers get +1 added). Existing numbers are updated, not duplicated. Company names, LLCs and files with several people per row (Contact 1, Contact 2...) are understood.</p>
      <label>CSV file<input type="file" id="file" accept=".csv,.tsv,.txt,text/csv"></label>
      <div id="map" hidden></div>
      <div class="field-row"><label>Add everyone to a deal <small>Optional: they become that deal's buyers</small><select id="ideal"><option value="">No deal</option></select></label>
        <label>Tags to add to everyone <small>Comma separated, e.g. cash-buyers, dare-county</small><input id="itags" placeholder="cash-buyers"></label></div>
      <label class="inline" style="font-weight:500"><input type="checkbox" id="consent"> I have permission to contact these people</label>
      <div id="prog" class="muted" style="margin-top:10px"></div>`,
    actions: [
      { label: 'Cancel' },
      { label: 'Import', kind: 'primary', keepOpen: true, onClick: async () => {
        if (!parsed) return toast('Choose a file first', 'error');
        if (!mapping.phones?.length) return toast('Tick at least one column that holds phone numbers', 'error');
        if (!$('#consent', m.el).checked) return toast('Please confirm you have permission to contact these people', 'error');
        const tags = $('#itags', m.el).value.split(',').map((x) => x.trim()).filter(Boolean);
        const deal = $('#ideal', m.el).value || undefined;
        const { people, stats } = plan();
        const list = people.map(({ phones, ...rest }) => ({ ...rest, phone: phones[0], alt_phones: phones.slice(1) }));
        const total = { added: 0, updated: 0, invalid: 0, on_deal: 0 };
        const btn = m.el.querySelector('.modal-foot .primary');
        btn.disabled = true;
        try {
          for (let i = 0; i < list.length; i += 200) {
            $('#prog', m.el).textContent = `Importing ${Math.min(i + 200, list.length)} of ${list.length}…`;
            const r = await post('/contacts/import', { contacts: list.slice(i, i + 200), tags, deal });
            total.added += r.added; total.updated += r.updated; total.invalid += r.invalid; total.on_deal += r.on_deal || 0;
          }
        } catch (e) { btn.disabled = false; return toast(e.message, 'error'); }
        m.close();
        const left = stats.skippedDnc + stats.skippedLitigator + stats.skippedNonMobile + stats.skippedLowScore;
        toast(`${total.added} added, ${total.updated} updated${total.on_deal ? `, ${total.on_deal} on the deal` : ''}${total.invalid ? `, ${total.invalid} bad numbers` : ''}${stats.noNumber ? `, ${stats.noNumber} row${stats.noNumber === 1 ? '' : 's'} without a usable number` : ''}${left ? `, ${left} do-not-call, litigator, non-mobile or low-score numbers left out` : ''}`, 'success');
        await refreshTags(); renderShell(); await load();
      } },
    ],
  });
  get('/deals').then((ds) => { $('#ideal', m.el).insertAdjacentHTML('beforeend', ds.filter((d) => d.status === 'active').map((d) => `<option value="${d.id}">${esc(d.name)}</option>`).join('')); }).catch(() => {});
  const plan = () => buildPeople(parsed, mapping, { skipDnc: $('#skip-dnc', m.el)?.checked ?? false, skipLitigator: $('#skip-lit', m.el)?.checked ?? true,
    mobileFirst: $('#mobile-first', m.el)?.checked ?? true, mobileOnly: $('#mobile-only', m.el)?.checked ?? true, minScore: Number($('#min-score', m.el)?.value) || 0, perNumber: $('input[name=multi]:checked', m.el)?.value === 'each' });
  /** The line that says exactly what Import will do with the current choices. */
  const summarize = () => {
    const el = $('#sum', m.el);
    if (!el) return;
    if (!parsed || !mapping.phones?.length) { el.textContent = 'Tick the phone number columns to see what will be imported.'; return; }
    const { stats } = plan();
    el.innerHTML = `<strong>${stats.people} contact${stats.people === 1 ? '' : 's'} will be imported</strong> from ${stats.rows} rows`
      + (stats.companies ? `, ${stats.companies} of them companies` : '')
      + (stats.skippedDnc ? `. ${stats.skippedDnc} number${stats.skippedDnc === 1 ? '' : 's'} left out (do-not-call)` : '')
      + (stats.skippedLitigator ? `. ${stats.skippedLitigator} left out (litigator)` : '')
      + (stats.skippedNonMobile ? `. ${stats.skippedNonMobile} left out (not mobile)` : '')
      + (stats.skippedLowScore ? `. ${stats.skippedLowScore} left out (low activity score)` : '')
      + (stats.noNumber ? `. ${stats.noNumber} row${stats.noNumber === 1 ? ' has' : 's have'} no usable number` : '') + '.';
  };
  $('#file', m.el).onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    parsed = parseCSV(await f.text());
    if (parsed.length < 2) { parsed = null; return toast('That file has no data rows', 'error'); }
    mapping = guessMapping(parsed[0]);
    const box = $('#map', m.el);
    box.hidden = false;
    const sel = (f2, label) => `<label>${label}<select data-f="${f2}"><option value="">(skip)</option>${parsed[0].map((h, i) => `<option value="${i}" ${mapping[f2] === i ? 'selected' : ''}>${esc(h || 'Column ' + (i + 1))}</option>`).join('')}</select></label>`;
    box.innerHTML = `<p><strong>${parsed.length - 1} rows found.</strong> Match your columns:</p><div class="field-row">
      ${Object.entries(FIELD_LABELS).map(([f2, label]) => sel(f2, label)).join('')}</div>
      <details style="margin:0 0 10px" ${Object.keys(BUY_LABELS).some((k) => mapping[k] != null) ? 'open' : ''}><summary class="small">What each buyer last bought <span class="muted">(used to match buyers to deals by area, type and price)</span></summary>
        <div class="field-row" style="margin-top:8px">${Object.entries(BUY_LABELS).map(([f2, label]) => sel(f2, label)).join('')}</div></details>
      <div class="card" style="padding:12px;margin:4px 0 12px;background:var(--panel-2)">
        <strong>Phone number columns *</strong>
        <div class="muted small" style="margin-bottom:6px">Tick every column that holds a number (Phone 1, Phone 2, Mobile...). ${mapping.phones.length ? `Found ${mapping.phones.length}.` : 'None were found automatically.'}</div>
        <div class="row" id="ph-cols">${parsed[0].map((h, i) => `<label class="inline"><input type="checkbox" class="ph-col" value="${i}" ${mapping.phones.includes(i) ? 'checked' : ''}> ${esc(h || 'Column ' + (i + 1))}</label>`).join('')}</div>
        <div style="margin-top:8px"><label class="inline"><input type="checkbox" id="skip-dnc"> Leave out numbers marked do-not-call in the file (off = they stay in; anyone who asks us to stop is put on our own do-not-text list and never texted again)</label></div>
        <div><label class="inline"><input type="checkbox" id="skip-lit" checked> Leave out numbers marked litigator (people known to sue over texts)</label></div>
        <div><label class="inline"><input type="checkbox" id="mobile-first" checked> Put mobile numbers first</label></div>
        <div><label class="inline"><input type="checkbox" id="mobile-only" checked> Only import numbers the file types as mobile / wireless / cell (leaves out landline, VoIP and other types; a number with no type is kept)</label></div>
        <div><label class="inline">Leave out numbers with an activity score below <input type="number" id="min-score" min="0" max="100" value="0" style="width:70px"> <span class="muted small">(0 = keep all; a number with no score is kept. The score is saved on each contact so you can see which scores actually get through.)</span></label></div>
        <div style="margin-top:8px" class="muted small">When a person has several numbers:</div>
        <div><label class="inline"><input type="radio" name="multi" value="one" checked> One contact, keep the other numbers on it (only the first is texted)</label></div>
        <div><label class="inline"><input type="radio" name="multi" value="each"> A separate contact for every number</label></div>
      </div>
      <div id="sum" class="card" style="padding:10px 12px;margin-bottom:10px"></div>
      <p class="muted small">First row: ${esc(parsed[1].join(' | ').slice(0, 160))}</p>`;
    $$('select[data-f]', box).forEach((s) => (s.onchange = () => { if (s.value === '') delete mapping[s.dataset.f]; else mapping[s.dataset.f] = Number(s.value); summarize(); }));
    $$('.ph-col', box).forEach((cb) => (cb.onchange = () => { mapping.phones = $$('.ph-col', box).filter((x) => x.checked).map((x) => Number(x.value)); summarize(); }));
    $$('#skip-dnc, #skip-lit, #mobile-first, #mobile-only, #min-score, input[name=multi]', box).forEach((x) => { x.onchange = summarize; x.oninput = summarize; });
    summarize();
  };
}

async function exportAll() {
  const rows = [['first_name', 'last_name', 'phone', 'email', 'company', 'tags', 'status', 'notes', 'opted_out_of_texts', 'do_not_call']];
  toast('Preparing export…');
  for (let off = 0; ; off += 200) {
    const r = await get('/contacts' + qs({ limit: 200, offset: off }));
    r.contacts.forEach((c) => rows.push([c.first_name, c.last_name, c.phone, c.email, c.company, c.tags.join(';'), c.status, c.notes, c.sms_opt_out ? 'yes' : '', c.dnc ? 'yes' : '']));
    if (off + 200 >= r.total) break;
  }
  download('contacts.csv', toCSV(rows));
}

async function onClick(e) {
  const row = e.target.closest('tr.click');
  const b = e.target.closest('[data-act]');
  if (e.target.classList.contains('sel')) {
    const id = Number(e.target.dataset.id);
    e.target.checked ? st.selected.add(id) : st.selected.delete(id);
    return renderBulk();
  }
  if (!b) {
    if (row && !e.target.closest('input')) openEditor(st.contacts.find((c) => c.id === Number(row.dataset.id)));
    return;
  }
  const act = b.dataset.act, id = Number(b.dataset.id);
  try {
    if (act === 'add') openEditor();
    else if (act === 'import') openImport();
    else if (act === 'export') await exportAll();
    else if (act === 'text') ctx.go(`#/inbox?c=${id}`);
    else if (act === 'acq' || act === 'disp') ctx.go(`#/inbox?c=${id}&do=${act}`);
    else if (act === 'call') ctx.go(`#/dialer?c=${id}`);
    else if (act === 'prev') { st.page--; await load(); }
    else if (act === 'next') { st.page++; await load(); }
    else if (act === 'bulk-clear') { st.selected.clear(); renderTable(); }
    else if (act === 'bulk-delete') {
      if (await confirmDialog('Delete contacts?', `${Math.min(st.selected.size, 90)} contacts and their text history will be removed.`, 'Delete', true)) {
        await post('/contacts/bulk', { ids: [...st.selected], action: 'delete' }); st.selected.clear(); await refreshTags(); await load();
      }
    } else if (act === 'bulk-list') {
      const m = modal({ title: 'Move to a list', body: `<label>List<select id="l">${listOptions('')}</select></label><div class="muted small" style="margin-top:6px">Do Not Call also stops texts and calls to these numbers. "No list" takes them off their current list.</div>`, actions: [
        { label: 'Cancel' },
        { label: 'Move', kind: 'primary', onClick: async () => {
          await post('/contacts/bulk', { ids: [...st.selected], action: 'set_list', list: $('#l', m.el).value });
          st.selected.clear(); renderShell(); await load();
        } },
      ] });
    } else if (act === 'bulk-tag' || act === 'bulk-untag') {
      const add = act === 'bulk-tag';
      const m = modal({ title: add ? 'Add tag' : 'Remove tag', body: '<label>Tag<input id="t" placeholder="subscribers" autofocus></label>', actions: [
        { label: 'Cancel' },
        { label: add ? 'Add' : 'Remove', kind: 'primary', onClick: async () => {
          const tag = $('#t', m.el).value.trim();
          if (!tag) { toast('Enter a tag', 'error'); return false; }
          await post('/contacts/bulk', { ids: [...st.selected], action: add ? 'add_tag' : 'remove_tag', tag });
          st.selected.clear(); await refreshTags(); renderShell(); await load();
        } },
      ] });
    }
  } catch (err) { toast(err.message, 'error'); }
}

export default {
  async mount(r, c) {
    root = r; ctx = c;
    st = { q: '', tag: '', status: '', page: 0, total: 0, contacts: [], tags: [], selected: new Set() };
    await refreshTags();
    renderShell();
    root.onclick = onClick;
    root.oninput = (e) => {
      if (e.target.id !== 'q') return;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { st.q = e.target.value.trim(); st.page = 0; load().catch((x) => toast(x.message, 'error')); }, 250);
    };
    root.onchange = (e) => {
      if (e.target.id === 'tag') st.tag = e.target.value;
      else if (e.target.id === 'status') st.status = e.target.value;
      else return;
      st.page = 0; load().catch((x) => toast(x.message, 'error'));
    };
    await load();
  },
  unmount() { clearTimeout(searchTimer); root.onclick = root.oninput = root.onchange = null; },
};
