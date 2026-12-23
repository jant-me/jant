---
"@jant/core": minor
---

In a feed reader, clicking a Link post's title now opens the post on your blog instead of the page it links to. The linked page's domain is the first line of the entry, and clicking it goes there; the `★` at the end is gone. Entry IDs are unchanged. Site exports write their feeds the same way.

**Upgrade notes**

- Only for programs that read a Jant feed: a Link post's `link[@rel="alternate"]` is now the permalink and `link[@rel="related"]` the external URL, the reverse of earlier releases. To read both, take the permalink from `<id>`; the other link is the external URL. [Compatibility](https://jant.me/docs/compatibility) covers feed contents until a major release, and this is a stated exception to it.
