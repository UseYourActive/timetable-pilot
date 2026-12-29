---
date: 2026-12-26
---
# The login limit could be bypassed ([#149](https://github.com/UseYourActive/timetable-pilot/pull/149), found in review)

The proxy kept the `X-Forwarded-For` header of the browser, and the service trusted its first entry. A new invented address per request made the limit useless.
**Rule:** the outer proxy overwrites this header, and a service trusts it only from that proxy.
