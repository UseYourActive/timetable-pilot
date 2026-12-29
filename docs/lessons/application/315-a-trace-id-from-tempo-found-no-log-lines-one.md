---
date: 2026-12-28
---
# A trace id from Tempo found no log lines one time in sixteen (2026-12-28, #315)

The search API of Tempo returned the id `aee5f4d9…` with 31 characters: it leaves out leading zeros. The log lines in Loki carry all 32 hex characters (`0aee5f4d…`), so the exact match found nothing. Locally the id had no leading zero, and the smoke check passed.
**Rule:** a trace id taken from Tempo is padded to 32 characters with zeros before it is compared with or searched for anywhere else.
