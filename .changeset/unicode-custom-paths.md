---
"@jant/core": minor
---

Custom URLs can use any language, so a site that moves to Jant can keep addresses such as `/posts/你好，世界`. They can also contain `_` and `~`, and the API saves uppercase letters as lowercase instead of refusing them. The same rule applies to a post's `path` in the API and to addresses in a site import. Type the path as it reads or paste it percent-encoded. Slugs are unchanged.
