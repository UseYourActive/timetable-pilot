# Playbook: a client page

Open this when a ticket adds or changes a page or a component of the web client in `frontend/`.
Stack decision: [ADR 0004](../../docs/decisions/0004-frontend-stack.md); speed target:
[Q005](../../docs/quality/Q005-ui-speed.md).
How a page looks (colours, type, spacing, tables, buttons, forms, messages, states, phone) is in
the design guide [`docs/design.md`](../../docs/design.md); its values are the theme in
`frontend/src/theme.ts`. Never write a colour, a font size or a pixel distance in a page.

## Steps
1. Check that the server has every call the page needs in
   `timetable-api/src/main/openapi/openapi.yaml`. A missing one is the REST endpoint playbook
   (`agents/playbooks/rest-endpoint.md`) first; never call a URL that the contract does not have.
2. Regenerate the client (`npm run gen`) so `frontend/src/api/schema.d.ts` matches the contract.
3. Call the server only through `api` and `unwrap` in `frontend/src/api/client.ts`:
   `unwrap(await api.GET('/api/...', { params: { path: { ... }, query: { ... } } }))`. Paths and
   bodies are typed from the contract; a typo fails the type check.
4. A page lives in `frontend/src/pages/` and is a tab in `frontend/src/App.tsx` (the `Page` type, a
   `Tab` and the branch that renders it). It is rendered inside the `<main>` of `App.tsx` and never adds
   its own: every page has exactly one main landmark (#813). A part that is used twice or has its own
   behaviour goes into `frontend/src/components/` with a test next to it.
5. Every state the user can meet: loading (`LinearProgress` or a disabled button), empty (a sentence
   that says what to do next), error (`Alert severity="error"` with the server's `detail`), success.
6. All text is in Bulgarian and uses the terms of the official timetable (разпис, поток, група,
   подгрупа, лекция, упражнение). Every input has a `label`; everything works with Tab and Enter.
7. Large data: a list of sheets or classes renders in pages (see `PAGE` in
   `frontend/src/pages/TimetablesPage.tsx`) and does not recompute on every key press.
8. Tests with Vitest and Testing Library, next to the file (`ViolationsList.test.tsx`): what the
   user sees for each state, found by text or role, not by class names.

## Commands
```bash
cd frontend
npm run -s gen                          # client types from the contract
npx tsc --noEmit -p tsconfig.json       # type check
npm run lint                            # ESLint: typed TypeScript, React hooks, accessibility; no warnings
npx vitest related --run <changed files, from frontend>   # their tests
npx vitest run                          # all client tests
```
To see the page in a browser, the setup can also start the client dev server on port 5173:
`node tools/workspace/setup.mjs --frontend` (it proxies `/api` to the server on 8095).

## Example
The list of broken rules after a run:
`frontend/src/components/ViolationsList.tsx`, tested in
`frontend/src/components/ViolationsList.test.tsx`:
```tsx
render(<ViolationsList violations={[]} />);
expect(screen.getByText('Няма нарушени правила.')).toBeInTheDocument();
```
Its three tests cover the three states the user can see: hard rules broken, only soft rules
broken, nothing broken. The settings tab shows the smallest page with a call:
`frontend/src/pages/SettingsPage.tsx` (`api.GET('/api/settings')`, then `api.PUT` with the body).

## Known mistakes
- `fetch('/api/...')` by hand or a hand-written type for a server object: the client drifts from
  the contract. Use `api` and the types exported from `frontend/src/api/client.ts`.
- Editing `frontend/src/api/schema.d.ts` by hand: `npm run gen` overwrites it in CI.
- No loading or error state, or the empty message while the list still loads or after it failed ("Първо
  импортирайте…" although a session exists, #218): keep "not loaded yet" apart from "empty".
- A button that stays enabled while its call runs: a second click sends a second request (#218). Disable
  it and show the spinner of D6.4.
- `void promise` without `catch` in `useEffect`: the error disappears. Catch it and show it.
- Rendering all sheets of a large run at once: the page freezes (fixed in `da5af7a`); render in
  pages.
- Tests that query by CSS class or test ids for text the user reads; the Bulgarian text is the
  contract with the user.
- English text in the interface, or a date in ISO form where the user reads it: use the helpers in
  `frontend/src/lib/format.ts`.
- A hook that reads a value missing from its dependency list (rule exhaustive-deps of React hooks), or a
  button or `IconButton` without text or `aria-label` (rule control-has-associated-label of jsx-a11y):
  `npm run lint` fails. When an effect should run only on some fields of an object that is new on
  every poll, put those fields into constants and list them (`runId`, `runStatus` in
  `frontend/src/pages/GeneratePage.tsx`). A rule is switched off only in
  `frontend/eslint.config.js`, with its reason; only generated files are left out.
- An effect that begins by resetting state, such as `setSheets(undefined)` before the call (rule
  set-state-in-effect of React hooks): React draws the page twice, and late answers and endless progress
  bars hide there (#519). `npm run lint` fails. Use one of these instead:
  - Keep the answer with its key: the effect stores `{ key, answer }`, and the page shows it only while its
    key is the present one, else it is loading (`frontend/src/components/ChangeSummary.tsx`; with an object
    per request `frontend/src/pages/SearchPage.tsx`; for the details of a run `frontend/src/lib/runDetail.ts`).
  - Adjust during render for a plain reset, always with the comparison:
    `if (shownKey !== resetKey) { setShownKey(resetKey); setVisible(ROWS); }` (`frontend/src/components/ShowMore.tsx`).
  - Return the data and set it in `then`: a function in `useCallback` that an effect calls sets state only in
    `.then(...)` and `.catch(...)`; in an async function the rule reports it even after an `await`
    (`refresh` in `frontend/src/App.tsx` and `frontend/src/pages/ExamsPage.tsx`).
  - Reset in the button, load in the effect: the state starts as `'loading'`, the button sets it again, and the
    effect only reads (`frontend/src/pages/AvailabilityPage.tsx`, `frontend/src/components/NonTeachingDays.tsx`).

## Check
Compare the page with the checks of [`docs/design.md`](../../docs/design.md); an exception names
its rule in a comment. `node tools/workspace/check.mjs` runs the type check, the linter and `vitest related` for the changed files.
For a visible change, open the page with `node tools/workspace/setup.mjs --frontend` and look at
each state once. On the PR the comment of the design scan (Q009) lists what the detector measured.
A red `design` check names the rule (`low-contrast`, `tiny-text`, `nested-cards` and
`line-length` block): repair the page, or argue a new verdict or an excuse in
[Q009](../../docs/quality/Q009-design-detector.md).
