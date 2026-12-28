---
section: 'В'
title: Допълнителни материали към записката
pages: 4
sources: [docs/annotation.md, README.md, docs/open-questions.md, data/ai-sit.json, timetable-app/src/main/java/bg/tuvarna/timetable/planning/control/TimetableConstraintProvider.java, tools/thesis/docx.mjs]
---

# Допълнителни материали към записката

## Анотация на български и английски език

#### Анотация

Дипломната работа разглежда проектирането и реализацията на система за автоматично съставяне на учебни разписания в Технически университет – Варна. Днес седмичните разписи и графиците на изпитните сесии се съставят ръчно и се публикуват като таблици, които трудно се проверяват за конфликти. Системата приема натоварването на катедрите, изнесено от университетската система като файл във формат JSON. Тя разполага всяко занятие във времеви интервал и зала, като спазва правила за залите, преподавателите и студентските групи. Нивото и теглото на всяко правило се задават в конфигурационен файл, а всяко правило е отделен клас. Планирането използва библиотеката Timefold Solver с конструктивна евристика и локално търсене. За всяко нарушено правило системата показва причината и примери. Служителите могат да закрепят или преместят занятия и да планират останалите отново. Публикуваният разпис се вижда от всеки в официалния формат, а студентът го намира по факултетния си номер. По същия начин се планират и графиците на изпитните сесии, които се изнасят като календар във формат iCalendar. Сървърът е написан на Java 21 с Quarkus, клиентът на React с Material UI, а данните се пазят в PostgreSQL. Достъпът се управлява с Keycloak, а експортът е отделна услуга, която реагира на събитие след планирането. Системата се проверява с автоматични тестове и с измервания на качеството на решенията и на бързодействието.

#### Summary

This master's thesis presents the design and implementation of a system that builds university timetables automatically at the Technical University of Varna. Today the weekly timetables and the exam schedules are made by hand and published as tables that are hard to check for conflicts. The system reads the teaching load of the departments, exported from the university's information system as a JSON file. It places every class at a time and in a room while respecting rules for rooms, teachers and student groups. The level and weight of every rule are set in a configuration file, and every rule is a class of its own. Planning uses the Timefold Solver library with a construction heuristic and local search. For every broken rule the system shows the reason and examples. Staff can pin or move classes and let the rest be planned again. A published timetable is visible to everyone in the official layout, and a student finds it by faculty number. Exam schedules are planned in the same way and exported as calendars in the iCalendar format. The server is written in Java 21 with Quarkus, the client in React with Material UI, and the data is kept in PostgreSQL. Access is managed by Keycloak, and the export is a separate service that reacts to an event after planning. The system is checked by automated tests and by measurements of solution quality and speed.

## Използвани съкращения

@tbl:abbreviations изрежда съкращенията от текста на записката с пълното им наименование, а за чуждите съкращения добавя пояснение на български език.

Table: Използвани съкращения {#tbl:abbreviations}
| Съкращение | Пълно наименование | Пояснение |
| --- | --- | --- |
| ADR | Architecture Decision Record | запис на архитектурно решение |
| AGPL | GNU Affero General Public License | лиценз за свободен софтуер |
| API | Application Programming Interface | програмен интерфейс |
| BPMN | Business Process Model and Notation | нотация за бизнес процеси |
| CDI | Contexts and Dependency Injection | внедряване на зависимости в Jakarta EE |
| CI | Continuous Integration | непрекъсната интеграция |
| CORS | Cross-Origin Resource Sharing | достъп между различни произходи в браузъра |
| EE | Enterprise Edition | издание на Java за сървърни приложения |
| FET | Free Timetabling Software | свободна програма за разписи |
| FK | Foreign Key | външен ключ |
| GNU | GNU's Not Unix | проект за свободен софтуер |
| HTML | HyperText Markup Language | език за уеб страници |
| HTTP | HyperText Transfer Protocol | протокол на уеб |
| ITC | International Timetabling Competition | международно състезание по съставяне на разписи |
| JAX-RS | Jakarta RESTful Web Services | програмен интерфейс на Java за REST |
| JDBC | Java Database Connectivity | достъп до база данни от Java |
| JPA | Jakarta Persistence API | съхраняване на обекти в релационна база |
| JSON | JavaScript Object Notation | текстов формат за данни |
| JSONB | JSON Binary | двоичен тип JSON в PostgreSQL |
| JVM | Java Virtual Machine | виртуална машина на Java |
| JWT | JSON Web Token | подписан токен с данни за потребителя |
| OIDC | OpenID Connect | протокол за удостоверяване над OAuth 2.0 |
| ORM | Object-Relational Mapping | съответствие между обекти и таблици |
| PIT | PIT Mutation Testing | инструмент за мутационно тестване |
| PK | Primary Key | първичен ключ |
| QDR | Quality Decision Record | запис на решение за качество |
| REST | Representational State Transfer | стил на уеб интерфейси |
| RFC | Request for Comments | документ със стандарт на интернет |
| SQL | Structured Query Language | език за заявки към релационна база |
| UI | User Interface | потребителски интерфейс |
| UML | Unified Modeling Language | унифициран език за моделиране |
| UUID | Universally Unique Identifier | уникален идентификатор |
| XML | Extensible Markup Language | разширяем език за маркиране |
| НФИ | нефункционално изискване | номер на изискване от раздел 3.1 |
| СИТ | Софтуерни и интернет технологии | специалност в ТУ-Варна |
| СУ | случай на употреба | номер на случай на употреба от раздел 3.1 |
| ТС | тестов случай | номер на тестов случай от Глава 5 |
| ТУ | Технически университет | ТУ-Варна |
| УМО | Учебно-методически отдел | отдел на ТУ-Варна, който публикува разписите |
| ФИ | функционално изискване | номер на изискване от раздел 3.1 |

Съкращенията на дисциплини, сгради и специалности в примерите от официалните разписи (например СИС, КМИ, ПОС, НУК, ТВ, МФ, КС и ИМ) се цитират така, както са изписани в публикуваните документи [@umo]. [АВТОР: пълните наименования на тези съкращения]

Списъците на фигурите и таблиците следват по-долу. Изграждането на записката ги създава като полета на Word от надписите на фигурите и таблиците, затова се обновяват при всяко обновяване на полетата.
