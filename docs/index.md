# Timetable generator

Every term a university has to give thousands of classes a day, an hour and a room. No teacher and no group may be in two places at once, rooms must be large enough, and nobody wants long gaps. This application plans them automatically for the Technical University of Varna, explains the result, and lets people correct it.

It is a master's thesis project in software engineering. The code is on [GitHub](https://github.com/UseYourActive/timetable-pilot).

## What it does

1. **Import:** staff upload the teaching load of the departments.
2. **Plan:** a solver places every class, following [rules](spec.md#planning-rules) that must hold and rules that should.
3. **Explain:** every broken rule is listed with its reason and its effect.
4. **Correct:** staff move or pin single classes and let the system plan the rest again.
5. **Publish:** a finished timetable becomes visible, and is exported.

Exam sessions go the same way, with [rules of their own](specs/exams/exam-planning.md). A timetable looks like the [official ones](reference/README.md):

![Official timetable, the model for the layout](reference/example-timetable.png)

## Where to read on

| You want to know | Read |
| --- | --- |
| what the finished system must be able to do | [What must be delivered](annotation.md) |
| how a term is planned, step by step | [How a timetable is made](process/README.md) |
| which rules are followed | [Rules for timetables](spec.md#planning-rules), [rules for exams](specs/exams/exam-planning.md) |
| how the system is built | [Architecture](architecture/README.md), [flows](architecture/flows.md), [database](architecture/database.md) |
| why it is built this way | [Decisions](decisions/README.md) |
| how good and how fast it has to be | [Quality targets](quality/README.md) |
| who writes the code | [Agents](agents/README.md) and what they [learned from mistakes](lessons.md) ([all lessons](all-lessons.md)) |
| what is finished, being built and waiting for the owner | [Project status](status.md) |
| what is not decided yet | [Open questions](open-questions.md) |
| how to start it, contribute or report a security problem | [README](https://github.com/UseYourActive/timetable-pilot/blob/main/README.md), [contributing](https://github.com/UseYourActive/timetable-pilot/blob/main/CONTRIBUTING.md), [security policy](https://github.com/UseYourActive/timetable-pilot/blob/main/SECURITY.md) |

## How far it is

The server and the web client can do all five steps, for timetables and for exam sessions: staff log in to import, plan, correct and publish, and everybody finds a published timetable by faculty number or by filters. The [project status](status.md) shows finished, current and next tickets, the milestones and what waits for the owner, refreshed every day. On GitHub, the [epics](https://github.com/UseYourActive/timetable-pilot/issues?q=is%3Aissue+label%3Aepic) describe each larger goal with everything that exists already, and the [milestones](https://github.com/UseYourActive/timetable-pilot/milestones) show the progress.
