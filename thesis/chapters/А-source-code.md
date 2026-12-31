---
section: 'А'
title: Изходен код
pages: 12
checked: 2026-12-29 1cfa4b48
sources: [timetable-app/src/main/java/bg/tuvarna/timetable/planning/control/PlanningConstraint.java, timetable-app/src/main/java/bg/tuvarna/timetable/planning/control/TimetableConstraintProvider.java, timetable-app/src/main/java/bg/tuvarna/timetable/planning/control/constraints/RoomConflict.java, timetable-app/src/main/resources/META-INF/services/bg.tuvarna.timetable.planning.control.PlanningConstraint, timetable-app/src/main/java/bg/tuvarna/timetable/planning/entity/Lesson.java, timetable-app/src/main/java/bg/tuvarna/timetable/planning/entity/Timetable.java, timetable-app/src/main/java/bg/tuvarna/timetable/planning/control/TimetableStore.java, timetable-export/src/main/java/bg/tuvarna/timetable/outbox/control/OutboxClaimer.java, timetable-export/src/main/java/bg/tuvarna/timetable/outbox/boundary/OutboxPoller.java, timetable-app/src/main/java/bg/tuvarna/timetable/planning/boundary/TimetablesResource.java, docs/architecture/access.md, docs/decisions/0008-constraints-as-strategies.md, docs/decisions/0009-export-service-and-event.md, timetable-export/src/main/java/bg/tuvarna/timetable/export/control/ExportDispatcher.java]
---

# Изходен код

Приложението съдържа подбрани части от изходния код, които показват четири основни идеи на системата: правилата на планирането като отделни стратегии, планиращия модел, събитията след края на планирането и контрола на достъпа. Откъсите не се пишат на ръка: при всяко изграждане на записката те се копират от файловете на хранилището между два зададени реда, затова съвпадат с кода на основния клон. Пълният код е в публичното хранилище на проекта. Пропуснатите редове с `import` и коментарите вътре в методите не се показват, когато не попадат между двата реда.

## Правилата като стратегии

Всяко правило на планирането е отделен клас, който изпълнява общия интерфейс от @lst:app-constraint. Интерфейсът задава име на правилото и метод, който строи поток от ограничения (constraint stream) на Timefold Solver. Нивото (задължително или препоръчително) и теглото не са в кода на правилото, а идват от конфигурацията, затова всяко правило наказва с тегло едно. Методът `forExams` разделя правилата на седмичния разпис от тези на изпитния график. Решението и отхвърлените алтернативи са описани в раздел 3.3.

Listing: Общият интерфейс на правилата, `PlanningConstraint.java` {#lst:app-constraint}
```java include=timetable-app/src/main/java/bg/tuvarna/timetable/planning/control/PlanningConstraint.java from="public interface PlanningConstraint {" to="return false;"
```

Класът от @lst:app-provider събира правилата. Той не съдържа нито едно правило, а ги намира чрез `ServiceLoader` по списъка във файла `META-INF/services`. Затова новото правило е нов клас, един нов ред в този файл и, за вградено правило, запис в изброяването `Rule` или `ExamRule`, без промяна в съществуващ клас на правило. Конструкторът отказва две правила с едно и също име, а методът `define` проверява, че потокът носи името на своето правило, защото по това име конфигурацията задава теглото, а обяснението на нарушенията показва правилото.

Listing: Събирането на правилата, `TimetableConstraintProvider.java` {#lst:app-provider}
```java include=timetable-app/src/main/java/bg/tuvarna/timetable/planning/control/TimetableConstraintProvider.java from="public class TimetableConstraintProvider" to="return built;"
```

@lst:app-room-conflict показва едно от правилата: една зала приема едно занятие в даден момент. Потокът образува всяка двойка занятия с един и същ ден и една и съща зала, чиито часове се застъпват. Двойката се наказва, освен когато залата е обща или двете занятия не се срещат, например едното е в нечетните, а другото в четните седмици. Останалите правила следват същия образец; две от тях, за преподавателите и за прозорците на студентите, са разгледани в раздел 4.3.

Listing: Правилото за зала с две занятия едновременно, `RoomConflict.java` {#lst:app-room-conflict}
```java include=timetable-app/src/main/java/bg/tuvarna/timetable/planning/control/constraints/RoomConflict.java from="public final class RoomConflict" to=".asConstraint(id());"
```

## Планиращият модел

Занятието от @lst:app-lesson е планиращата единица. Решателят избира две негови стойности: времеви интервал и зала, всяка от собствен списък с кандидати. Кандидатите за зала се подбират още при сглобяването на задачата, затова решателят не опитва зали, които със сигурност не стават. Полето с анотация `@PlanningPin` пази занятията, които служителят е закрепил: решателят не ги мести. Началните стойности `startTimeslot` и `startRoom` помнят мястото на занятието в разписа, от който е започнало повторното планиране, и позволяват на правилото за запазване на мястото да наказва всяко преместване.

Listing: Планиращата единица, `Lesson.java` {#lst:app-lesson}
```java include=timetable-app/src/main/java/bg/tuvarna/timetable/planning/entity/Lesson.java from="@PlanningEntity" to="private @Nullable LocalDate termStart;"
```

Разписът от @lst:app-timetable е едновременно задачата и решението. Списъците с анотация `@ProblemFactCollectionProperty` са фактите, които не се променят по време на търсенето: интервали, зали, групи, преподаватели, задочният период, границите на дневните часове на групите и дневната граница на преподавателите. Занятията са единствената колекция, която решателят променя. Полето `constraintWeightOverrides` носи нивата и теглата от конфигурацията, а `score` е оценката на решението.

Listing: Задачата и решението, `Timetable.java` {#lst:app-timetable}
```java include=timetable-app/src/main/java/bg/tuvarna/timetable/planning/entity/Timetable.java from="@PlanningSolution" to="@PlanningScore"
```

## Събитията след планирането

Когато планирането завърши успешно, сървърът записва резултата и събитие `planning-finished` в една транзакция (@lst:app-finish). Така или и двете са записани, или нито едното: няма решение без събитие и събитие без решение. Събитието носи номера на заявката, която е стартирала планирането, за да се свържат записите в журнала. Този начин (transactional outbox) е избран вместо брокер на съобщения, защото не изисква още един работещ компонент.

Listing: Резултатът и събитието в една транзакция, `TimetableStore.java` {#lst:app-finish}
```java include=timetable-app/src/main/java/bg/tuvarna/timetable/planning/control/TimetableStore.java from="Records the end of a run, with the number" to="announce(id, finishedAt);"
```

Самото събитие се записва от метода `announce` (@lst:app-announce). Той работи в транзакцията на метода, който го вика. Вика го и `saveEdit`, когато служител премести занятие на ръка, затова файловете се изнасят отново и след ръчна промяна. По същия начин `announceChangedDates` записва събитие за всяка чернова и всеки публикуван разпис, когато се променят началото на семестъра, задочният период или неучебните дни, а `announceCancellations` – за черновите и публикувания разпис на набора от данни, когато се отбележи или оттегли отпаднало занятие. Закрепването не мести занятие и не записва събитие.

Listing: Записването на събитието, `TimetableStore.java` {#lst:app-announce}
```java include=timetable-app/src/main/java/bg/tuvarna/timetable/planning/control/TimetableStore.java from="private void announce(" to="RequestNumber.current()));"
```

Услугата за експорт чете събитията от същата таблица (@lst:app-claim). Заявката заключва най-старото чакащо събитие с `FOR UPDATE SKIP LOCKED`, затова втори екземпляр на услугата го прескача и всеки опит за обработка на събитие се прави веднъж. Докато трае транзакцията на вземането, редът остава заключен. Всеки експорт записва своя файл в собствена транзакция: експорт, който завърши с грешка, се отменя и записва в журнала, а останалите продължават. Накрая методът от @lst:app-settle отбелязва събитието като обработено, а след грешка го оставя да чака следващия си опит или, след последния, го отбелязва като изоставено. Ако услугата спре, преди да го отбележи, транзакцията на вземането се отменя и събитието остава чакащо за следващата проверка.

Listing: Вземането на едно събитие, `OutboxClaimer.java` {#lst:app-claim}
```java include=timetable-export/src/main/java/bg/tuvarna/timetable/outbox/control/OutboxClaimer.java from="public Optional<Record> handleNext()" to="return Optional.of(event);"
```

Методът `handle`, който @lst:app-claim извиква, изпраща събитието на експортите и предава на `settle` кои от тях са паднали (@lst:app-settle). Изходът се записва в същата транзакция, която държи реда заключен. Времето до следващия опит идва от `RetryPolicy`; когато опитите са свършили, то е празно.

Listing: Изходът от един опит, `OutboxClaimer.java` {#lst:app-settle}
```java include=timetable-export/src/main/java/bg/tuvarna/timetable/outbox/control/OutboxClaimer.java from="private void settle(" to="given up after %d tries"
```

Заявката, която @lst:app-claim изпълнява, е константа на същия клас (@lst:app-claim-sql). Тя пропуска събитията, чийто следващ опит още не е дошъл, и събитие, пред което има по-старо събитие от същия вид за същия разпис или изпитен график, готово за обработка или в работа. Така по-бавен екземпляр не може да запише занятията или изпитите отпреди преместване върху по-новите файлове. Последният ѝ ред подрежда събитията по време на създаване, взема само едно и го заключва.

Listing: Заявката, която заключва най-старото чакащо събитие, `OutboxClaimer.java` {#lst:app-claim-sql}
```java include=timetable-export/src/main/java/bg/tuvarna/timetable/outbox/control/OutboxClaimer.java from="static final String CLAIM =" to="for update of e skip locked"
```

Периодичната задача от @lst:app-poller проверява за чакащи събития на всеки две секунди по подразбиране и обработва всички, които намери. Настройката `concurrentExecution = SKIP` не позволява две проверки едновременно в един екземпляр. Преди проверката се записва колко дълго е чакало най-старото събитие; по тази стойност се задейства предупреждение, когато експортът изостава.

Listing: Периодичната проверка за събития, `OutboxPoller.java` {#lst:app-poller}
```java include=timetable-export/src/main/java/bg/tuvarna/timetable/outbox/boundary/OutboxPoller.java from="@Scheduled(" to="return handled;"
```

## Контрол на достъпа

Ролите се проверяват на две нива. Операциите, които променят данни, са разрешени само за ролите `staff` и `admin` чрез анотацията `@RolesAllowed` (@lst:app-roles). Четенето на данните за планирането – набори данни, зали, наличност на преподавателите, настройки, нарушения, промени, замествания и отпаднали занятия на седмичния разпис – е разрешено само за същите две роли. Операциите, които четат самите разписи и изпитни графици, са отворени за всички с `@PermitAll`, но при разписите методът от @lst:app-visible решава кой разпис може да се види: служителят вижда всеки разпис, а посетителят само публикуван; изпитните графици имат същата проверка. Непубликуван разпис връща код 401 на анонимен посетител и 403 на влязъл потребител без роля на служител, а несъществуващ разпис връща 404 само на служител. Така посетителят не може да разбере кои непубликувани разписи съществуват.

Listing: Стартирането на планиране е само за служители, `TimetablesResource.java` {#lst:app-roles}
```java include=timetable-app/src/main/java/bg/tuvarna/timetable/planning/boundary/TimetablesResource.java from="@RolesAllowed({STAFF, ADMIN})" to="public TimetableStatus startTimetable(GenerateRequest request) {"
```

Listing: Кой разпис може да види потребителят, `TimetablesResource.java` {#lst:app-visible}
```java include=timetable-app/src/main/java/bg/tuvarna/timetable/planning/boundary/TimetablesResource.java from="static TimetableRun visible(TimetableService timetables" to="return run.get();"
```
