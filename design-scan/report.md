<!-- design-scan -->
## Design check of the rendered pages

20 page views scanned (desktop 1280 px and phone 390 px). A hint only: nothing here blocks the pull request.

| Rule | Verdict | Found | Where | Example |
| --- | --- | --- | --- | --- |
| `flat-type-hierarchy` Flat type hierarchy | new | 8 | Моят разпис (visitor, desktop), Моят разпис (planner, desktop), Импорт (planner, desktop), Настройки (planner, desktop), Моят разпис (visitor, phone), Моят разпис (planner, phone), Импорт (planner, phone), Настройки (planner, phone) | Role sizes: h2 16px, h6 18px, h1 22px (largest adjacent step 1.22:1; target 1.25:1) (body) |
| `nested-cards` Nested cards | new | 6 | Изпити (planner, desktop), Импорт (planner, desktop), Настройки (planner, desktop), Изпити (planner, phone), Импорт (planner, phone), Настройки (planner, phone) | Card inside card (div.MuiPaper-root.MuiPaper-outlined:nth-of-type(2) > div.MuiPaper-root.MuiPaper-outlined) |
| `line-length` Line length too long | new | 1 | Настройки (planner, desktop) | ~121 chars on 2 of 3 rendered lines (aim for <80) (div.MuiStack-root:nth-of-type(4) > p.MuiTypography-root.MuiTypography-body2) |
| `straggler` Straggler | new | 1 | Разписи (planner, phone) | "преместите." alone on the last of 2 lines (25% of the measure) (div.MuiStack-root > div.MuiStack-root > p.MuiTypography-root.MuiTypography-body2) |

