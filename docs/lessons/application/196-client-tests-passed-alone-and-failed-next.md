---
date: 2026-12-27
---
# Client tests passed alone and failed next to the Maven build (2026-12-27, #196)

While the backend job ran `npm run coverage` in the background during `mvn verify` (it has since moved to the `frontend` job), two client tests failed there while the `frontend` job passed the same code: a `findByText` gave up after the default 1 s, and `getByLabelText` after a chosen option also found the closing menu, which keeps `aria-labelledby` until its transition ends.
**Rule:** client tests must not depend on the speed of the runner: `src/setupTests.ts` sets `asyncUtilTimeout` to 5 s, `vite.config.ts` sets `testTimeout` to 30 s (a whole test in AvailabilityPage once took longer than the default 5 s there), and after choosing in a select, query it with `getByRole('combobox', { name })`, not by its label.
