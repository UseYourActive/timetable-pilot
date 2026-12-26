## The whole picture
The signed annotation does not only list features. It also says how the system is built: a client, an authentication service, a server with a separate solver, an export service and a database, each in its own container; every planning rule as a component of its own; and exporters that react to a "planning finished" event. The first version was one application that did everything. This epic moved it to the promised structure, and it describes the result.

## Goal
The system is built as the signed annotation says, and its architecture is described so that a reader understands it without reading the code.

## Who benefits
- The examiners, who compare the system with the annotation.
- Developers and agents, who add a rule or an export format without changing existing classes.
- The author: chapters 3.2, 3.3 and 3.4 of the thesis use these descriptions.

## What it contains
- **Data access** through Panache, as the annotation names it: #15, #16.
- **One class per rule**, with level and weight in the configuration (Strategy, F3): #17.
- **The planning-finished event** and the export service that listens to it (Observer, F12): #18, #19.
- **Containers** for the whole system: #20.
- **The description** of all of this in arc42 chapters with diagrams: #22. It comes last, so that it describes what really exists.

## Already there
All building work is done: modules for the contract, server, rendering, export and authentication, a client, and one Compose file that starts everything. The chapters of #22 are what is left.

## Not part of it
- The annotation itself. It is fixed; the code follows it.
- A vector database. The annotation foresees it only if AI features are added.
- Running the system on a public server: that is the epic about the online version.

## Done when
- Every sentence about architecture in the annotation can be pointed to in the code.
- A new rule or export format needs no change of an existing one (Q003), shown by a test.
- The arc42 chapters and diagrams match the code and can be used in the thesis.

## Depends on and affects
The basis for all other epics. The descriptions are used by the thesis tickets #110, #111 and #113.

## Risks and open questions
- Documents become outdated when the structure changes. A pull request that changes the structure updates them too.
- Q003 is proven for rules; for exporters the proof comes with the second format (#40).

## Where to read more
- [Annotation: architecture]({main}/docs/annotation.md)
- [Architecture overview]({main}/docs/architecture/README.md)
- [ADR 0008: constraints as strategies]({main}/docs/decisions/0008-constraints-as-strategies.md)
- [ADR 0009: export service and event]({main}/docs/decisions/0009-export-service-and-event.md)
- [Q003 Extensibility]({main}/docs/quality/Q003-extensibility.md)
