## The whole picture
Most people never plan anything; they only want to know where to be tomorrow. Today they look for the right sheet among many and copy it into their phone. This epic is the side of the system for them: find the own timetable with one number or a few filters, read it on a phone, and let the calendar show it from then on.

## Goal
A student or teacher finds the own timetable in seconds and has it in the calendar of the phone (F10, F11, F12).

## Who benefits
- **Students** enter their faculty number and see only their classes.
- **Teachers** see their own week over all specialties.
- **Departments and faculties** filter what concerns them.

## What it contains
1. **Calendar files** (#40): a calendar per group and teacher with real dates, at an address that stays the same.
2. **Timetable by faculty number** (#42): import of a list of numbers and groups, and the search in the server.
3. **All filters** (#43): specialty, course, study form, academic year, teacher, department and faculty.
4. **The public page** (#45): search, a grid on wide screens, days on phones, and a calendar link with instructions. It joins the three parts above.

## Already there
HTML export, and filters by teacher, specialty, course and group on a page made for staff.

## Not part of it
- Accounts for students, or timetables that a student changes.
- An app for phones. The page works in the browser.
- Messages about changes. A subscribed calendar gets them when it refreshes.
- Writing into calendars of others. The system offers an address to subscribe to.

## Done when
- A visitor without an account gets from the start page to the own timetable by number or by filters.
- The calendar opens in Google Calendar, Outlook and Teams, with even and odd weeks on the right dates.
- Every filter of F11 works, alone and together with others.
- Only published timetables can be found, and trying out faculty numbers is slowed down.

## Depends on and affects
Needs published timetables and open access to them (#25, #26). Dates in calendars need the first teaching day and, when they exist, the holidays of #47. The calendar is the second export format and proves Q003.

## Risks and open questions
- D1: no source links faculty numbers to groups. Until somebody provides a list, the import is documented and tested with invented data.
- Calendar programs refresh when they want, sometimes only after hours. The instructions must say so.

## Where to read more
- [Annotation: F10-F12]({main}/docs/annotation.md)
- [ADR 0009: export service and event]({main}/docs/decisions/0009-export-service-and-event.md)
- [Open question D1]({main}/docs/open-questions.md)
