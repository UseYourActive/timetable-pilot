# Progress #218 design pass

## Done (commits on this branch)
- Settings: loading/error/retry, ДД.ММ.ГГГГ fields, max 640 px, three cards (tests in SettingsPage.test.tsx)
- Theme: Accordion and Alert without card outline (fixed nested-cards on Import, Settings, Exams)
- Import: empty/loading/error states (App passes loaded/loadError), tables in overflowX box, numbers right; ImportPage.test.tsx
- AvailabilityGrid caption instead of fontSize; AvailabilityPage LinearProgress; ExamScheduleView days as Box sections
- size="small" duplicates removed in Generate/Import/ExamScheduleView
- tools/design/scan.mjs: DESIGN_SCREENSHOTS=<dir> saves pictures, results carry `sideways`
- Scan of 28.12.2026 against vite client (port 5173): useful rules 0 findings, no page scrolls sideways at 390 px
  (only flat-type-hierarchy, rule off). Pictures before/after in docs/design/pass-218/.
- docs/design.md list "What differs" updated.

- NonTeachingDays: dates typed as ДД.ММ.ГГГГ (toRow/toDays), empty list = Alert info; tests in NonTeachingDays.test.tsx
- GeneratePage: explanation card has LinearProgress and Bulgarian error (tests in GeneratePage.test.tsx)
- D6.1: only LessonEditor/PublicationActions have 2 contained buttons, the second in a dialog (own surface) - ok
- Q005: `npx playwright test e2e/q005-speed.spec.ts` in frontend: median 100 ms (limit 2000) on 28.12.2026
- Rescan 28.12.2026 after these: useful rules 0, no sideways; after-pictures refreshed

## Next
- Nothing left for the criteria; run check.mjs and hand in.

## How to scan
cd frontend && VITE_BACKEND_URL=http://localhost:8095 npm run dev -- --port 5173 &; npx playwright install chromium;
DESIGN_BASE_URL=http://localhost:5173 DESIGN_SESSION_TOKEN=$(cat ../.run/staff-token) DESIGN_SCREENSHOTS=/tmp/shots npm run -s design:scan
"Before" was main in a worktree (/tmp/before) on port 5174.

## Assumptions
- An Alert inside a card is a message, not a nested card: the theme removes the outline Paper gives it.
- Pictures are committed under docs/design/pass-218/ so the PR can link them.