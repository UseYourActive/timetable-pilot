# Outline

**120 pages without appendices is the minimum, not the target.** The plan adds up to 140, of which 131 are chapters, so a section that turns out shorter does not bring the thesis below it. A section that has said everything is finished, and its pages go to a section with more to show. Longer is welcome when there is more to show; only the introduction, 2.5 and the conclusion have an upper limit.

| Part | Pages | Built from | Can be written |
| --- | ---: | --- | --- |
| Title page, assignment, contents | 6 | `cover.json`, the approved assignment | at the end |
| **1 Увод** | **1.5** | `docs/annotation.md`, `docs/process` | at the end |
| **2 Анализ на проблема и избор на технологии** | **15** | | |
| 2.1 Анализ на проблема | 4 | `docs/process`, `docs/reference`, `data/umo` | now |
| 2.2 Обзор на съществуващи решения | 4 | published tools and papers | now |
| 2.3 Изводи и добри практики | 1.5 | 2.2 | now |
| 2.4 Цел и задачи | 1.5 | `docs/annotation.md` | now |
| 2.5 Сравнение и избор на технологии | 4 | `docs/decisions` | now |
| **3 Проектиране на системата** | **62** | | |
| 3.1 Изисквания | 13 | `docs/annotation.md`, `docs/quality`, `docs/spec.md` | now |
| 3.2 Архитектура | 8 | `docs/architecture` | after the services exist |
| 3.3 Логически модел и проектни решения | 6 | `docs/decisions` | after the services exist |
| 3.4 UML диаграми (14 types) | 23 | code, `docs/architecture` | structure and behaviour as they are built |
| 3.5 Диаграма на работния процес | 1.5 | `docs/process` | with 3.4 |
| 3.6 Организация на данните | 5.5 | `docs/architecture/database.md` | with 3.4 |
| 3.7 Макет на системата | 5 | `frontend/src/pages` | with 3.4 |
| **4 Реализация на системата** | **32** | | |
| 4.1 Структура на данните и физически модел | 5 | migrations | after the data model is complete |
| 4.2 Реализация на програмните модули | 11 | code | after the modules exist |
| 4.3 Основни алгоритми | 7 | planning rules, solver configuration | after the exam solver |
| 4.4 Потребителски интерфейс | 6.5 | screenshots | after the screens exist |
| 4.5 Връзка с поставените задачи | 2.5 | 2.4 and 3.1 | last in chapter 4 |
| **5 Тестове и резултати** | **19.5** | tests, `docs/quality`, measurements | after the features |
| **6 Заключение** | **1** | chapters 2 and 5 | at the end |
| Използвани източници | 3 | | grows with the text |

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

Further figures: use cases per role, a second class diagram for exams, flow charts of the main algorithms, the Chen diagram, the physical schema, screenshots, and charts of the results. Together about 35 to 45.
