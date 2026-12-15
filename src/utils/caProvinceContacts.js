/**
 * Contact details for Canadian provinces and territories, normalized for display.
 *
 * The stored contact details are in subnational_leader_transparency/{CA-XX}.contact_info:
 *   { source_url, fetched_at, premier_office: { mailing, phone, email, tty, source }, offices: [{ type, name, address, phone, email, fax, note }] }
 * An older shape (subnational_jurisdictions/{CA-XX}.contact_offices: [{ type, name, address, phone, email }]) is still read
 * as a fallback. Only fields actually present are returned; nothing is filled in or guessed.
 */

const text = (v, max = 300) => (typeof v === 'string' && v.trim() && v.trim().length <= max && !/[<>]/.test(v) ? v.trim() : null);
const email = (v) => { const t = text(v, 120); return t && /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(t) ? t : null; };
const phone = (v) => { const t = text(v, 40); return t && /^[0-9+().\s-]+(\s*(ext\.?|x)\s*\d+)?$/i.test(t) && /\d{3}/.test(t) ? t : null; };
const httpsUrl = (v) => { const t = text(v, 500); return t && /^https:\/\/[^\s]+$/i.test(t) ? t : null; };

const LABELS = {
  premier: 'Office of the Premier',
  legislative: 'Legislative office',
  constituency: 'Constituency office',
  ministry: 'Ministry office',
};
const labelFor = (o) => {
  const type = text(o.type, 40);
  if (type === 'ministry' && text(o.name, 120)) return text(o.name, 120);
  if (type && LABELS[type.toLowerCase()]) return LABELS[type.toLowerCase()];
  return text(o.name, 120) || (type ? type.charAt(0).toUpperCase() + type.slice(1) : 'Office');
};

function office(o, label) {
  if (!o || typeof o !== 'object') return null;
  const out = { label: label || labelFor(o), address: text(o.address) || text(o.mailing), phone: phone(o.phone), tty: phone(o.tty), fax: phone(o.fax), email: email(o.email), note: text(o.note, 200) };
  return out.address || out.phone || out.email ? out : null;
}

/** `tel:` link target: digits and a leading +, or null. */
export function telHref(p) {
  const digits = String(p || '').replace(/(ext\.?|x)\s*\d+$/i, '').replace(/[^\d+]/g, '');
  return digits.replace(/\D/g, '').length >= 7 ? `tel:${digits}` : null;
}

/**
 * @param {{ contactInfo?: object|null, contactOffices?: Array|null }} input
 * @returns {{ offices: Array<{label,address,phone,tty,fax,email,note}>, sourceUrl: string|null, checkedAt: string|null } | null}
 */
export function caProvinceContactOffices({ contactInfo = null, contactOffices = null } = {}) {
  const ci = contactInfo && typeof contactInfo === 'object' ? contactInfo : null;
  const offices = [];
  if (ci) {
    const premier = office(ci.premier_office, LABELS.premier);
    if (premier) offices.push(premier);
    for (const o of Array.isArray(ci.offices) ? ci.offices : []) {
      const row = office(o);
      if (!row) continue;
      // A "premier" office repeating the Office of the Premier entry adds nothing: fill any missing fields, then skip it.
      if (premier && String(o.type || '').toLowerCase() === 'premier' && (!row.phone || row.phone === premier.phone)) {
        for (const k of ['fax', 'tty', 'email']) if (!premier[k] && row[k]) premier[k] = row[k];
        continue;
      }
      offices.push(row);
    }
  }
  if (!offices.length && Array.isArray(contactOffices)) {
    for (const o of contactOffices) { const row = office(o); if (row) offices.push(row); }
  }
  if (!offices.length) return null;
  const sourceUrl = ci ? httpsUrl(ci.source_url) || httpsUrl(ci.premier_office && ci.premier_office.source) : null;
  const at = ci && text(ci.fetched_at, 40);
  const checkedAt = at && !Number.isNaN(Date.parse(at)) ? at : null;
  return { offices, sourceUrl, checkedAt };
}
