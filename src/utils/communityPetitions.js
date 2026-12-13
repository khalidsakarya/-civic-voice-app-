/**
 * Civic Voice community petitions and public questions (Canada only): DESIGN PREVIEW.
 *
 * This phase is UI only. Nothing is submitted, saved, counted or published:
 * - no Firestore access, no accounts and no network requests;
 * - a reaction only highlights the chosen button; no totals are shown, and the choice resets when the page is reloaded;
 * - every example item is fictional and labelled as an example.
 *
 * Community petitions are NOT petitions to Parliament. They are kept apart from the official House of Commons e-petitions
 * (src/utils/canadianPetitions.js, SRC-FED-019), and their reactions are never added to official signature counts.
 */

/**
 * The Community tab appears outside development only when REACT_APP_CA_COMMUNITY_PREVIEW is exactly 'true'. A production build
 * without that variable shows the official petitions alone, as before.
 */
export function communityPreviewEnabled(env = process.env) {
  return env.NODE_ENV !== 'production' || env.REACT_APP_CA_COMMUNITY_PREVIEW === 'true';
}

export const COMMUNITY_TYPES = Object.freeze({
  question: { label: 'Public question', action: 'Ask a public question', badge: 'Community question' },
  petition: { label: 'Community petition', action: 'Create a community petition', badge: 'Community petition' },
});

export const TOPICS = Object.freeze([
  'Health', 'Housing', 'Cost of living', 'Economy and jobs', 'Environment and climate', 'Education', 'Immigration',
  'Indigenous affairs', 'Justice and public safety', 'Transportation and infrastructure', 'Democracy and government', 'Other',
]);

/** Who a petition's request is addressed to. Civic Voice does not deliver it to them. */
export const ADDRESSEES = Object.freeze([
  'Government of Canada', 'House of Commons', 'A federal department or agency', 'Other',
]);

export const LIMITS = Object.freeze({
  title: { min: 10, max: 120 },
  description: { min: 30, max: 2000 },
  requestedAction: { min: 15, max: 500 },
});

/** Reactions: questions take Agree, Disagree or Concern; petitions take Support only. One choice per item. */
export const REACTIONS = Object.freeze({
  question: Object.freeze([
    { key: 'agree', label: 'Agree' },
    { key: 'disagree', label: 'Disagree' },
    { key: 'concern', label: 'Concern / need more information' },
  ]),
  petition: Object.freeze([{ key: 'support', label: 'Support' }]),
});

/**
 * Optional link from a community item to an official record that Civic Voice already publishes from a registered source.
 * Shape (future-compatible): { kind, id, register_id, title, date, url }.
 * - A user will choose only { kind, id }, by starting from the official record ("Ask a question about this").
 * - The server will check the record exists in the managed document and copy title, date and url from it, never from the
 *   user. register_id names the source in CV-REG-001.
 * - Kinds without a registered source (enabled: false) are listed for planning and are refused.
 */
export const SOURCE_REF_KINDS = Object.freeze({
  hoc_petition: { label: 'Official House of Commons e-petition', register_id: 'SRC-FED-019', enabled: true },
  ca_bill: { label: 'Federal bill (LEGISinfo)', register_id: 'SRC-FED-008', enabled: true },
  hoc_question_period: { label: 'House of Commons Question Period or Members’ statement', register_id: 'SRC-FED-018', enabled: true },
  ca_minister: { label: 'Federal minister (current Ministry)', register_id: 'SRC-FED-010', enabled: true },
  scc_case: { label: 'Supreme Court of Canada case', register_id: 'SRC-FED-017', enabled: true },
  government_statement: { label: 'Government statement or news release', register_id: null, enabled: false },
});

const SOURCE_REF_FIELDS = ['kind', 'id', 'register_id', 'title', 'date', 'url'];
const OFFICIAL_HOSTS = /^https:\/\/(www\.)?(ourcommons\.ca|parl\.ca|scc-csc\.ca|canada\.ca|pm\.gc\.ca)\//;

/** Checks the shape of an optional source_ref. Returns a list of problems (empty when valid or absent). */
export function sourceRefProblems(ref) {
  if (ref === null || ref === undefined) return [];
  if (typeof ref !== 'object' || Array.isArray(ref)) return ['source_ref must be an object'];
  const problems = [];
  const kind = SOURCE_REF_KINDS[ref.kind];
  if (!kind) problems.push(`unknown kind "${ref.kind}"`);
  else if (!kind.enabled) problems.push(`kind "${ref.kind}" has no registered source yet`);
  else if (ref.register_id !== undefined && ref.register_id !== kind.register_id) problems.push(`register_id must be ${kind.register_id}`);
  if (typeof ref.id !== 'string' || !ref.id.trim() || ref.id.length > 120) problems.push('id must be a short string');
  if (Object.keys(ref).some((k) => !SOURCE_REF_FIELDS.includes(k))) problems.push('unexpected field');
  if (ref.url !== undefined && ref.url !== null && !(typeof ref.url === 'string' && OFFICIAL_HOSTS.test(ref.url))) problems.push('url must be an official Government of Canada or Parliament page');
  if (ref.date !== undefined && ref.date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(ref.date)) problems.push('date must be YYYY-MM-DD');
  return problems;
}

/** Label shown on a card: "Federal bill (LEGISinfo): <title>". */
export function describeSourceRef(ref) {
  if (!ref || sourceRefProblems(ref).length) return null;
  const kind = SOURCE_REF_KINDS[ref.kind];
  return { kindLabel: kind.label, title: ref.title || ref.id, url: ref.url || null, registerId: kind.register_id };
}

export const EMPTY_DRAFT = Object.freeze({ title: '', description: '', topic: '', addressee: '', requestedAction: '' });

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/;

/**
 * Hints shown while writing. They do not replace the screening and human review planned for the pilot; they only point out
 * contact details, which community items must never contain.
 */
export function personalInfoHints(text) {
  const hints = [];
  if (EMAIL_RE.test(text || '')) hints.push('It looks like an email address. Remove contact details and other personal information.');
  if (PHONE_RE.test(text || '')) hints.push('It looks like a phone number. Remove contact details and other personal information.');
  return hints;
}

/** Field errors for a draft; an empty object means the preview can be shown. */
export function draftErrors(type, draft) {
  const d = { ...EMPTY_DRAFT, ...draft };
  const errors = {};
  const len = (k) => d[k].trim().length;
  const check = (k, name) => {
    const { min, max } = LIMITS[k];
    if (len(k) < min) errors[k] = `${name} needs at least ${min} characters.`;
    else if (len(k) > max) errors[k] = `${name} can have at most ${max} characters.`;
  };
  if (!COMMUNITY_TYPES[type]) return { type: 'Choose a question or a petition.' };
  check('title', type === 'question' ? 'The question' : 'The title');
  check('description', 'The description');
  if (!TOPICS.includes(d.topic)) errors.topic = 'Choose a topic.';
  if (type === 'petition') {
    if (!ADDRESSEES.includes(d.addressee)) errors.addressee = 'Choose who the petition is addressed to.';
    check('requestedAction', 'The requested action');
  }
  return errors;
}

/** The item as it would appear once approved, built from the draft for the preview screen only. */
export function previewItem(type, draft) {
  const d = { ...EMPTY_DRAFT, ...draft };
  return {
    id: 'preview',
    type,
    title: d.title.trim(),
    description: d.description.trim(),
    topic: d.topic,
    addressee: type === 'petition' ? d.addressee : null,
    requestedAction: type === 'petition' ? d.requestedAction.trim() : null,
    author: 'You',
    source_ref: null,
  };
}

/** Fictional examples for the design review. No real person, submission or reaction, and no reaction totals. */
export const DEMO_ITEMS = Object.freeze([
  {
    id: 'demo-q1',
    type: 'question',
    title: 'How will the government measure progress on rural high-speed internet?',
    description: 'Many rural communities still report slow connections. Which targets and public reports will show whether the commitments are being met, and when?',
    topic: 'Transportation and infrastructure',
    author: 'a Civic Voice user in Manitoba',
    source_ref: null,
  },
  {
    id: 'demo-p1',
    type: 'petition',
    title: 'Publish wait-time data for federal benefit applications every month',
    description: 'Applicants cannot see how long processing usually takes. Regular public figures would help people plan and would show where delays occur.',
    topic: 'Democracy and government',
    addressee: 'Government of Canada',
    requestedAction: 'Publish monthly processing times for each major federal benefit, by province and territory, on canada.ca.',
    author: 'a Civic Voice user in Nova Scotia',
    source_ref: null,
  },
  {
    id: 'demo-q2',
    type: 'question',
    title: 'What would this bill change for small businesses?',
    description: 'Example of a question linked to an official record. In the pilot, a question like this would start from the bill’s page in Civic Voice, and the link would come from the official record.',
    topic: 'Economy and jobs',
    author: 'a Civic Voice user in Ontario',
    source_ref: { kind: 'ca_bill', id: 'example', register_id: 'SRC-FED-008', title: 'Example bill (no real record is linked in this preview)', date: null, url: null },
  },
]);
