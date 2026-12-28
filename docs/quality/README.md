# Quality targets

One record per target: MADR with a measurable scenario.

Checked on the running system by the alert rules (`monitoring/prometheus/rules/timetable.rules.yml`, #317):
`SlowAnswers` fires above the 2 s of Q005, `PlanningTooLong` above twice the 300 s whole-university run of Q001.
The other limits and the instruction of every alert are in [`docs/operations/alerts.md`](../operations/alerts.md).

| No. | Title | Status |
| --- | --- | --- |
| Q001 | [Solver quality](Q001-solver-quality.md) | accepted |
| Q002 | [Explainability](Q002-explainability.md) | accepted |
| Q003 | [Extensibility of rules and exporters](Q003-extensibility.md) | accepted |
| Q004 | [Access control](Q004-access-control.md) | accepted |
| Q005 | [Timetable view speed](Q005-ui-speed.md) | accepted |
| Q006 | [Exam solver quality](Q006-exam-solver-quality.md) | accepted |
| Q007 | [Own SonarQube quality gate and rules](Q007-sonarqube-rules.md) | accepted |
| Q008 | [Design check of the rendered pages](Q008-design-detector.md) | accepted (hint only) |
