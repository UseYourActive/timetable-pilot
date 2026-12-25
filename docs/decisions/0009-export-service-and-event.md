---
status: accepted
date: 2026-12-25
decision-makers: Alex Orozov
---

# Export as its own container, driven by an event

## Context and Problem Statement

The annotation lists export as a module, says modules ship as separate containers, and requires the Observer pattern: exporters subscribe to a 'planning finished' event.

## Considered Options

* Export inside the backend, called from REST (today)
* Export inside the backend, observing a CDI event
* Separate export service with its own observers

## Decision Outcome

**Separate export service.** The backend writes a `planning-finished` event to an outbox table in the same transaction as the result. The export service picks it up and fires a CDI event, which the HTML and iCalendar exporters observe independently. No message broker is needed.

### Consequences

* Good: matches the annotation; a new format is one new observer; events survive restarts.
* Bad: a second service to run, and exports appear shortly after solving ends rather than instantly.
