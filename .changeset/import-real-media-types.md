---
"@jant/core": minor
---

Photos and videos uploaded through the API or MCP are now recognized by their contents. An MP4 or MOV sent as `application/octet-stream` plays on the page instead of showing as a file to download, and its size and length are read from the file when the request leaves them out. HEIC photos are converted to full-size JPEGs without location data when the site has Cloudflare image transformations (`IMAGE_TRANSFORM_URL`) set up; otherwise they are still stored as files. `image/heic`, `image/heif`, and `video/quicktime` are accepted as upload types. Files uploaded before this release don't change.
