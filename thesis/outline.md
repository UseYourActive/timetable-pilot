# Outline

**120 pages without appendices is the minimum, not the target.** The plan adds up to 159.5, of which 150.5 are chapters, so a section that turns out shorter does not bring the thesis below it. A section that has said everything is finished, and its pages go to a section with more to show. Longer is welcome when there is more to show; only the introduction, 2.5 and the conclusion have an upper limit.

| Part | Pages | Figures | Built from | Can be written |
| --- | ---: | ---: | --- | --- |
| Title page, assignment, contents | 6 | | `cover.json`, the approved assignment | at the end |
| **1 Увод** | **1.5** | **0** | `docs/annotation.md`, `docs/process` | at the end |
| **2 Анализ на проблема и избор на технологии** | **18** | **10** | | |
| 2.1 Анализ на проблема | 7 | 4 | `docs/process`, `docs/reference`, `data/umo` | now |
| 2.2 Обзор на съществуващи решения | 4 | 3 | published tools and papers | now |
| 2.3 Изводи и добри практики | 1.5 | 0 | 2.2 | now |
| 2.4 Цел и задачи | 1.5 | 1 | `docs/annotation.md` | now |
| 2.5 Сравнение и избор на технологии | 4 | 2 | `docs/decisions` | now |
| **3 Проектиране на системата** | **72.5** | **40** | | |
| 3.1 Изисквания | 20 | 5 | `docs/annotation.md`, `docs/quality`, `docs/spec.md` | now |
| 3.2 Архитектура | 8 | 4 | `docs/architecture` | after the services exist |
| 3.3 Логически модел и проектни решения | 6 | 3 | `docs/decisions` | after the services exist |
| 3.4 UML диаграми (14 types) | 26.5 | 17 | code, `docs/architecture` | structure and behaviour as they are built |
| 3.4.1 Диаграма на класовете | 5 | 2 | code, `docs/architecture` | with 3.4 |
| 3.4.2 Диаграма на обектите | 1.5 | 1 | code, `docs/architecture` | with 3.4 |
| 3.4.3 Диаграма на компонентите | 2 | 2 | code, `docs/architecture` | with 3.4 |
| 3.4.4 Диаграма на съставната структура | 1.5 | 1 | code, `docs/architecture` | with 3.4 |
| 3.4.5 Диаграма на пакетите | 2.5 | 1 | code, `docs/architecture` | with 3.4 |
| 3.4.6 Диаграма на разполагането | 2 | 1 | code, `docs/architecture` | with 3.4 |
| 3.4.7 Диаграма на профилите | 1.5 | 1 | code, `docs/architecture` | with 3.4 |
| 3.4.8 Диаграма на случаите на употреба | 1.5 | 1 | code, `docs/architecture` | with 3.4 |
| 3.4.9 Диаграма на дейностите | 1.5 | 1 | code, `docs/architecture` | with 3.4 |
| 3.4.10 Диаграма на състоянията | 1.5 | 1 | code, `docs/architecture` | with 3.4 |
| 3.4.11 Диаграма на последователностите | 2 | 2 | code, `docs/architecture` | with 3.4 |
| 3.4.12 Диаграма на комуникацията | 1.5 | 1 | code, `docs/architecture` | with 3.4 |
| 3.4.13 Обзорна диаграма на взаимодействията | 1.5 | 1 | code, `docs/architecture` | with 3.4 |
| 3.4.14 Времева диаграма | 1 | 1 | code, `docs/architecture` | with 3.4 |
| 3.5 Диаграма на работния процес | 1.5 | 2 | `docs/process` | with 3.4 |
| 3.6 Организация на данните | 5.5 | 4 | `docs/architecture/database.md` | with 3.4 |
| 3.7 Макет на системата | 5 | 5 | `frontend/src/pages` | with 3.4 |
| **4 Реализация на системата** | **38** | **19** | | |
| 4.1 Структура на данните и физически модел | 9 | 2 | migrations | after the data model is complete |
| 4.2 Реализация на програмните модули | 11 | 3 | code | after the modules exist |
| 4.3 Основни алгоритми | 9 | 4 | planning rules, solver configuration | after the exam solver |
| 4.4 Потребителски интерфейс | 6.5 | 10 | screenshots | after the screens exist |
| 4.5 Връзка с поставените задачи | 2.5 | 0 | 2.4 and 3.1 | last in chapter 4 |
| **5 Тестове и резултати** | **19.5** | **8** | tests, `docs/quality`, measurements | after the features |
| **6 Заключение** | **1** | **0** | chapters 2 and 5 | at the end |
| Използвани източници | 3 | | | grows with the text |

**Figures** is the least number of diagrams, charts and pictures per part, together 77. The check names a written part that has fewer.

Appendices do not count: А source code (at most 30 pages); Б manual and В additional material, if the supervisor wants them (T3). Appendices Г and Д of the template are instructions and are left out.

## UML diagrams

| Type | Shows |
| --- | --- |
| Класове | planning model: lesson, room, timeslot, rules |
| Обекти | one planned day of a real group |
| Компоненти | client, server, authentication, export, storage |
| Съставна структура | inside of the solver component |
| Пакети | layers boundary, control, entity per component |
| Разполагане | containers and their connections |
| Профили | stereotypes of the project, such as planning entity and rule |
| Случаи на употреба | administrator, staff, visitor |
| Дейности | from import to a published timetable |
| Състояния | life of a timetable: running, draft, published, cancelled |
| Последователности | generating a timetable |
| Комуникация | the same scenario as an exchange of messages |
| Обзор на взаимодействията | an exam session from data to calendar |
| Времева | a planning run with its time limit and the status the client sees |

## Other figures

| Part | Shows |
| --- | --- |
| 2.1 | an official timetable and an official exam schedule as published; today's process; charts of the real data, such as classes per day and hour |
| 2.2 | screens of the compared systems, each with its source, where their licence or the right to quote allows it; otherwise an own drawing |
| 2.4, 2.5 | the goal broken down into tasks; the technologies in their layers; the measured comparison behind a choice |
| 3.1 | all use cases, then one diagram per role; how requirements and features are connected |
| 3.2, 3.3 | context, containers, components, deployment; the patterns Strategy and Observer in this system |
| 3.6, 3.7 | Chen diagram, split by topic; a mockup per main screen and how the screens lead to each other |
| 4.1-4.3 | physical schema, structure of the modules, flow charts of the main algorithms, how the score improves during a run |
| 4.4 | every main screen with real sample data, for each role, and a generated timetable as HTML and in a calendar |
| 5 | charts from stored measurements: broken rules per rule, official against generated, coverage and mutation score, speed; the score over time of one run is in 4.3 (`4.3-score-run`) and is not repeated |
