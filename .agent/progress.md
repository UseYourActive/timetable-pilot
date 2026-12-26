# Progress #133

## Done
- Renamed test helper `RuleUnderTest` to `RuleConstraint` (planning/control tests) and updated its three users. S2187 matched it only because the name ends in `Test`; it is a helper, not a test class.
- Lesson added in `docs/lessons.md` (Application).
- `node tools/workspace/check.mjs`: ok (format, compile, PlanningRulesTest PortedConstraintsTest TimetableConstraintProviderTest).

## Assumptions
- Renaming is the correct fix; adding dummy tests to a helper would be noise, and no rule is switched off.

## Next
- Confirm on the PR that SonarQube shows no `java:S2187` issue (the SonarQube MCP server did not connect in this run).
