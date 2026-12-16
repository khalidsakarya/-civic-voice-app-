/**
 * Source adapters for Canadian provincial / territorial government news (engine/lib/ca-provincial-news.cjs).
 *
 * One entry per jurisdiction. To add a jurisdiction, add an entry here (with fixtures and tests): the framework, the
 * updater, the workflow and the Firestore layout do not change. Each adapter declares:
 *   id, docId                  CA-XX and its managed document id in news_alerts
 *   name, publisher, language  shown with every item; the language the items are published in (never translated)
 *   home_url, terms_url, terms_note, feed_url(s)
 *   fetch_hosts                hosts the downloader may contact (every redirect hop is checked)
 *   item_url, item_url_fr      the only links an item may carry
 *   expect                     'xml' | 'json'
 *   requests(now)              the URLs to download
 *   parse(bodies)              raw items: { type, title, excerpt, publisher, department, published_at, url, url_fr }
 *   checks                     minimum items per download, stale warning / error limits (days)
 *   writes_approved            false → the source can be checked (dry run) but never written; default runs skip it
 *   excerpts                   false → the source's excerpts are not stored (titles, dates and links only)
 *   withhold_title             optional pattern: items whose titles concern identifiable private individuals are withheld
 *   attribution(year)          the credit line the publisher asks for (null when none is specified)
 *
 * Every adapter only copies official text: titles, dates, publishers, departments, links and the source's own excerpt.
 */
'use strict';

const N = require('./canada-official-news.cjs');

const EXCERPT_MAX = 300;

const tagText = (xml, name) => {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(xml);
  return m ? N.plain(m[1]) : null;
};
const rssItems = (xml) => {
  if (!/<rss[\s>]/.test(xml) || !/<channel[\s>]/.test(xml)) throw new Error('not an RSS 2.0 feed');
  return xml.split(/<item[\s>]/).slice(1).map((chunk) => chunk.split('</item>')[0]);
};
const excerptOf = (s) => (s ? N.cutAtWord(s, EXCERPT_MAX) : null);

/** Wall-clock "YYYY-MM-DD HH:MM:SS" in an IANA time zone → ISO time with that zone's offset at that moment. */
function zonedWallTimeToIso(wall, timeZone) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(String(wall || '').trim());
  if (!m) return null;
  const asUtc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  const offsetAt = (t) => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(new Date(t)).filter((p) => p.type !== 'literal').map((p) => [p.type, p.value]));
    return (Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second) - t) / 60000;
  };
  let off = offsetAt(asUtc);
  off = offsetAt(asUtc - off * 60000);
  const sign = off < 0 ? '-' : '+';
  const abs = Math.abs(off);
  const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
  return N.isoWithOffset(iso) ? iso : null;
}

// ---- Ontario: the Ontario Newsroom's JSON API (the data behind news.ontario.ca) --------------------------------------

/** Kept: news releases, statements and backgrounders. Left out: media advisories (event logistics) and bulletins / court
 * bulletins (some report convictions of named individuals). */
const ON_TYPES = Object.freeze({ release: 'news_release', statement: 'statement', backgrounder: 'backgrounder' });

function parseOntario(bodies) {
  const out = [];
  for (const body of bodies) {
    const json = JSON.parse(body);
    if (!json || !Array.isArray(json.data) || !json.meta) throw new Error('Ontario Newsroom API: unexpected structure (no data/meta)');
    for (const r of json.data) {
      if (!r || typeof r !== 'object') throw new Error('Ontario Newsroom API: item is not an object');
      for (const f of ['id', 'clean_title', 'release_date_time', 'release_type_label', 'slug', 'language']) {
        if (r[f] === undefined) throw new Error(`Ontario Newsroom API: item without ${f}`);
      }
      const type = ON_TYPES[r.release_type_label];
      if (!type || r.language !== 'en' || r.status_type_id !== 3002 || r.previous_administration_flag) continue;
      const id = Number(r.id);
      const slug = String(r.slug || '');
      if (!Number.isInteger(id) || !/^[a-z0-9][a-z0-9-]*$/.test(slug)) continue;
      const frId = Number(r.release_id_translated);
      const frSlug = String(r.slug_translated || '');
      out.push({
        type,
        title: N.plain(r.clean_title || r.content_title),
        excerpt: excerptOf(N.plain(r.content_subtitle) || N.plain(r.content_lead)),
        publisher: 'Government of Ontario',
        department: N.plain(r.ministry_name) || null,
        published_at: zonedWallTimeToIso(r.release_date_time, 'America/Toronto'),
        url: `https://news.ontario.ca/en/${r.release_type_label}/${id}/${slug}`,
        url_fr: Number.isInteger(frId) && frId > 0 && /^[a-z0-9][a-z0-9-]*$/.test(frSlug) ? `https://news.ontario.ca/fr/${r.release_type_label}/${frId}/${frSlug}` : null,
      });
    }
  }
  return out;
}

// ---- British Columbia: BC Gov News RSS --------------------------------------------------------------------------------

function parseBritishColumbia(bodies) {
  const out = [];
  for (const xml of bodies) {
    for (const it of rssItems(xml)) {
      const link = tagText(it, 'link');
      const kind = /\/factsheets\//.test(link || '') ? 'factsheet' : 'news_release';
      const when = N.rfc822ToIso(tagText(it, 'pubDate'));
      out.push({
        type: kind,
        title: tagText(it, 'title'),
        excerpt: excerptOf(tagText(it, 'description')),
        publisher: 'Province of British Columbia',
        department: tagText(it, 'category') || null,
        published_at: when ? when.published_at : null,
        url: link,
        url_fr: null,
      });
    }
  }
  return out;
}

// ---- Saskatchewan: Government of Saskatchewan news release RSS -------------------------------------------------------

/**
 * Saskatchewan's feed writes UTC clock times but labels them -0600 (checked 2026-12-15: an item stamped
 * "Tue, 15 Dec 2026 20:21:00 -0600" was already published at 23:10 UTC that day). The clock time is read as UTC and
 * expressed in Saskatchewan time, which is -06:00 all year (no daylight saving time).
 */
function saskatchewanPubDate(s) {
  const m = /^(?:[A-Za-z]{3},\s*)?(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})\s+(\d{2}):(\d{2}):(\d{2})\s+-0600$/.exec(String(s || '').trim());
  if (!m) return null;
  const mon = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m[2].toLowerCase());
  if (mon < 0) return null;
  const local = new Date(Date.UTC(+m[3], mon, +m[1], +m[4], +m[5], +m[6]) - 6 * 3600000);
  const iso = `${local.toISOString().slice(0, 19)}-06:00`;
  return N.isoWithOffset(iso);
}

function parseSaskatchewan(bodies) {
  const out = [];
  for (const xml of bodies) {
    for (const it of rssItems(xml)) {
      const when = saskatchewanPubDate(tagText(it, 'pubDate'));
      out.push({
        type: 'news_release',
        title: tagText(it, 'title'),
        excerpt: excerptOf(tagText(it, 'description')),
        publisher: 'Government of Saskatchewan',
        department: null,
        published_at: when ? when.published_at : null,
        url: tagText(it, 'link'),
        url_fr: null,
      });
    }
  }
  return out;
}

const SOURCES = Object.freeze({
  'CA-ON': {
    id: 'CA-ON',
    docId: 'ca-provincial-news-on',
    name: 'Ontario Newsroom',
    publisher: 'Government of Ontario',
    language: 'en',
    home_url: 'https://news.ontario.ca/en',
    feed_url: 'https://api.news.ontario.ca/api/v1/releases?language=en',
    terms_url: 'https://www.ontario.ca/page/copyright-information',
    terms_note: 'Materials may be reproduced for non-commercial purposes if no changes are made; commercial reproduction needs permission from the King’s Printer for Ontario. The newsroom API is undocumented (it serves news.ontario.ca).',
    fetch_hosts: ['api.news.ontario.ca'],
    item_url: /^https:\/\/news\.ontario\.ca\/en\/(release|statement|backgrounder)\/\d+\/[a-z0-9][a-z0-9-]*$/,
    item_url_fr: /^https:\/\/news\.ontario\.ca\/fr\/(release|statement|backgrounder)\/\d+\/[a-z0-9][a-z0-9-]*$/,
    expect: 'json',
    requests: () => ['https://api.news.ontario.ca/api/v1/releases?language=en&limit=100&page=1'],
    parse: parseOntario,
    checks: { minimum: 10, staleWarnDays: 7, staleErrorDays: 21 },
    writes_approved: true,
    excerpts: true,
    // Coroner's inquests and similar investigations into an individual's death name the person who died; withheld
    // (decision 2026-12-16). Narrow on purpose: other releases that mention people are kept. Stored items matching this
    // fail item validation, so a refresh also drops them from the managed document.
    withhold_title: /\b(?:inquests?|investigations?)\s+into\s+the\s+deaths?\s+of\b|\bcoroner[’']?s\s+inquests?\b/i,
    attribution: (year) => `© King’s Printer for Ontario, ${year}`,
  },
  'CA-BC': {
    id: 'CA-BC',
    docId: 'ca-provincial-news-bc',
    name: 'BC Gov News',
    publisher: 'Province of British Columbia',
    language: 'en',
    home_url: 'https://news.gov.bc.ca/',
    feed_url: 'https://news.gov.bc.ca/feed',
    terms_url: 'https://www2.gov.bc.ca/gov/content?id=1AAACC9C65754E4D89A118B875E0FBDA',
    terms_note: 'Province of British Columbia copyright page: materials may not be reproduced or redistributed without prior written permission (no non-commercial exception stated). PERMISSION NEEDED before publishing.',
    fetch_hosts: ['news.gov.bc.ca'],
    item_url: /^https:\/\/news\.gov\.bc\.ca\/(releases|factsheets)\/[A-Za-z0-9][A-Za-z0-9-]*$/,
    item_url_fr: null,
    expect: 'xml',
    requests: () => ['https://news.gov.bc.ca/feed'],
    parse: parseBritishColumbia,
    checks: { minimum: 5, staleWarnDays: 7, staleErrorDays: 21 },
    // Not approved for import (2026-12-15): reproduction permission from the Province has not been confirmed.
    writes_approved: false,
    excerpts: true,
    withhold_title: null,
    attribution: () => null,
  },
  'CA-SK': {
    id: 'CA-SK',
    docId: 'ca-provincial-news-sk',
    name: 'Government of Saskatchewan — News Releases',
    publisher: 'Government of Saskatchewan',
    language: 'en',
    home_url: 'https://www.saskatchewan.ca/government/news-and-media',
    feed_url: 'https://www.saskatchewan.ca/Feeds/NewsFeed.ashx',
    terms_url: 'https://www.saskatchewan.ca/copyright',
    terms_note: 'Materials may be reproduced for non-commercial purposes, accurately, not represented as an official version, with Crown copyright acknowledged (© Government of Saskatchewan); commercial reproduction needs advance written permission. The feed itself says “All rights reserved”.',
    fetch_hosts: ['www.saskatchewan.ca'],
    item_url: /^https:\/\/www\.saskatchewan\.ca\/government\/news-and-media\/\d{4}\/[a-z]+\/\d{1,2}\/[a-z0-9][a-z0-9-]*$/,
    item_url_fr: null,
    expect: 'xml',
    requests: () => ['https://www.saskatchewan.ca/Feeds/NewsFeed.ashx'],
    parse: parseSaskatchewan,
    checks: { minimum: 5, staleWarnDays: 7, staleErrorDays: 21 },
    // Approved 2026-12-15 on conditions: Crown copyright attribution; no republication of identifiable private-citizen
    // information; respect the feed's "All rights reserved" notice. So: titles, dates and links only (no excerpts), and
    // items whose titles concern identifiable individuals (inquests, victims, enforcement, court matters) are withheld.
    writes_approved: true,
    excerpts: false,
    withhold_title: /\b(inquest|coroner|death of|died|victims?|compensation order|charged|charges? laid|convict\w*|sentenc\w*|guilty|missing|wanted|arrest\w*|court|fined|fines?|penalt\w*|cease trade|tribunal|obituar\w*)\b/i,
    attribution: (year) => `© ${year}, Government of Saskatchewan`,
  },
});

module.exports = { SOURCES, ON_TYPES, EXCERPT_MAX, zonedWallTimeToIso, saskatchewanPubDate, parseOntario, parseBritishColumbia, parseSaskatchewan };
