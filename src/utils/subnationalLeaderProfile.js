/**
 * Official subnational leader profiles (government sources only).
 */

/** @param {unknown} v */
function trim(v) {
  if (v == null) return '';
  return String(v).trim();
}

/**
 * @param {Record<string, unknown>|null|undefined} row
 */
export function hasLiveOfficialLeaderProfile(row) {
  if (!row || typeof row !== 'object') return false;
  if (row.leader_profile_live === true) return true;
  return !!trim(row.leader_profile_source_url);
}

/**
 * @param {Record<string, unknown>|null|undefined} row
 */
export function isSubnationalLeaderProfilePending(row) {
  return !hasLiveOfficialLeaderProfile(row);
}

/**
 * Copy official leader profile fields from a Firestore-backed explorer row.
 *
 * @param {Record<string, unknown>} out
 * @param {Record<string, unknown>|null|undefined} fsRow
 */
export function applyLeaderProfileFieldsFromFirestore(out, fsRow) {
  if (!out || !fsRow || typeof fsRow !== 'object') return;
  const keys = [
    'leader_office_contact',
    'leader_office_address',
    'leader_profile_source_url',
    'leader_profile_fetched_at',
    'leader_profile_live',
    'government_info_verified_at',
  ];
  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i];
    const v = trim(fsRow[k]);
    if (v) out[k] = v;
    else if (fsRow[k] === true) out[k] = true;
  }
}

/**
 * Hide the generic provincial/state explorer illustrative banner when official data is live.
 * US-CA: hide when governor profile is synced from official sources.
 *
 * @param {Record<string, unknown>|null|undefined} item Explorer row (merged Firestore + seed)
 * @returns {boolean}
 */
export function shouldHideSubnationalIllustrativeExplorerNote(item) {
  if (!item || typeof item !== 'object') return false;
  if (item.subnationalId === 'US-CA' && hasLiveOfficialLeaderProfile(item)) return true;
  // Canadian provinces / territories whose visible government information was checked against official sources and
  // corrected (the correction script records the date in government_info_verified_at).
  if (/^CA-[A-Z]{2}$/.test(String(item.subnationalId || '')) && /^\d{4}-\d{2}-\d{2}$/.test(trim(item.government_info_verified_at))) return true;
  return false;
}

/**
 * Canadian jurisdictions whose party seat counts are hidden: their standings could not be verified against an official
 * source, so no counts are shown rather than outdated ones (the legislature's member list is linked instead).
 */
/**
 * Offices whose current holder is not confirmed by an official source: the card says so instead of naming anyone.
 * Nunavut: the Commissioner's term ended in 2026 and no successor appointment has been confirmed (founder decision
 * 2026-12-17).
 */
export const CA_DEPUTY_UNCONFIRMED = Object.freeze({
  'CA-NU': Object.freeze({
    text: 'No current appointment has been confirmed by an official source. The previous Commissioner’s term ended in 2026; a Deputy Commissioner may act in the meantime.',
  }),
});

export const CA_SEAT_COUNTS_HIDDEN = Object.freeze(['CA-NS', 'CA-NT', 'CA-NU']);

/** What to show instead of a seat chart where there are no parties (official explanation and its page). */
export const CA_SEAT_NOTES = Object.freeze({
  'CA-NT': Object.freeze({
    text: 'The Northwest Territories has a consensus government: there are no political parties, and all 19 Members of the Legislative Assembly are elected as independents.',
    url: 'https://www.ntlegislativeassembly.ca/legislative-business/how-legislative-assembly-works/consensus-government',
  }),
  'CA-NU': Object.freeze({
    text: 'Nunavut has a consensus government: there are no political parties, and the Members of the Legislative Assembly for its 22 constituencies are elected as independents.',
    url: 'https://www.assembly.nu.ca/sites/default/files/Consensus%20Government%20in%20Nunavut%20-%20English.pdf',
  }),
});

/** @param {Record<string, unknown>|null|undefined} item */
export function hideUnverifiedSeatCounts(item) {
  return !!item && CA_SEAT_COUNTS_HIDDEN.includes(String(item.subnationalId || ''));
}

/**
 * Legislature chart is still the hardcoded seed breakdown (not Firestore party seats).
 *
 * @param {Record<string, unknown>|null|undefined} item
 * @returns {boolean}
 */
export function explorerLegislatureUsesHardcodedFallback(item) {
  if (!item || typeof item !== 'object') return true;
  const parties = item.legislature?.parties;
  return !(Array.isArray(parties) && parties.length > 0);
}

/**
 * @param {Record<string, unknown>|null|undefined} item Explorer detail row
 */
export function leaderProfilePanelPayloadFromExplorerItem(item) {
  if (!item || typeof item !== 'object') return {};
  return {
    subnationalId: trim(item.subnationalId || item.id),
    leader_profile_live: item.leader_profile_live === true,
    leader_profile_source_url: trim(item.leader_profile_source_url),
    leader_profile_fetched_at: trim(item.leader_profile_fetched_at),
    leader_office_contact: trim(item.leader_office_contact),
    leader_office_address: trim(item.leader_office_address),
    officialWebsite: item.officialWebsite != null ? String(item.officialWebsite) : '',
  };
}
