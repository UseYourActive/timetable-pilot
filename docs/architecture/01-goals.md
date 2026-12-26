# 1. Goals

The system plans the weekly timetables and the exam schedules of TU Varna from the data the university already has
(the perfokarta export, `data/ai-sit.json`), and explains every result. What it must deliver is fixed by the signed
[annotation](../annotation.md); the features F1–F15 are listed there.

## Main tasks

| Task | Features |
| --- | --- |
| Import the perfokarta and turn it into weekly classes | F1, F4, F5 |
| Plan a timetable or an exam schedule with configurable rules | F1, F3, F6–F9 |
| Edit by hand, pin and re-plan | F2 |
| Explain which rules are broken and what they cost | F15 |
| Show, filter and search published timetables | F10, F11 |
| Export to HTML and to calendars | F12 |
| Log in with roles; published timetables are public | F14 |

## Quality goals

Each goal is a quality record (QDR) with a number that a test checks.

| Priority | Goal | Record |
| --- | --- | --- |
| 1 | No hard rule is broken on the sample data | [Q001](../quality/Q001-solver-quality.md), [Q006](../quality/Q006-exam-solver-quality.md) |
| 2 | Every penalty can be traced to a rule and a class | [Q002](../quality/Q002-explainability.md) |
| 3 | A new rule or export format changes no existing class | [Q003](../quality/Q003-extensibility.md) |
| 4 | Only staff and admins change data | [Q004](../quality/Q004-access-control.md) |
| 5 | The timetable page stays fast | [Q005](../quality/Q005-ui-speed.md) |

## Stakeholders

| Who | Expects |
| --- | --- |
| Staff of the study department | Plans quickly, corrects by hand, publishes |
| Administrator | Manages roles and settings |
| Students and teachers | Find their own timetable without logging in |
| Examiners of the thesis | Can point every sentence of the annotation to the code |
