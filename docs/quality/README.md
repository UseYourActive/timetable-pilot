# Quality targets

One record per target: MADR with a measurable scenario.

Checked on the running system by the alert rules (`monitoring/prometheus/rules/timetable.rules.yml`, #317):
`SlowAnswers` fires above the 2 s of Q005, `PlanningTooLong` above 70 minutes: the 3600 s the contract allows a run, plus reserve.
The other limits and the instruction of every alert are in [`docs/operations/alerts.md`](../operations/alerts.md).

Measured under load by `node tools/load/load.mjs` (#320, [Q008](Q008-load.md)): k6 scenarios against the local
containers, with requests per second, answer times, errors and the first bottleneck from Prometheus in each report.

| No. | Title | Status |
| --- | --- | --- |
| Q001 | [Solver quality](Q001-solver-quality.md) | accepted |
| Q002 | [Explainability](Q002-explainability.md) | accepted |
| Q003 | [Extensibility of rules and exporters](Q003-extensibility.md) | accepted |
| Q004 | [Access control](Q004-access-control.md) | accepted |
| Q005 | [Timetable view speed](Q005-ui-speed.md) | accepted |
| Q006 | [Exam solver quality](Q006-exam-solver-quality.md) | accepted |
| Q007 | [Own SonarQube quality gate and rules](Q007-sonarqube-rules.md) | accepted |
| Q008 | [Many visitors at the same time](Q008-load.md) | accepted |
| Q009 | [Design check of the rendered pages](Q009-design-detector.md) | accepted, `low-contrast`, `tiny-text`, `nested-cards` and `line-length` block |
