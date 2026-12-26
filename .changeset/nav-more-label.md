---
"@jant/core": minor
---

The header's More menu can be renamed. In Settings → Navigation, choose Rename beside the More section; leave the field empty to go back to "More". The API reads and writes the name as `NAV_MORE_LABEL`. Site exports carry it and now use format version 5, so importing one needs this release or later.
