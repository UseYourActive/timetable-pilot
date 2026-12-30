---
date: 2026-12-30
---
# A browser test pressed a key on a switch that was still being saved (#903, run 52674612354)

`teacher-commitments.spec.ts` failed once in `ui-speed` on a PR without client changes: the second Space sent no PUT. A switch shows its new state while it is saved and disabled, and Chromium names it as focused for about 10 ms more, so `toBeChecked` and `toBeFocused` both passed too early and the key was lost.
**Rule:** when a control is disabled while it is saved, wait with `toBeEnabled()` before the next key, and let the made-up server answer late (here 200 ms), so that the control really is disabled in between.
