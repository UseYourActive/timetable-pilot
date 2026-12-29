---
status: accepted
date: 2026-12-26
decision-makers: architect (ticket #109)
---

# UML diagrams of the thesis: PlantUML with one shared style

## Context and Problem Statement

The thesis needs all 14 diagram types of UML 2.5.1 (`thesis/rules.md`), in one look, as code, readable when printed
on A4 (at least 9 pt), Bulgarian, black on white. The documentation uses LikeC4, Mermaid and BPMN; none of them draws
all UML types.

## Considered Options

1. **PlantUML** (pinned jar 1.2026.10, Java 21 already in CI, layout Smetana so no Graphviz is needed).
2. **Mermaid**: class, sequence, state; no object, package, component, composite structure, deployment, profile,
   communication, interaction overview or timing in UML notation.
3. **draw.io / hand-drawn SVG**: every notation possible, but not code that can be diffed, and no common style
   except by discipline.

## Decision Outcome

Chosen option 1. Native in PlantUML: class, object, package, component, deployment, use case, activity, state
machine, sequence, timing. Tested alternatives (examples in `thesis/diagrams/examples/`):

| Type | Alternative |
| --- | --- |
| Composite structure | rectangle with nested parts `име: Тип [кратност]`, `portin`/`portout` and connectors |
| Profile | classes with `«stereotype»`/`«metaclass»`; the extension arrow is drawn in `#010101` and `tools/thesis/diagrams.mjs` fills its head in the SVG |
| Communication | object diagram; message numbers and a direction arrow `→` written next to the link |
| Interaction overview | activity diagram; each interaction use is a `partition ref` frame, the action inside has a white border so only its name shows. The control flow ends inside the frame, not on its edge (PlantUML limit) |

Style: `thesis/diagrams/style.iuml` (theme plain, DejaVu Sans 13 px, black on white, no shadows, square corners, visibility
printed as the UML characters `+ - # ~` instead of PlantUML icons: `classAttributeIconSize 0`).
Exception: activity, state machine and workflow diagrams set `skinparam roundCorner 20` after the include,
because UML 2.5.1 draws an action (§16.2.4) and a state (§14.2.4) as a rounded rectangle; a square box there would read as an object node or class.
`node tools/thesis/diagrams.mjs` renders all `.puml` below `thesis/diagrams` to SVG and PNG and fails when PlantUML
reports an error, when a text would print below 9 pt (font px × 0.75 × min(1, 601.6 px / width)), when a colour other
than black or white is used, when a word is not Bulgarian (UML keywords, stereotypes, acronyms, names from code
and a `' латиница:` list are allowed), when the border of a drawn rectangle cuts through a text, or when a start or
end symbol is not filled.
Start and end symbols are filled, as UML 2.5.1 draws the initial pseudostate and the final state (state machines) and
the initial and final node (activities): a filled circle, and a circle around a filled one. The theme plain draws both
hollow, so `style.iuml` fills them for all diagrams (`StateStartColor`, `ActivityStartColor` and the `circle` block of its
`<style>`); a diagram needs no style of its own. The renderer (`checkSvg`) recognises them by their radius in the SVG, 10 px for
the start symbol and 6 px for the inside of the end symbol, and names each one that is not black, also in the examples.
Required interfaces are drawn with a solid line to the socket (`A --( I`), never dashed (`..(`), as UML 2.5.1 §11.6.4.

### Consequences

- Good: one tool, one style file, diagrams diff as text; a broken diagram fails CI.
- Good: `tools/thesis/docx.mjs` embeds a PNG figure that has an SVG next to it as vector (`asvg:svgBlip`, Word 2016
  and later) with the PNG as fallback, so the figures stay sharp when printed.
- Bad: the PNG fallback of the profile diagram keeps a hollow extension head; only the SVG is correct. Readers
  that ignore the SVG show the fallback.
- Bad: Word draws the SVG text in DejaVu Sans only when that font is installed; otherwise it substitutes a font of
  similar or smaller width (Arial, Verdana), so the text stays inside its shapes.
- Bad: a diagram is limited to 650 px width at 13 px; larger ones must be split.
- Bad: PlantUML centres a port or interface label on its port, so a label can lie on the border of its classifier.
  The label is then padded with non-breaking spaces on one side (`"вход\u00a0…"`) to move it fully outside;
  the border check finds the cases that need it.
- Bad: PlantUML draws the title bar of a composite state 5 px less high when an arrow enters the state from above, so the title
  sits tight under the border. An empty first line moves it down (`state "\nSOLVED" as SOLVED`), and non-breaking
  spaces behind it move it to the left, away from an arrow (`state "\nИзгледи за всички\u00a0…" as P`, typed as the
  character U+00A0). `tools/thesis/diagrams.test.mjs` checks both diagrams that need it: `3.7-navigation` and
  `3.4-state-timetable`.
