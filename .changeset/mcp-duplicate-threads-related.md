---
"@jant/core": patch
---

MCP `tools/list` no longer lists `jant_threads_related` twice, which made MCP clients that key tools by name refuse the whole tool list.
