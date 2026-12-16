# Stats

Settings has two stats pages: **Publishing stats** counts the posts you publish and the words in them, and **Traffic stats** counts page views.

## Publishing stats

**Settings → Publishing stats** counts your published posts and their words one year at a time, or across all years via **All** beside the year switcher. The arrows switch years, and **Share as image** in the toolbar saves or copies a card of the selected view.

- **Calendar**: one square per day, darker on days with more posts. Hover a day for its counts.
- **Writing rhythm**: a 24-hour bar chart of when you publish in the site's time zone, with your busiest part of the day.
- **By format**: a proportional strip of titled Notes, untitled Notes, Links, and Quotes. Select any format to open the Archive filtered to that format and year.
- **Top collections, shared sites, and most quoted**: ranked lists from public and hidden-from-Latest posts, shown whenever the period has entries for them.
- **By month**: a 12-month mirror chart comparing monthly posts above the axis and words below. Hover any month for its exact counts.
- **By year**: paired post and word bars for every year since your first post. Select a year to open it.

Published replies and private posts count toward totals, the calendar, highlights, and the 24-hour rhythm; drafts and scheduled posts do not. Private and unlisted posts never appear in top collections, shared sites, or most quoted. Days, hours, months, and years follow the site's time zone.

Words include a Note's or Link's title and body, and a Quote's quoted text and body. URLs, link destinations, and a Quote's author are not counted. Chinese and Japanese characters count one word each; other text counts words between spaces and punctuation.

Publishing stats read your posts directly, so they work with page view counting turned off.

## Traffic stats

Jant records basic page views under **Settings → Traffic stats**:

- **Timeline**: hourly counts for today, or daily counts for the last 7 or 30 days. If tracking began within the selected window, the total notes the start date and the chart starts from that day.
- **Top pages**: the 10 most-viewed pages (posts, Collections, homepage, `/archive`) with relative bars; click any row to inspect its own breakdown.
- **Referrers**: the top 10 traffic sources; click any source to see which pages it sent readers to.

Only aggregate counts are stored—no cookies, no visitor profiles, and no third-party requests. Daily counts expire after 30 days, and hourly counts expire the next day. There are no lifetime totals or period-over-period comparisons.

### What counts as a view

**Page views** apply to the homepage, post pages, Collection pages, `/archive`, `/featured`, and `/subscribe`. A view is recorded once a page stays open for 5 seconds—or sooner if the reader scrolls, clicks, taps, or presses a key. The page script sends only the page path and referrer.

Not counted: feeds, `/search`, visits while signed in, readers with JavaScript disabled, and most crawlers, link previews, prefetches, or headless browsers.

**In-list post reads** also count toward a post's total (on the homepage, Collections, `/featured`, and `/archive` list view) when the post is read in full without opening its permalink:

- Every part of the post enters the viewport with nothing left collapsed
- Every item in a horizontal media strip is scrolled into view
- The post stays on screen long enough to read its text

Titled posts show only an excerpt in lists, so they only count when opened on their own page.

**Threads** count as a single post under the root post: opening any post in the Thread or reading the full Thread in a list counts once per page load. Threads folded in a list only count when opened. Opening the homepage and reading three untitled Notes in full counts as four views (one for the homepage, three for the Notes).

Paginated homepage views and filtered `/archive` views count toward the homepage and `/archive`, respectively. Changing a post or Collection's URL preserves its counts.

### Referrers

Traffic sources are normalized as follows:

- **Websites**: reduced to domain, with common aliases merged (`old.reddit.com`, `redd.it`, and the Reddit app → `reddit.com`; `t.co` → `x.com`; `google.co.uk` → `google.com`).
- **Campaign tags**: `utm_source` or `ref` takes priority over the HTTP referrer (`?utm_source=newsletter` → `newsletter`, `?utm_source=twitter` → `x.com`, ChatGPT links → `chatgpt.com`).
- **Android apps**: mapped to their site domain when recognized, or shown by package name (`com.example.app`).
- **Internal**: navigation between pages on your own site.
- **Direct**: visits with neither a tag nor an HTTP referrer (typed URLs, bookmarks, and untagged links from apps, email, or RSS readers).
- **Other**: all remaining sources beyond the top 10 (not expandable).

### Turning traffic stats off

Uncheck **Count page views** at the bottom of **Settings → Traffic stats**. Counting stops immediately and all stored counts are deleted. Controlled by `STATS_ENABLED` (see [Configuration](configuration.md#settings-page-options)).

### Limits

On Cloudflare, counting stops at 20,000 views per day and resumes the next day. Adjust with `STATS_DAILY_LIMIT` (`0` disables the cap, which is the default on Docker). See [Configuration](configuration.md#stats-optional).

Traffic stats are not included in [site exports](export-and-import.md) and do not migrate between sites.

## What's next

- [Code injection](code-injection.md): add an external analytics script if you need unique visitors, geography, or device metrics
- [Configuration](configuration.md): full list of settings
