---
date: 2026-12-27
---
# A port scan that could not see Docker, and a proxy that hid every visitor (#170 review)

`nmap -Pn -p-` (a SYN scan) of the host's own address bypasses Docker's port forwarding: it found only 22 although the proxy published 80 and 443, so it would have passed with a database published too. Putting Caddy in front of the client's nginx made `$remote_addr` the proxy's address for everybody, so the failed-login limit per address became one counter that any visitor could fill.
**Rule:** scan with `nmap -sT` and assert the exact list of open ports, including the ones that must be open. A new proxy in front of another one passes the visitor's address on (`set_real_ip_from` only for the proxy's network), and a test proves one visitor cannot block another.
