// The "Acquisitions" text: the first message to a listing agent about a property you found on the market.
// It fills in the realtor's name and five things you type once and the hub remembers (all but the address and structure).
import { $, esc, modal, toast } from './util.js';

const KEY = 'acqFields';
export const ACQ_FIELDS = [
  { id: 'entity', label: 'Buyer entity', hint: 'the buyer you are acting for', remember: true },
  { id: 'buybox', label: 'Generalized buy box', hint: 'what they are actively purchasing, in a few words', remember: true },
  { id: 'address', label: 'Property address', hint: 'the listing you found', remember: false },
  { id: 'structure', label: 'Deal structure', hint: 'the terms you are asking the seller about; one line each works well', remember: true, area: true },
  { id: 'credentials', label: 'Buyer credentials', hint: 'what shows they are a serious buyer', remember: true },
];

/** The text, word for word as you wrote it, with the blanks filled. A blank field stays visible as (label) so it cannot be sent unnoticed. */
export function acquisitionsText(f, firstName) {
  const v = (id) => String(f[id] || '').trim() || `(${ACQ_FIELDS.find((x) => x.id === id).label})`;
  const name = String(firstName || '').trim() || '(Realtor First Name)';
  return `Hi ${name}, this is Emmanuel Montano from Suede Buffalo as an acquisitions team member with ${v('entity')}, who is actively purchasing ${v('buybox')}.

I was searching on market and found ${v('address')} and would like to ask you if the seller is open to this overall deal structure:

${v('structure')}

If you'd please ask them, I can get you an offer on this. Also, ${v('credentials')} so you know we're a serious buyer.

If the seller will consider an offer like this, we'll get one to you by email. Please let me know either way. Thanks`;
}

const saved = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };

/** Ask for the blanks, show the text as it will read, and hand it to `use(text)` (the text box). Nothing is sent from here. */
export function openAcquisitions(contact, use) {
  const mem = saved(), first = (contact?.first_name || '').trim();
  const m = modal({ title: 'Acquisitions text', wide: true,
    body: `<div class="muted small" style="margin-bottom:8px">Fill in the blanks and the text goes into the text box for you to read. Nothing is sent from here. Everything except the address is remembered for next time.</div>
      <div class="field-row"><label>Realtor first name<input id="acq-name" value="${esc(first)}"></label></div>
      ${ACQ_FIELDS.map((f) => `<label>${esc(f.label)} <small class="muted">${esc(f.hint)}</small>${f.area ? `<textarea id="acq-${f.id}" rows="3">${esc(mem[f.id] || '')}</textarea>` : `<input id="acq-${f.id}" value="${esc(f.remember ? mem[f.id] || '' : '')}">`}</label>`).join('')}
      <div class="card" style="padding:10px;background:var(--panel-2)"><strong class="small">How it will read</strong><div id="acq-prev" class="small" style="white-space:pre-wrap;margin-top:6px"></div></div>`,
    actions: [{ label: 'Cancel' }, { label: 'Put in the text box', kind: 'primary', onClick: () => {
      const f = Object.fromEntries(ACQ_FIELDS.map((x) => [x.id, $(`#acq-${x.id}`, m.el).value.trim()]));
      const empty = ACQ_FIELDS.filter((x) => !f[x.id]).map((x) => x.label.toLowerCase());
      if (empty.length) { toast(`Still blank: ${empty.join(', ')}`, 'error'); return false; }
      localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(ACQ_FIELDS.filter((x) => x.remember).map((x) => [x.id, f[x.id]]))));
      use(acquisitionsText(f, $('#acq-name', m.el).value));
      toast('Read it, then press Send.', 'success');
    } }] });
  const draw = () => {
    const f = Object.fromEntries(ACQ_FIELDS.map((x) => [x.id, $(`#acq-${x.id}`, m.el).value]));
    $('#acq-prev', m.el).textContent = acquisitionsText(f, $('#acq-name', m.el).value);
  };
  m.el.addEventListener('input', draw);
  draw();
}
