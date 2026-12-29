---
date: 2026-12-28
---
# An effect on mount took back the first click (#331, run 52321560554)

`useShowMore` set the number of rows back in an effect on its key. The effect also ran after the first drawing, so on a busy runner a click on „Покажи още“ came before it and was lost: `ImportPage.test.tsx` failed once, and a quick user would have lost the click too.
**Rule:** state that starts again with a new key is compared and set while rendering (`ShowMore.tsx`), not in an effect. When a test fails only now and then, look for the race in the component before you change the test; a click in a `useLayoutEffect` repeats it every time (`ShowMore.test.tsx`).
