# House of Commons petitions: data access and reuse request (draft, updated 2026-12-13)

Status: **draft, not sent.** The owner reviews and sends it; nothing here has been sent to the House. SRC-FED-019
stays **Review Required** until the House answers.

## Why this request

Civic Voice's position (SRC-FED-019, register 0.21) is that showing factual metadata for open e-petitions fits the
Speaker's Permission while Civic Voice is non-commercial. That is Civic Voice's own reading, not a permission from the
House. Three points can only be settled by the House:
- **Which terms apply.** The Speaker's Permission covers the *proceedings* of the House. An e-petition open for
  signature has not yet been presented, so it may instead be website content under the general Copyrights notice, which
  says to seek permission from the appropriate source.
- **Periodic refresh.** The documented Petitions feed is reCAPTCHA-gated, and the pages Civic Voice can read without a
  CAPTCHA are served by an endpoint that is not documented as a data interface.
- **Future commercial operation.** The Speaker's Permission excludes a commercial purpose or financial gain, without
  defining it.

## Findings (re-checked 2026-12-13)

- **Official dataset.** The House of Commons Open Data page (`https://www.ourcommons.ca/en/open-data`) lists a
  "Petitions" XML feed covering all paper and electronic petitions of the current Parliament
  (`https://petitions.ourcommons.ca/en/Petition/Search?Category=All&output=xml`).
  - **The download needs a CAPTCHA.** On 2026-12-13, one plain request returned the search page asking for a Google
    reCAPTCHA token, not XML. The CSV and XML exports and filtered searches are gated the same way. Civic Voice does not
    bypass CAPTCHAs.
  - **Missing fields.** Its documented fields do not include the House's subject category and keywords, or the
    sponsor's PersonId.
  - **Extra personal information.** It includes petitioners' names.
- **What a browser can read without a CAPTCHA:**
  - the unfiltered list of petitions open for signature, page by page, through the request the public page makes
    (`/petitions/en/Petition/SearchAsync`), which is not documented as a data interface;
  - each petition's public page.
- **No licence is named** for the feed. The Important Notices contain the Speaker's Permission (accurate reproduction,
  not presented as official, not for a commercial purpose or financial gain; other uses need the written authorization
  of the Office of the Speaker) and a general Copyrights notice.
- **What Civic Voice stores and shows** (e-petitions open for signature only):
  - the petition number, the House's subject category and keywords;
  - the opening and closing times;
  - the validated signature total and the signatures by province or territory, as published;
  - the sponsoring Member: name, riding, caucus, province and House PersonId;
  - a link to the official petition page, where people read and sign.

  It does **not** store or show petition text, petitioners' names or places, supporters or government responses.
- **How it is presented:**
  - each card is labelled "House of Commons e-petition";
  - the page states that Civic Voice does not host, collect signatures for or endorse petitions, and that petitions are
    signed only on ourcommons.ca;
  - it shows the date the data was last verified and that it is not an official version;
  - a petition whose closing time has passed is shown as "Closed for signature" and links to its official page.
- **Current status of Civic Voice.** It is non-commercial: no advertising, paid features or sponsorship (checked
  2026-12-13).

## Reliability of the public pages

- **2026-12-11** (Ottawa time): three complete, independent reads within about 20 minutes.
  - Each returned all 114 open e-petitions, matching the site's own count, with no duplicates or gaps.
  - Every petition page agreed with the list. Signature totals differed by at most 2, because people were signing
    between the requests.
- **2026-12-13:** one read-only check.
  - It found 112 open e-petitions; the list was read twice, with the same petition numbers both times.
  - Every petition page agreed with the list.
  - 124 requests, one every 1.5 seconds, with no errors and no CAPTCHA.
- **Limits:** these are two days of testing, and the list endpoint could change without notice.

The updater checks completeness on every run and writes nothing if a check fails. Automatic refresh stays off until
the House answers this request.

## Draft request

To: House of Commons Open Data technical support (infonet@parl.gc.ca). Copy to the Clerk of Petitions
(PMB-AED@parl.gc.ca) if appropriate.

> **Subject:** Permission to display e-petition information, and periodic access to it
>
> Hello,
>
> Civic Voice Canada is a free, non-commercial civic information website [confirm before sending: who operates it,
> and that there is no advertising, paid feature or sponsorship]. We would like to help Canadians find House of
> Commons e-petitions that are open for signature, and send them to your website to read and sign them.
>
> For each e-petition open for signature, we would show only factual information:
> - the petition number, and the subject category and keywords assigned by the House;
> - its opening and closing times;
> - the validated signature total, and the signatures by province or territory as you publish them;
> - the sponsoring Member's name, riding and caucus.
>
> Each petition would be labelled "House of Commons e-petition" and link to its official page on ourcommons.ca. We
> would show the date the information was last checked, and mark a petition as closed once its closing time has
> passed. We would not reproduce petition text, government responses or any petitioner's personal information. We
> would state that Civic Voice does not host, collect signatures for or endorse petitions, and that ours is not an
> official version.
>
> We have four questions:
>
> 1. **Permission to display.** May we display the information above for e-petitions open for signature, with
>    attribution to the House of Commons of Canada? Does the Speaker's Permission in your Important Notices cover this
>    use, or is a separate permission needed? Do you require particular attribution wording?
> 2. **An approved method for daily updates.** Signature counts and the list of open petitions change daily, so we
>    would like to update this information automatically, at most once a day. Does the House offer an approved
>    machine-readable dataset, API or other method suitable for daily automated updates? For example, a feed URL
>    without a CAPTCHA, or an access key. If so, where is it documented, and are there conditions of use? The Petitions
>    dataset on your Open Data page (`Search?Category=All&output=xml`) is now protected by reCAPTCHA, so a scheduled
>    update cannot download it, and we do not bypass CAPTCHAs.
> 3. **Automated access to the public pages.** If no such method is available, may we read the public list of
>    petitions open for signature and each petition's public page, at most once a day? That is about 125 requests, one
>    every 1.5 seconds, identified by a clear user agent.
> 4. **Future commercial operation.** If Civic Voice later carried advertising, paid features or sponsorship, or was
>    operated by a for-profit organization, would the same display need the written authorization of the Office of
>    the Speaker? If so, how should we apply?
>
> Thank you,
> [name, role, contact]

When an answer arrives:
- record it in SRC-FED-019 and in `compliance/` (as for the other House datasets);
- update the `licence` note in `engine/lib/canada-petitions.cjs`;
- if a documented feed is offered, switch the updater to it;
- only then consider enabling the daily refresh (`CA_PETITIONS_AUTO_UPDATE_ENABLED`), with separate approval.
