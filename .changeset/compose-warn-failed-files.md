---
"@jant/core": patch
---

A post no longer goes out with a file missing and no warning. When an image or other file failed to upload, publishing now asks first: go back to retry or remove it, or publish without it. This covers new posts, replies, Threads, and edits.

- An image in the text that fails to upload stays in place, marked as unavailable, with buttons to replace or delete it. Before, it disappeared from the editor.
- If an image in the text fails after you publish, a new post is saved as a draft and an edit reopens, the same as for attached files.
