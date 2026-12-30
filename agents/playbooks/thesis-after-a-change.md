# Playbook: the thesis after a change of the code

Open this when your PR changes code or behaviour and also touches `thesis/`. The thesis reviewer then
looks for every statement that your change made false, also in files you did not open. The rules for
the text are in `thesis/rules.md`.

## Steps
1. Write down, before you search, what was true before your change and is not any more: "only the solver
   writes the event", "score 0 hard means feasible", "the client needs three actions".
2. Search the whole of `thesis/` for the subject of each sentence: the Bulgarian word stem **and** the
   names in the code (first command). Keep `-i`, or a word that starts a sentence is missed („Събитието“).
   **Search for the neighbours of what you add, too:** the thesis cannot name the new thing yet, so its own
   name finds nothing. New class: its siblings in the package; new cause, operation or JSON column: the
   existing ones; new dependency between components: the class you now use; moved call: the old method.
3. Read each hit as a sentence and correct the false ones. Look above all for „само“, „всеки“, „винаги“,
   for lists of causes or steps, for numbers, and for the records and messages in the `.puml` files.
4. List the sections whose `sources` name a file you changed (second command) and open those that explain
   the behaviour, also when the search found nothing there.
5. New column, state, setting or cause: a generated table is not enough, add the sentence that says what it is for.
6. A listing with `include=` copies the code: read what it prints now and the text around it.
7. A requirement is met better or worse: change `thesis/test-cases.json`, generate chapter 5 again, and
   correct 5.4, 5.5, `thesis/chapters/6-conclusion.md` and `thesis/presentation/`.
8. Is something only in the API? Say that the client has no view for it yet. Does your PR add that view?
   Then remove the old „Клиентът още няма изглед…“ (third command).
9. Read your own new sentences against the code once more. For each „само“, „всеки“, „винаги“, „запазва“, „не се“
   look for the branch or test in which it is false, and say what the sentence next to it says about the same thing.

## Commands
```bash
# 1. The subject, in Bulgarian and as named in the code (here: what causes the export event)
grep -rniE "събити|planning-finished" thesis --include=*.md --include=*.puml --include=*.json
# 2. The sections that describe a changed file
grep -lE "^sources:.*TimetableStore\.java" thesis/chapters/*.md
# 3. What the text says is not built yet
grep -rnE "още (няма|не) " thesis/chapters thesis/presentation --include=*.md
# Generated parts, only those your change touches
node tools/thesis/schema.mjs --write        # a migration: tables and diagrams of 4.1
node tools/thesis/results.mjs --write       # thesis/test-cases.json: tables and charts of chapter 5
node tools/thesis/slides.mjs                # thesis/presentation/slides.md: the file of the slides
node tools/thesis/diagrams.mjs              # a changed .puml: SVG and PNG; look at the picture
```

## Example
PR #752 made a move by hand write the export event. It corrected 3.2 and 4.2 and was rejected for three
other places that the first command finds: `thesis/chapters/4.1-physical-model.md` (whose request number the
event keeps), `thesis/chapters/3.6-data-model.md` (why there is an event) and the state diagram
`thesis/diagrams/3.4-state-timetable.puml`. PR #797 added a third cause and missed 3.6 again.

PR #898 added `LessonCancellationsResource`: only a search for its sibling `StudentsResource` finds the list of
resources in `thesis/chapters/4.2-modules.md` that was now incomplete.

## Known mistakes
- Correcting only the section that names the changed class.
- Changing the generated table of 4.1 and not the text above it (#381, #436, #695).
- A correction that says too much: „разпис, спрян по-рано, не се показва като допустим“ is false for a run that
  had placed every class (#689).
- A changed score of the benchmark: see `docs/lessons/thesis/528-a-change-of-a-rule-made-a-stored-test-case.md`.

## Check
`node tools/workspace/check.mjs` tests the listings, the schema, the range of migrations and the
numbers of operations and of Timefold files. No check reads the prose: name in the PR summary the words you searched for and the places you corrected.
