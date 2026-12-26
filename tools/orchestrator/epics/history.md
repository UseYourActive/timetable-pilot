## The whole picture
The application was not started with tickets. Its first version was built on 13 December 2026 in twelve steps, and only afterwards the repository moved to GitHub with tickets, reviews and automatic checks. These twelve tickets are the record of that time, written afterwards from the commits. They explain where the rules, the data and the basic structure come from, on which every later epic builds. Whoever wonders why something is the way it is finds the first answer here.

## Goal
The way from an empty repository to a first version that makes a timetable for the whole university can be followed step by step.

## Who benefits
- **The reader of the thesis**, who sees how the solution developed and which decisions were corrected by real data.
- **Everybody who changes the application**, because the reasons behind the rules are kept.

## What it contains
1. **The base:** project and rules (#2), server with API contract and the rules R1-R13 (#3), test levels and the coverage gate (#4), web client (#5), local environment and the first decisions (#6).
2. **Learning from real timetables:** the analysis of 298 official timetables (#7) and the rules corrected after it, such as class length, final year and alternate weeks (#8).
3. **The whole university:** substitutes for single absences and one dataset of all faculties (#10), the first teaching day as a setting (#11).
4. **Making it usable at that size:** a timetable page that no longer froze (#12), faster solving (#13), and R7 and R8 as preferences instead of strict rules (#14).

## Already there
Everything in this epic is finished. The result was a timetable for the sample without broken strict rules, and one for the whole university with every class placed and 51 points of broken strict rules left, 30 of them from the daily limit R6.

## Not part of it
- Everything built with tickets from the start; it is in the other epics.
- Better timetables for the whole university, which continue in the epic about measured quality.

## Done when
All twelve steps are recorded with their commits. This is the case.

## Depends on and affects
It depends on nothing. All other epics build on it.

## Risks and open questions
- The tickets were written afterwards, so they show the results and not every attempt. Some details changed later, such as the Java version (ADR 0006).

## Where to read more
- [Assumptions and answers from that time]({main}/docs/history/pilot-progress.md)
- [Decisions]({main}/docs/decisions)
- [Planning rules]({main}/docs/spec.md)
