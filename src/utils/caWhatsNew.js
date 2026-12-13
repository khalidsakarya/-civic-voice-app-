/**
 * "What's new" for Canada v1: an in-app feed of the latest official stages of federal bills, built from the LEGISinfo
 * records the app already loads (no extra Firestore read, no write, no push). Each item links to the bill page and to
 * its LEGISinfo source, with the official stage date.
 *
 * Unread state is local to this browser (localStorage CA_WHATS_NEW_KEY = { v: 1, since: 'YYYY-MM-DD', seen: [ids] }):
 * - First visit: the current events become the baseline, so nothing is unread.
 * - Later: an event is unread only if it was not seen before AND its stage date is on or after the last check, so a
 *   cache reload, an older copy of the data or a backfilled old stage never shows up as new.
 * - An event id is bill number + stage + date: the same stage reloaded is the same event.
 */

export const CA_WHATS_NEW_KEY = 'cvCaWhatsNew';
export const CA_WHATS_NEW_LIMIT = 10;
/** A followed MP's bill is listed first only if its stage is this recent (days before the newest stage in the feed). */
export const CA_WHATS_NEW_FOLLOW_WINDOW_DAYS = 30;
/**
 * Browser push is not delivered yet (no sender; see docs/fcm-notification-scope.md, CV-ISS-022), so Canadian flows
 * must not ask for notification permission. Turn on only when delivery, consent records and unsubscribe exist.
 */
export const CA_PUSH_PROMPTS_ENABLED = false;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const BILL_RE = /^[CS]-\d{1,4}$/;
const LEGISINFO_RE = /^https:\/\/www\.parl\.ca\/legisinfo\//;

const isoDay = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d || '').slice(0, 10));
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

/**
 * Official LEGISinfo bills -> stage events, newest first. Records without a bill number, a stage or a valid stage
 * date, and dates after today or after the record's retrieval date, are skipped.
 */
export function billStageEvents(bills, { today = new Date() } = {}) {
  const todayDay = isoDay(today);
  const out = [];
  for (const b of Array.isArray(bills) ? bills : []) {
    if (!b || !BILL_RE.test(String(b.billNumber)) || !b.latestStage || !DATE_RE.test(String(b.latestStageDate))) continue;
    const date = b.latestStageDate;
    if (date > todayDay) continue;
    const retrieved = typeof b.data_source_retrieved_at === 'string' ? b.data_source_retrieved_at : null;
    if (retrieved && date > isoDay(retrieved)) continue;
    const url = [b.url, b.sourceUrl].find((u) => LEGISINFO_RE.test(String(u))) || null;
    const sponsor = b.sponsor && typeof b.sponsor === 'object' ? b.sponsor.name || null : (typeof b.sponsor === 'string' ? b.sponsor : null);
    // The chamber, when the stage history names it for this stage and date ("Second reading" happens in both chambers).
    const entry = (Array.isArray(b.stages) ? b.stages : []).find((st) => st && st.date === date && st.stage === b.latestStage);
    const chamber = entry && ['House of Commons', 'Senate'].includes(entry.chamber) ? entry.chamber : null;
    out.push({
      id: `${b.billNumber}|${b.latestStage}|${date}`,
      billNumber: b.billNumber,
      title: b.shortTitle || b.title || b.longTitle || '',
      stage: b.latestStage,
      chamber,
      status: b.status || '',
      date,
      sourceUrl: url,
      sponsor,
      retrievedAt: retrieved,
      bill: b,
    });
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.billNumber.localeCompare(b.billNumber, 'en', { numeric: true })));
}

/** Latest retrieval time among the records (ISO string) or null. */
export function latestRetrieval(events) {
  return events.reduce((m, e) => (e.retrievedAt && (!m || e.retrievedAt > m) ? e.retrievedAt : m), null);
}

export function readWhatsNewState(storage) {
  try {
    const s = JSON.parse(storage.getItem(CA_WHATS_NEW_KEY) || 'null');
    return s && s.v === 1 && DATE_RE.test(String(s.since)) && Array.isArray(s.seen) ? s : null;
  } catch (_) {
    return null;
  }
}

export function writeWhatsNewState(storage, state) {
  try { storage.setItem(CA_WHATS_NEW_KEY, JSON.stringify(state)); } catch (_) { /* storage full or blocked: unread state is not kept */ }
}

/** Everything currently listed counts as seen; later events are compared with the newest date here. Null if no events. */
export function baselineState(events) {
  if (!events.length) return null;
  return { v: 1, since: events[0].date, seen: events.map((e) => e.id) };
}

/** One event marked as read (ids no longer in the data are dropped so storage stays bounded). */
export function markEventRead(state, id, events) {
  const current = new Set(events.map((e) => e.id));
  const seen = [...new Set([...(state ? state.seen : []), id])].filter((x) => current.has(x));
  return { v: 1, since: state ? state.since : (events[0] ? events[0].date : isoDay(new Date())), seen };
}

/**
 * The feed: up to `limit` events, recent stages of bills sponsored by followed MPs first (by sponsor name, the only
 * link the data supports), then the newest. Returns { items: [{ ...event, unread, followed }], unreadCount }.
 */
export function whatsNewFeed(events, state, { followedMps = {}, limit = CA_WHATS_NEW_LIMIT } = {}) {
  const newest = events[0] ? events[0].date : null;
  const followed = (e) => !!(e.sponsor && followedMps[e.sponsor]);
  const recentFollowed = events.filter((e) => followed(e) && newest && daysBetween(e.date, newest) <= CA_WHATS_NEW_FOLLOW_WINDOW_DAYS);
  const ids = new Set(recentFollowed.map((e) => e.id));
  const picked = [...recentFollowed, ...events.filter((e) => !ids.has(e.id))].slice(0, limit);
  const seen = new Set(state ? state.seen : []);
  const unread = (e) => !!state && !seen.has(e.id) && e.date >= state.since;
  return {
    items: picked.map((e) => ({ ...e, unread: unread(e), followed: followed(e) })),
    unreadCount: state ? events.filter(unread).length : 0,
  };
}
