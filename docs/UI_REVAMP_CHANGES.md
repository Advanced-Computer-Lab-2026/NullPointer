# UI revamp after the PM feedback week (November 2026)

Branch: `ui-ux-revamp` (based on dev at `1c63425`, REQ-102 merged). Frontend only: no server file, model, route or
seed changed. The PM's summary was "the theme is good but the structure isn't", so the Wovn look stays and the
structure changes: fewer sidebar links, role-made home pages, and the most important thing first on every page.

Verify run on the finished branch: client lint passes with no new warnings, `check:ui` passes, client tests 74 files /
988 tests pass (after the sixth pass), `npm run build` passes, server tests 126 files / 3236 tests pass (unchanged).

Read `docs/UI_GUIDE.md` section 2.1 for the new rules before you change a page.

## 0. Second pass (25 Nov, after checking every page in a browser)

Checked on a locally seeded copy (`npm run seed:eval`) at 1280, 1440 and 1920 px, logged in as each role.

| Problem | Fix | Files |
| --- | --- | --- |
| The two visible filters sat under the search box, one per line, full width | The search box fills the row; the two filters (210 px each), "Filters" and "Clear filters" sit on the same line and only wrap on narrow screens | `ui/FilterBar.jsx` |
| Pages had different side space (Students was 1200 px wide, Schedule activity 1500 px, some forms 900 px) | Every page now uses the same width (1500 px). The `maxWidth` prop of `PageContainer` no longer changes anything, so no page needs editing | `ui/PageContainer.jsx` |
| Wrapped chips and buttons started their second line indented (header chips on My schedule, for example) | Rows that wrap use `useFlexGap` | `ui/PageHeader.jsx`, `ui/SectionCard.jsx` and 11 other files with a wrapping row (layout only, including `ExtraHoursHistory.jsx`) |
| Home pages were crowded: a 9-field profile block, four tiles of numbers that led nowhere, four "Free slot" rows before the first class, and filler tables | Rebuilt, see below | `pages/HomePage.jsx`, `pages/home/*` |

Every home now has the same three parts:

1. **Header**: the user's full name and role, one compact row with the rest of the REQ-004 fields (email; for students
   ID, type, major, semester, standing, advisor, schedule status), and **three stat tiles** beside it: the numbers that
   role checks first. A tile links only where its page adds something. Tiles sit beside the greeting from 1200 px
   (staff) or 1400 px (students, whose profile row is longer) and move under it on smaller screens.
2. **The role's main list** on the left (rows open the student or the page).
3. **Needs your attention** on the right: one sentence per thing to act on, each opening the page already filtered (for
   example `/exit-exam-reviews?status=pending`). Only items with something to do are shown; otherwise "You are all
   caught up."

| Role | Stat tiles | Main list | Needs your attention (shown only when there is something) |
| --- | --- | --- | --- |
| Normal student | Classes today (with the next one), Credit hours (opens My schedule), Days off | Today's four slots, free slots included (now / next marked, past dimmed) | Your open swap request and when it closes, or that swaps are still open; open swap requests you can take |
| Advising student | Classes today, Credit hours (opens My schedule), Wallet balance (opens My Wallet) | "Your advising" stepper with the advising deadline, then today's four slots | Submit preferences (while open), schedule ready to review, pending slot-change requests, extra hours to pay; your advisor's contact below |
| Advisor | Your students (opens Advising students), Your turn, Schedules final (x of y) | Your advising students (only the ones assigned to you), the ones whose next step is yours first with a "Your turn" chip | Slot-change requests to decide, graduation plan drafts not submitted |
| Coordinator | Decisions waiting (all request types only the Coordinator decides), Blocked students (opens Pending work), Advising done (x of y processed, opens the filtered Students list) | Students waiting on someone (status, what they wait on, advisor), "Full breakdown" opens Pending work | Exit exams, mandatory removals, graduation plans, extra-hours requests, slot changes and cancellations to decide; advising students without a draft |
| Administrator | Term offerings (opens the term's offerings), Courses (opens Courses), User accounts with how many are deactivated (opens User accounts) | Current term: teaching dates, advising and swap deadlines with time left | Cancellations to decide, missing term deadlines, no term yet |

Removed from the homes: tiles that only described the system (for example "Students" and "Completed swaps"), "Students by stage", "Students by type", the Academic terms table and the Deadlines block (deadlines now sit next to what they close).
New test file: `client/tests/homeParts.test.jsx` (REQ-004 fields on Home, attention links). `students.test.jsx`: the Home heading is now the user's full name.

## 0f. Seventh pass (27 Nov, section icons and the evaluation seed)

| Feedback | Change | Files |
| --- | --- | --- |
| Sections numbered 01, 02 ... on every page | Every titled section starts with an icon that says what it shows (outlined `@mui/icons-material` in a small thread-tinted square), vertically centred on the title and description. Numbers stay only where the sections are steps done in order: the create/edit forms for academic terms, course offerings and schedule templates (`SectionCard step`). `check:ui` fails on a titled section with neither. The loading skeletons draw the same heading | `ui/SectionCard.jsx`, `ui/LoadingState.jsx`, `scripts/check-ui.mjs`, the 47 pages and components with sections |
| Sidebar label "My Wallet" | "My wallet", like every other label | `layouts/navItems.js` |
| Evaluation logins were `role@guc.edu.eg` | Staff in the evaluation seed log in with their names: `amira.mansour@`, `karim.lotfy@`, `hana.adel@`, `omar.fathy@`, `salma.nabil@`, `youssef.ramy@`, `mona.sherif@guc.edu.eg` (`hadwa.hassan@` was already a name). The development seed (`npm run seed`) is unchanged | `server/seeds/eval/data.js`, README |

Tests: new `tests/sectionCard.test.jsx` (3).

## 0e. Sixth pass (27 Nov, on `fix/advising-students-ui`: review of that PR, filters, staff homes)

| Feedback | Change | Files |
| --- | --- | --- |
| Review of the advising-students PR | Advising students uses `fill` like every list page (the PR's `flow` stays available, unused). Students fits again at 1366 and 1440 px (the PR's reserved scrollbar space took 10 px). Emails wrap only before the "@" or a dot of the domain, never inside a word. The Filters panel has room for a label once it moves onto the field's edge. The date fields match the 34 px controls | `ui/FilterBar.jsx`, `components/StudentCells.jsx`, `pages/students/StudentsPage.jsx`, `pages/advisingStudents/AdvisingStudentsPage.jsx` |
| Near the edges of a filter select the pointer was a text cursor and a click did not open it | The select fills the whole 34 px box, and labels let clicks through, so any point of the box opens the list | `ui/FilterBar.jsx` |
| Filters wrapped onto a second row | Inline selects start at 150 px and grow to 210 px when there is room, so up to four sit next to the search at 1280 px. Long labels end in "..." before the arrow | `ui/FilterBar.jsx` |
| Extra-hours requests: no Filters button | Every filter sits next to the search (advisor: Decision, Settlement option, Settlement status; Coordinator: also Requesting advisor) | `pages/extraHours/ExtraHoursRequestsPage.jsx` |
| Schedule activity and Financial records: dates like the other pages | From and To fill the second row (`FilterBar dateRange`); the "To before From" message stays under To | `pages/scheduleActivity/ScheduleActivityPage.jsx`, `pages/financialRecords/FinancialRecordsPage.jsx` |
| Staff homes felt empty | Under "Needs your attention": **Advisor** sees "Your advising this term", the advising deadline with a countdown (from the draft setup of one of their students; advisors cannot read the terms list) and their students in four stages (Not started, Drafting, In review, Processed) as one bar. **Coordinator and Administrator** see "Recent schedule activity", the last three schedules processed or reopened, each opening the student. **Administrator** also sees "Offerings published: N of M" in the current term, and two new attention items when they apply: offerings not published yet (opens the term's offerings) and failed payments (opens Financial records filtered to Failed). Only existing endpoints are used | `pages/home/StaffHome.jsx` |

Tests: new `tests/staffHome.test.jsx` (3). Client: 74 files / 988 tests pass.

## 0d. Fifth pass (26 Nov, table height bug and a skeleton pass)

| Feedback | Change | Files |
| --- | --- | --- |
| Students: open Filters, pick a filter, close Filters, clear filters: the table stayed short | The table re-measured when `<body>` changed size, but the layout keeps `<body>` at least as tall as the window, so when the content got shorter nothing fired. It now watches the page's `<main>`, which is exactly as tall as its content, and restarts if the table remounts | `ui/DataTable.jsx` |
| Skeleton loaders still did not match their pages | Every page was loaded on a slowed network (3 s per request) as every role and its skeleton compared with the loaded page. `LoadingState` now draws the shape of what is loading: a page header (title, status chips, buttons, tab strip, stepper) and sections of the right kind: details (label and value pairs), table, form fields, stat tiles, timetable, list, text, a notice, or two columns. Each page asks for its own shape, for example the student hub (chips, buttons, tabs, details), the draft editor (stepper, hour tiles, course table), My schedule (timetable), Wallet (tiles and a table), Preferences (notice, ranked list beside the week), the request details pages (status chip, details, history table) and the form pages (their fields). Table skeleton rows are as tall as real rows, and a table that fills the window shows enough of them to reach the bottom. The home pages' profile row, today's slots and "Needs your attention" load as rows of the same shape | `ui/LoadingState.jsx`, `ui/DataTable.jsx`, `pages/home/HomeParts.jsx`, `pages/home/StudentHome.jsx`, and the 30 pages and components that show a skeleton (listed in the commit) |
| Course offering details still had "1.", "2.", "3." in its section titles | Removed (the section numbers already count) | `components/OfferingDetails.jsx` |

Tests: new `tests/loadingState.test.jsx` (3). Client: 73 files / 985 tests pass.

## 0c. Fourth pass (26 Nov, third round of feedback, and the PM's login comment)

| Feedback | Change | Files |
| --- | --- | --- |
| The record count should sit beside the page title | `PageHeader count`: the count is on the title's line at the far right; when the page has buttons they move under it, at the right of the description. Every list page with a table shows it: Students, Advising students, User accounts, Slot changes, Exit exams, Mandatory removals, Graduation plans, Extra-hours requests, Extra-hours cancellations, Financial records, Schedule activity, My exit exam requests, Courses, Course offerings. The pagination now says "Page 1 of 8" instead of repeating the total | `ui/PageHeader.jsx`, `ui/recordCount.js` (new), `ui/DataTable.jsx`, the pages listed |
| Tables should take the rest of the window and scroll inside | `DataTable fill`: the table grows to the bottom of the window (keeping the page's bottom space and the pagination in view) and scrolls inside with its header row fixed, so list pages no longer scroll as a whole. Never shorter than 280 px; on short windows the page scrolls instead. Used on the same list pages. The page's bottom space is now 32 px (was 48) | `ui/DataTable.jsx`, `layouts/AppLayout.jsx` |
| The bell's tooltip stayed on screen after opening the panel | The tooltip shows on hover only and hides while the panel is open | `components/NotificationBell.jsx`, `layouts/AppLayout.jsx` |
| "Mark as read" tooltip appeared under the whole notification | The button's wrapper stretched to the row's height; it no longer does, and the tooltip shows beside the button | `components/NotificationsPanel.jsx` |
| Tab strips should stay put while the page scrolls | Page tab strips (Requests, Course offerings, Swap requests, Search by ID ...) and the student hub's tabs are sticky under the top bar | `ui/PageTabs.jsx`, `components/StudentHub.jsx` |
| Ctrl K should be ready to type | The page search focuses its field as soon as it opens | `layouts/CommandPalette.jsx` |
| PM: the login page's left side was underwhelming | The ink panel now shows a headline and a small animated scene of Wovn itself, in the app's own colours: a week timetable with lectures, tutorials and labs, the advising steps, and an accepted swap, tied by the logo's orange thread. The reset page shows its own scene (the emailed code, the new password, done). Animations are off for users who ask for reduced motion; the scene is decorative (hidden from screen readers) | `layouts/AuthLayout.jsx`, `layouts/AuthShowcase.jsx` (new) |
| Make the reset password page clearer | Three steps with one thing each: email, then the 6-digit code in six boxes (typing, pasting and Backspace move between boxes; the address is shown masked; "Send a new code" after a 30 s countdown), then the new password with show/hide and its two rules ticked live. A "Password changed" screen ends it, and Log in opens with the email filled in. A wrong or expired code, which the server only reports at the last step, takes the user back to the code with a clear message. The server calls are unchanged (REQ-002) | `components/ForgotPassword.jsx`, `pages/auth/LoginPage.jsx` |

Tests: new `tests/forgotPassword.test.jsx` (4). Client: 72 files / 982 tests pass.

## 0b. Third pass (26 Nov, second round of feedback)

Checked in a browser at 1440 px as admin, coordinator, advisor, normal student and advising student, with a slowed
network (4 s per request) for the loading skeletons.

| Feedback | Change | Files |
| --- | --- | --- |
| Students and advising students do not need stat tiles; staff tiles should fill the row | Student homes show "About you" only. For admin, coordinator and advisor the three tiles take all the space left after the greeting (two columns from 1000 px, tiles stacked under the greeting below that) | `pages/home/HomeParts.jsx` (`AboutYou`, `StatTiles`), `pages/home/StudentHome.jsx` |
| Academic history was not on the kit | Rebuilt on `PageContainer`, `PageHeader`, `SectionCard` and `DetailsList`: "Find a student" (staff), "Student record" / "Your record", "Courses" (Completed, Current, Remaining, Mandatory candidates as tabs) and "Transcript" (year and "Download PDF" in the section's actions). Loading, empty and error states from the kit, with Try again | `pages/academicHistory/AcademicHistoryPage.jsx`, `TranscriptSection.jsx`, `MandatoryCandidates.jsx` |
| Skeleton loaders did not line up | `LoadingState` has four shapes that match what loads: `page` (header + two sections), `sections` (section heading, seam, block), `list` (rows inside a section or dialog), `cards`. A `LoadingState` or `ErrorState` used as the whole page wraps itself in `PageContainer` (new `PageContext`), so it keeps the page width and the tab strip. About 20 pages and dialogs now use the shape that matches them | `ui/LoadingState.jsx`, `ui/ErrorState.jsx`, `ui/pageContext.js`, `ui/PageContainer.jsx`, the pages listed in the commit |
| Students: count under the title, search too low, filter count misplaced, table too wide | No section header (one section). The "N students" count sits at the right end of the filter row (`FilterBar count`). The active-filter count is a pill inside the "Filters" button. Columns combined so the table fits at 1440 px without scrolling: Student (name over email), Student ID, Program (major and semester over the type), Academic standing (short "Good standing"), Advisor, Workflow status (chip over the blocking step), Account, Last updated (date over time). Every REQ-006/007 field is still shown | `pages/students/StudentsPage.jsx`, `components/StudentCells.jsx` (new), `ui/FilterBar.jsx`, `ui/DataTable.jsx` (tighter cells in dense tables) |
| Advising students should match Students | Same layout, cells and count; columns Student, Student ID, Program and advising reasons, Advisor, Workflow status, Last update, Academic history | `pages/advisingStudents/AdvisingStudentsPage.jsx` |
| Academic terms had its own back button | The term views have addresses: `/terms`, `/terms/new`, `/terms/:id`, `/terms/:id/edit`. The breadcrumb ("Academic terms › Details") replaces the "All terms" and Cancel buttons; refresh and browser Back work | `pages/terms/TermsPage.jsx`, `App.jsx` |
| Course offerings: own "1., 2." counters; Create tab looked like a page reload | Counters removed (the section numbers already count). The Create tab no longer swaps the whole page for a full-screen skeleton while its lists load: the tab strip and header stay and only the sections show skeletons | `pages/ViewOfferingsPage.jsx`, `pages/OfferingsPage.jsx` |
| Search bar too close to the title on User accounts, Slot changes and other one-section pages | One-section pages drop the "01 Title" section header and show their content right under the page header, so the gap is the same everywhere | `pages/users/UserAccountsPage.jsx`, `slotChangeReviews/SlotChangeReviewsPage.jsx`, `scheduleActivity/ScheduleActivityPage.jsx`, `financialRecords/FinancialRecordsPage.jsx`, `scheduleTemplates/ScheduleTemplatesPage.jsx`, Students, Advising students |
| Slot changes: only three filters | All three sit next to the search; no "Filters" button. The submitted-from/to dates fill the second row | `pages/slotChangeReviews/SlotChangeReviewsPage.jsx` |
| Graduation plans: date filters small | Same full-width two-column date row (`FilterBar dateRange`) | `pages/graduationReviews/GraduationReviewsPage.jsx` |
| Timetables scrolled sideways in narrow places (draft editor week preview) | The grid shrinks to its container: slot columns go down to 96 px and day names shorten (Sat, Sun ...) when less than 760 px is available. Only phones still scroll | `ui/Timetable.jsx` |
| New: Search by ID | New sidebar link right under Home for advisors, coordinators and administrators (`/search-by-id`). One tab per lookup that starts from a student ID; enter the ID, press the button and the existing page opens (breadcrumb "Search by ID › <tab>"): **Schedules** (an advising student opens the advising schedule for advisors and coordinators, anyone else opens Student schedules; administrators always open Student schedules), **Student details** (student hub; advisors get their advising student's details), **Advising summary**, **Academic history** and **Bachelor project** (advisors and coordinators). It only calls existing endpoints (`/advising-students/find`, `/students?q=`) to decide where to go | `pages/searchById/SearchByIdPage.jsx`, `pages/searchById/searchTabs.js`, `areas/searchById.jsx` (all new), `layouts/navItems.js` and `layouts/AppLayout.jsx` (`top: true` links under Home), `pages/bachelorProjects/BachelorProjectPage.jsx` (looks the student up at once when opened with `?studentId=`) |

Tests: new `tests/searchById.test.jsx` (10). Updated `students.test.jsx` (new columns), `advisingStudents.test.jsx`
(column and filter label), `terms.test.jsx` (addresses, not-found term), `slotChangeReviews.test.jsx` (Advisor filter
is visible, no Filters button).

## 1. What moved where

| Before | Now | Old address |
| --- | --- | --- |
| Notifications page and its sidebar link | Popover from the bell in the top bar (a drawer on phones): All / Unread, mark one or all as read, "Load more" for older ones, a click opens the request it is about | `/notifications` redirects to Home and opens the popover |
| My profile page, its sidebar link and the "My profile" item in the account menu | "About you" strip at the top of Home, with every REQ-004 field for the role | `/profile` redirects to Home |
| Swap destinations page + Request a swap page (normal student) | One page, **Swap groups**: list of eligible groups on the left, the selected group's week on the right, tick groups and submit at the bottom | `/swap-destinations?term=...` redirects to `/swap-requests/new?term=...` |
| Open swap requests, My swap requests (two links) | One link **Swap requests** with tabs "Open for you" and "Mine" | unchanged |
| Student schedules (staff) | **Schedule** tab of the student's details page | still works, now with `?studentId=` in the URL; out of the sidebar, still in Ctrl K |
| Advising summary | **Advising summary** tab of the student's details page | still works; out of the sidebar |
| Academic history (advisor, coordinator) | **Academic history** tab of the student's details page | still works; out of the sidebar. Advising students keep their own Academic history link |
| Advising schedules (create a draft) | "Create draft" / "Continue draft" / "Open draft" button in the header of the student's details page; the advisor home "Waiting on you" list | still works and now accepts `?studentId=64-10001` (looks the student up at once); out of the sidebar |
| Bachelor project | "Bachelor project" button in the header of an advising student's details page (advisor; coordinator) | still works and fills the student ID from `?studentId=`; out of the sidebar |
| Pending work (coordinator) | Main section of the Coordinator home, with "Full breakdown" to the page | still works; out of the sidebar |
| Slot-change, exit-exam, mandatory-removal and graduation-plan lists (staff) | One link **Requests** with tabs: Slot changes, Exit exams, Mandatory removals, Graduation plans (each role sees its own) | unchanged |
| Slot-change requests, My exit-exam requests (advising student) | One link **My requests** with tabs: Slot changes, Exit exams | unchanged |
| View / Create / Duplicate course offerings (admin) | One link **Course offerings** with tabs: Offerings, Create, Duplicate | unchanged |
| My graduation plan, Academic history (advising student) | New sidebar section **Academics** | unchanged |
| "Go to" list and the header buttons on Home | Removed (they repeated the sidebar) | - |
| Back button above pages | Removed; the breadcrumb is the way back | - |
| Summary card and Registered courses table on My schedule | Status, group, total credit hours and term are chips in the header; every class in the timetable opens the course details; a course strip under the week lists each course with its credit hours | unchanged |

Kept exactly as they were (as asked): every extra-hours and financial-records page and its sidebar link (My extra-hours
requests, Settle extra hours, Payment history, My Wallet, Extra-hours requests, Financial records, Extra-hours
cancellations). They only get the shared kit changes (new filter bar, no Back button, flipped timetable).

## 2. Sidebar per role

| Role | Links before | Links now | Sidebar now (Home not counted) |
| --- | --- | --- | --- |
| Normal student | 7 | 3 | My schedule, Swap groups, Swap requests (tabs) |
| Advising student | 12 | 9 | My schedule, Scheduling preferences, Academic history, My graduation plan, My requests (tabs), My Wallet, My extra-hours requests, Settle extra hours, Payment history |
| Advisor | 11 | 3 | Advising students, Requests (tabs: Slot changes, Graduation plans), Extra-hours requests |
| Coordinator | 20 | 9 | Schedule templates, Assign students, Schedule activity, Students, Requests (tabs: 4), Extra-hours requests, Financial records, Extra-hours cancellations, Advisor management |
| Administrator | 14 | 8 | Students, Academic terms, Courses, Course offerings (tabs: 3), Financial records, Extra-hours cancellations, Schedule activity, User accounts |

Sections are now Scheduling, Students, Academics, Requests, Catalogue, Finance, Administration ("Account" is gone).
Section titles are bigger (12 px, bold, a dashed seam above each section). Every page that left the sidebar is still in
the page search (Ctrl K). Some labels are now sentence case: Schedule templates, Assign students, Advising students,
Academic history, User accounts, Advisor management.

## 3. Shared kit changes (affect every page)

| Piece | Change | Files |
| --- | --- | --- |
| Back button | Removed from the layout. Breadcrumbs stay on every page that is not a sidebar link or a tab | `layouts/AppLayout.jsx` |
| Tab groups | A nav item can join a group with `tabGroup`, `tabLabel`, `tabOrder`; the sidebar shows one link per group and the page shows a tab strip. Each tab keeps its own route | `layouts/navItems.js` (`TAB_GROUPS`, `sidebarEntries`, `groupTabs`), `ui/PageTabs.jsx`, `ui/pageTabsContext.js`, `ui/PageContainer.jsx` |
| Hidden pages | `hidden: true` keeps a page out of the sidebar but in the page search; it gets a breadcrumb | `layouts/navItems.js`, `layouts/AppLayout.jsx` |
| Sidebar links | Plain links whose active state the layout decides (one active link per page, also for tabs) | `layouts/AppLayout.jsx` |
| FilterBar | Wide search box; two filters visible (`primary: true`, or the first two); a "Filters" button with a badge opens a panel with the rest; the panel opens by itself when one of its filters is set (for example from a link). New props `extra`, `extraActive`, `visibleCount` | `ui/FilterBar.jsx` |
| SectionGrid | Two sections side by side with their dashed seams on one line (fixes the misaligned Coordinator home) | `ui/SectionGrid.jsx`, `ui/sectionGridContext.js`, `ui/SectionCard.jsx` |
| Timetable | Days are rows on the left, slots are columns on top (all schedule views: My schedule, staff view, draft editor, templates, swap pages, slot-change review). Day off is one hatched row. Today is a marked row. The day column stays put when the grid scrolls sideways. New `onSessionClick` makes classes buttons | `ui/Timetable.jsx`, `components/WeeklyCalendar.jsx` |
| Notifications | Bell opens `NotificationsPanel` (popover, drawer on phones) | `components/NotificationBell.jsx`, `components/NotificationsPanel.jsx` |
| Account menu | "My profile" item removed | `layouts/UserMenu.jsx` |

Visible filters chosen per page: Students (Student type, Workflow status), Advising students (Schedule status, Pending
request type), Mandatory removals (Advisor, Status). Every other list uses its first two filters. Filter names and URL
keys did not change, so links with filters still work.

## 4. Pages

| Page | What changed | Requirements kept |
| --- | --- | --- |
| Home (all roles) | About you strip; "needs your attention" tiles (a 0 turns green and says "Nothing waiting"); the role's main list beside its deadlines | REQ-004 (every field, own profile only) |
| Normal student home | Tiles: your swap request, requests you can take, group, credit hours. Today's classes and the swap deadline | |
| Advising student home | Advising progress stepper, tiles: schedule, pending slot changes, wallet, credit hours. Today's classes, advising deadline, your advisor | |
| Advisor home | Tiles: waiting on you, pending slot-change requests, not started, advising students. "Waiting on you" table and students by stage | |
| Coordinator home | Tiles: exit-exam, mandatory-removal, graduation-plan and slot-change requests awaiting a decision. Pending work (REQ-122), advising not started, students by type | REQ-122 |
| Administrator home | Tiles: cancellation requests to decide, deactivated accounts, courses, students. Academic terms and the current term's deadlines | |
| My schedule | Header chips (status, group, credit hours, term) and actions; the timetable; course strip; classes and course chips open the course details | REQ-031 (calendar, days off), REQ-032 (each course's credit hours and the total, also courses without a weekly class), REQ-033, REQ-049, REQ-116 |
| Swap groups (`/swap-requests/new`) | Merged destinations + request page (section 1) | REQ-034 (every eligible group and its week), REQ-035 (read-only current group, one or more groups, one active request, deadline), REQ-039 (withdraw) |
| Student details, advisor (`/advising-students/:id`) | Header: status, standing, "Waiting on: ...", main draft button, Bachelor project, Go to graduation plan, Request exit exam, Request extra hours. Tabs: Overview (details + preferences), Schedule, Advising summary, Academic history | REQ-053, 058, 059, 060, 062, 083, 103, 108 |
| Student details, coordinator / admin (`/students/:id`) | Same header idea; tabs: Overview, Schedule, Advising summary (advising students), Academic history (coordinator, advising students). Admin sees no draft or bachelor buttons and a read-only schedule | REQ-009, 031, 054 to 056, 059, 118, 123 |
| Student schedules | Uses the shared `StudentScheduleView`; the ID is kept in the URL | REQ-031 |
| Advising summary, Academic history | Can be shown inside the hub (`embeddedId` / `studentRef` + `embedded` props); the pages themselves are unchanged | REQ-054 to 056, 059 |
| Slot-change review details | The slot comparison now comes right after the request (before the response and history) | REQ-047 |
| Mandatory removal details | Progress and history moved to the end | |

## 5. Tests

| Test file | Change |
| --- | --- |
| `notificationsPage.test.jsx` -> `notificationsPanel.test.jsx` | Same cases against the panel, plus "Load more" and the `/notifications` redirect |
| `swapDestinations.test.jsx` | Removed; its cases moved into `swapRequests.test.jsx` (list of groups, viewing a group's week, term from the URL, groups still visible while a request is open) |
| `mySchedule.test.jsx` | Week and courses found by region; new: total and per-course credit hours, a course without classes, a class opens the course details |
| `studentHub.test.jsx` | New: tabs per role, tab in the URL, draft button rule |
| `createDraft.test.jsx` | New: `?studentId=` looks the student up at once |
| `appLayoutNav.test.jsx` | Offering pages highlight one "Course offerings" link; no Back button |
| `students.test.jsx`, `advisingStudents.test.jsx`, `slotChangeReviews.test.jsx` | Open the "Filters" panel before using a filter that is now in it |
| `mandatoryRemovalsPage.test.jsx`, `openSwapRequestsQa.test.jsx` | Expect the new group / tab and the merged swap page |

## 6. Files removed

`client/src/pages/notifications/NotificationsPage.jsx`, `client/src/pages/profile/ProfilePage.jsx`,
`client/src/pages/swapDestinations/SwapDestinationsPage.jsx`, `client/tests/notificationsPage.test.jsx`,
`client/tests/swapDestinations.test.jsx`. `components/ScheduleHeader.jsx` and `components/RegisteredCoursesTable.jsx`
are no longer used by any page but were left in place.

## 7. Not done yet (from the plan)

- A "Compare with my schedule" toggle on Swap groups.
- Hovering a course chip on My schedule does not highlight its classes yet.
- On phones the timetable scrolls sideways (sticky day column) instead of turning into a list per day.
- A "Request a slot change" button inside the course details dialog for advising students.
- The age of a request ("submitted 3 days ago") in the request details headers.

## 8. Reverting a piece

Each piece is in its own files, so it can be reverted alone with `git checkout dev -- <files>`:

- Back button: `layouts/AppLayout.jsx` (also reverts the tab strip and sidebar changes in that file).
- Tab groups and hidden pages: `layouts/navItems.js`, the `areas/*.jsx` files, `layouts/AppLayout.jsx`.
- FilterBar: `ui/FilterBar.jsx` plus the three list pages and the three test files in sections 3 and 5.
- Timetable axes: `ui/Timetable.jsx`.
- Notifications popover: `components/NotificationBell.jsx`, `components/NotificationsPanel.jsx`, `App.jsx`, and restore `NotificationsPage.jsx` with its test.
- Home: `pages/HomePage.jsx`, `pages/home/*`, `areas/pendingWork.jsx`.
- Swap groups: `pages/swapRequests/NewSwapRequestPage.jsx`, `areas/swapRequests.jsx`, `App.jsx`, and restore `SwapDestinationsPage.jsx` with its test.
- Student hub: `components/StudentHub.jsx`, `components/StudentScheduleView.jsx`, `utils/studentHub.js`, both details pages.
