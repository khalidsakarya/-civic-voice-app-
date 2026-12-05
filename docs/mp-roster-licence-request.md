# House of Commons roster: reuse terms (findings 2026-12-03) and clarification request

## Findings
- **Dataset:** "Current Members" on the House of Commons Open Data page (`https://www.ourcommons.ca/en/open-data`), served as `https://www.ourcommons.ca/members/en/search/xml` and `.../csv`.
- **Open Data page:** lists the dataset among the House's open datasets and defines open data as structured data that is "freely shared, used and built on without restrictions". It names no licence (no Open Government Licence or similar) and gives no attribution wording.
- **Important Notices, "Copyrights":** the website's content is covered by the Copyright Act; permission to reproduce or otherwise use it "may be sought from the appropriate source".
- **Important Notices, "Speaker's Permission":** covers the *proceedings* of the House and its committees. Reproduction is permitted if accurate and not presented as official; it excludes commercial use or financial gain; other uses need written authorization from the Office of the Speaker.
- **Assessment:**
  - The roster is factual (names, ridings, provinces, caucuses, start dates), which carries low copyright risk.
  - The site's general copyright notice and the open-data definition point in different directions, and no licence is named. A short written confirmation is advisable before public launch.
  - Official portraits are not used in v1 (decision of 2026-12-03); each MP links to the official member page instead.
- **What Civic Voice will do with the data:** store the fields listed above, unchanged, with a link to each official member page and a "not an official version" note. No photographs, contact details or biographies. [Confirm before sending: no advertising or paid features.]

## Draft request (to the House of Commons, via the Open Data contact or the Office of the Speaker)

> **Subject:** Reuse of the "Current Members" open dataset by a non-commercial civic information website
>
> Hello,
>
> Civic Voice Canada is a non-commercial civic information website [confirm "non-commercial" before sending]. We would like to display the list of current Members of Parliament from your Open Data "Current Members" dataset (ourcommons.ca/members/en/search/xml). We would show each Member's name, constituency, province or territory, caucus and start date, exactly as published, with a link to the Member's official page, and a note that ours is not an official version. We would not use photographs, contact details or other content, and the site carries no advertising or paid features [confirm before sending].
>
> Could you please confirm that this reuse is permitted, and tell us whether you require a particular attribution wording (for example "Source: House of Commons of Canada")? If the use requires written authorization from the Office of the Speaker, we would be grateful to know how to apply.
>
> Thank you,
> [name, role, contact]

**Also cover the Current Ministry dataset (added 2026-12-05).** Before sending, add to the request: "We would also like to display the current ministry from your Current Ministry feed (ourcommons.ca/members/en/ministries/xml): each minister's and Secretary of State's name, province, title and the date that title started, with a link to the Member's official page." Civic Voice uses it for the Prime Minister screen's Cabinet list (`docs/ministry-roster-activation.md`); the fuller titles come from pm.gc.ca under its own non-commercial reproduction terms.

When the answer arrives, record it in `compliance/` (as for the other datasets) and update `data_source.note` in `engine/lib/mp-roster.cjs` if specific attribution is required.
