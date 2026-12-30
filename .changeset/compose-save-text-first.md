---
"@jant/core": patch
---

Text is no longer lost when you leave before a post's images finish uploading. The text is now saved first and the files follow. A new post or Thread waits as a draft until every file is up, so readers never see it without them. An edit to a published post shows its new text at once.

- The browser keeps its backup of unsaved work until the server has it or you discard it, including each file that finished uploading. Before, a restored backup could be deleted about a second after it came back.
- Closing the composer on restored work that was never saved now asks first, and so does leaving the page during an upload or save.
- The progress message shows a percentage, then "Publishing..." or "Saving...", and a check mark only once the post is saved.
