---
"@jant/core": patch
---

A site name too long for the phone header is no longer cut off mid-character. At widths where the navigation moves into the menu, the name steps down in size to stay on one line, and a name that still does not fit at three quarters of its size wraps to two lines; the menu drawer sets it the same way. Wider, where the navigation sits beside the name, a long name ends in an ellipsis. The name inside `.site-logo` is now wrapped in `.site-logo-text`.
