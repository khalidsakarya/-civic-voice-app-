# House of Commons petitions: data access and reuse request (draft, 2026-12-11)

Status: **draft, not sent.** The owner sends it; nothing here has been sent to the House.

## Findings (checked 2026-12-11)

- **Official dataset.** The House of Commons Open Data page (`https://www.ourcommons.ca/en/open-data`) lists a "Petitions" dataset: "all paper and electronic petitions for the current Parliament" in XML.
  - Fields include signature count, status, petition number, title, petitioner name, sponsoring Member, signatures by province, and opening, closing and certification dates.
  - Its download link is `https://petitions.ourcommons.ca/en/Petition/Search?Category=All&output=xml`.
- **The download now needs a CAPTCHA.**
  - `petitions.ourcommons.ca` redirects to `www.ourcommons.ca/petitions/`.
  - The XML and CSV exports, and any filtered search, are only served with a Google reCAPTCHA Enterprise token from a browser.
  - Civic Voice does not bypass CAPTCHAs, so the documented feed cannot be used by an automated, scheduled refresh.
- **What a browser can read without a CAPTCHA:**
  - the unfiltered lists ("Petitions open for signature", "All petitions"), page by page;
  - each petition's public detail page;
  - each petition's RSS feed.

  The lists are loaded by an internal page request (`/petitions/en/Petition/SearchAsync`) that is not documented as a data interface.
- **No licence is named.**
  - The Open Data page names no licence.
  - The Important Notices "Speaker's Permission" covers the proceedings of the House. It allows accurate reproduction not presented as official, and excludes commercial purposes or financial gain; other uses need the written authorization of the Office of the Speaker.
  - Petition text is written by the petitioners, and government responses are tabled documents.
  - The petition pages permanently publish each petitioner's name and city.
- **What Civic Voice would store and show (Phase 1):**
  - number, type, subject category and House keywords;
  - status and its dates (open, closing, presented, response tabled);
  - validated signature total and signatures by province;
  - the sponsoring Member (name, riding, caucus, House PersonId);
  - a link to the official petition page.

  It would **not** store petition text, petitioner names or locations, or government response text.

## Reliability of the public pages (tested 2026-12-11, Ottawa time)

The tests made three complete, independent reads, all within about 20 minutes:
- two read-only probes;
- the read-only check of `engine/canada-petitions-update.cjs`.

Results:
- **Complete list:** every read returned all 114 open e-petitions.
  - That is the site's own "114 results found" and its "Open for signature: 114" status count.
  - The list pages had no duplicates or gaps.
  - The two probe reads listed exactly the same petition numbers.
- **Agreement with petition pages:** every petition page agreed with the list.
  - Closing times matched in 114 of 114.
  - The sponsoring Member matched in 114 of 114, and every page gives the Member's House PersonId.
  - Signature totals were equal, or differed by at most 2 because people were signing between the two requests.
- **Province breakdown:** for 96 petitions the published breakdown adds up to less than the total (by 1 to 372). This is kept as published; it is not an error.
- **Requests:** about 126 per full check: 6 list pages, 114 petition pages, then all 6 list pages again, to confirm that the set of open petitions did not change during the run. The reads tested above made about 120 requests, before the second complete reading of the list was added. There were no errors, no retries and no CAPTCHA.
- **Limits:**
  - These tests cover a single evening.
  - The list is served by an endpoint that is not documented as a data interface and could change without notice.

For these reasons the updater checks completeness on every run and fails closed, and its schedule stays off until the House answers this request or an owner decides otherwise.

## Draft request

To: House of Commons Open Data technical support (infonet@parl.gc.ca), copy to the Clerk of Petitions (PMB-AED@parl.gc.ca) if appropriate.

> **Subject:** Automated access to the Petitions open dataset, and permitted reuse
>
> Hello,
>
> Civic Voice Canada is a civic information website and app [describe the current status accurately before sending: non-commercial today, with possible future commercial features such as advertising or paid plans]. We would like to help Canadians find House of Commons petitions that are open for signature and follow them to your website to read and sign them.
>
> We would display factual information only:
> - the petition number, type, subject category and keywords;
> - its status and dates;
> - the validated signature total and the signatures by province;
> - the sponsoring Member.
>
> Each petition would link to its official page on ourcommons.ca. We would not reproduce petition text, government responses or any petitioner's personal information, and we would state that ours is not an official version.
>
> We have three questions:
>
> 1. **Automated access.** The Petitions dataset on your Open Data page (`Search?Category=All&output=xml`) is now protected by reCAPTCHA, so a scheduled once-a-day refresh cannot download it. Is there a documented, automation-friendly way to obtain this dataset? For example, a feed URL without CAPTCHA, an API key, or a recommended alternative. If none is available, may we read the public unfiltered list of petitions open for signature and the public petition pages, once a day at a slow request rate (about 126 requests, one every 1.5 seconds), identified by a clear user agent?
> 2. **Permitted reuse.** May we display the information above, with attribution to the House of Commons of Canada? Do you require particular attribution wording?
> 3. **Future commercial use.** If Civic Voice later carries advertising or paid features, would the same reuse need the written authorization of the Office of the Speaker? If so, how should we apply?
>
> Thank you,
> [name, role, contact]

When an answer arrives:
- record it in `compliance/` (as for the other House datasets);
- update the `licence` note of `engine/lib/canada-petitions.cjs`;
- if a documented feed is offered, switch the updater to it.
