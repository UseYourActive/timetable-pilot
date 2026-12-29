---
date: 2026-12-27
---
# A test asserted the order of a `Set` (2026-12-27, [#47](https://github.com/UseYourActive/timetable-pilot/issues/47), [#183](https://github.com/UseYourActive/timetable-pilot/issues/183), [#248](https://github.com/UseYourActive/timetable-pilot/pull/248))

`SettingsStoreTest` checked `PartTimePeriod.holidays()` with `containsExactly`, but the record copies it with `Set.copyOf`, whose iteration order changes from JVM to JVM. Main passed and a branch with the same code failed (seen on #170); main itself also passed once and failed once.
**Rule:** assert a `Set` with `containsExactlyInAnyOrder` (or `isEqualTo(Set.of(...))`); use `containsExactly` only for lists or sorted sets whose order is part of the rule. When order matters, return a `List` or `SortedSet` instead.
