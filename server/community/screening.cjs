'use strict';
/**
 * Automated screening of community submissions, behind one interface so the provider can be replaced.
 *
 *   screener.screen({ kind, title, description, requestedAction, topic })
 *     -> { decision: 'pass' | 'flag', categories: string[], reasons: string[], provider, model, version }
 *
 * Rules that hold for every provider:
 * - Screening only LABELS a submission for the founder. It never publishes, declines or deletes anything: every
 *   submission waits for human approval.
 * - Only the text is sent to a provider, never the author's identity, and contact details are redacted first.
 * - If a provider fails or times out, the submission is flagged (never passed) and still reaches the founder.
 *
 * Providers (CV_COMMUNITY_SCREENING_PROVIDER):
 * - 'manual' (default): no automated check; every submission is flagged "needs human review". Local contact-detail checks
 *   still run. External providers are added as adapters here once one is chosen and approved.
 */

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_RE = /(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g;
const URL_RE = /\bhttps?:\/\/\S+|\bwww\.\S+/gi;

/** Replaces email addresses and phone numbers before any text leaves the server. */
function redactContactDetails(text) {
  return String(text || '').replace(EMAIL_RE, '[email removed]').replace(PHONE_RE, '[phone removed]');
}

/** Checks that need no provider: contact details and links always send a submission to the founder flagged. */
function localChecks(sub) {
  const text = [sub.title, sub.description, sub.requestedAction].filter(Boolean).join('\n');
  const categories = [];
  if (new RegExp(EMAIL_RE.source, 'i').test(text) || new RegExp(PHONE_RE.source).test(text)) categories.push('contact_details');
  if (new RegExp(URL_RE.source, 'i').test(text)) categories.push('link');
  return categories;
}

const manualProvider = Object.freeze({
  name: 'manual',
  model: null,
  version: 'manual-1',
  async classify() {
    return { decision: 'flag', categories: [], reasons: ['No automated screening is configured; a person reviews every submission.'] };
  },
});

const PROVIDERS = { manual: manualProvider };

function withTimeout(promise, ms) {
  let t;
  return Promise.race([
    promise,
    new Promise((_, reject) => { t = setTimeout(() => reject(new Error('screening timed out')), ms); }),
  ]).finally(() => clearTimeout(t));
}

/** Returns the configured screener. An unknown provider name is a configuration error, refused at start-up. */
function getScreener(env = process.env, { providers = PROVIDERS, timeoutMs = 6000 } = {}) {
  const name = (env.CV_COMMUNITY_SCREENING_PROVIDER || 'manual').trim();
  const provider = providers[name];
  if (!provider) throw new Error(`unknown screening provider "${name}"`);
  return {
    name,
    async screen(sub) {
      const local = localChecks(sub);
      const redacted = {
        kind: sub.kind, topic: sub.topic,
        title: redactContactDetails(sub.title),
        description: redactContactDetails(sub.description),
        requestedAction: sub.requestedAction ? redactContactDetails(sub.requestedAction) : null,
      };
      let out;
      try {
        out = await withTimeout(provider.classify(redacted), timeoutMs);
      } catch (err) {
        out = { decision: 'flag', categories: ['provider_error'], reasons: ['Automated screening failed; a person must review this submission.'] };
      }
      const decision = out && out.decision === 'pass' && local.length === 0 ? 'pass' : 'flag';
      return {
        decision,
        categories: [...new Set([...(out && Array.isArray(out.categories) ? out.categories : []), ...local])].map(String).slice(0, 20),
        reasons: (out && Array.isArray(out.reasons) ? out.reasons : []).map(String).slice(0, 10),
        provider: provider.name,
        model: provider.model || null,
        version: provider.version || null,
      };
    },
  };
}

module.exports = { getScreener, redactContactDetails, localChecks, PROVIDERS };
