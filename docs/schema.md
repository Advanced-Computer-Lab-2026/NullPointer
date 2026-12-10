# Database schema (MongoDB / Mongoose)

This is the agreed design of the database. Models live in `server/src/models/` (one file per model, file name = model name).
**Rule: if you add or change a model, update this file in the same pull request**, and mention it in the PR description
so the others notice.

Status: **built** = exists in the repo now. **planned** = will be created by whoever implements the requirements listed.
The planned field lists are a starting point, not a contract: change them when a requirement needs it, but check the
"shared collections" below first, because other people read those fields.
Sprint 2 collections are specified in "Sprint 2 design (contract)" below; for those, the field lists are a contract.

## Conventions

- Model names are singular PascalCase (`Course`), fields are camelCase, references store an ObjectId (`ref: 'User'`).
- Every schema uses `{ timestamps: true }` (gives `createdAt` and `updatedAt`).
- **Deactivate, never delete** accounts, advisors and history (`isActive`, status fields). The workbook asks for history to be kept.
- Enum values (roles, majors, seasons, slot types...) live in `server/src/config/constants.js`, never typed inline in several places.
- Timetable times are `"HH:mm"` strings, days are `Saturday` to `Thursday`. Academic-term dates and deadlines are full MongoDB `Date` instants, serialized as UTC ISO timestamps; they are not timetable time-of-day strings.
- Seed data for your collections goes in `server/seeds/NN-name.seed.js`.
- Sprint 2 request models (swap, slot change, extra hours, graduation plan and so on) follow the conventions in "Sprint 2 design (contract)".

## Collections

### Built

| Model | Purpose | Key fields | Used by (REQ) |
|---|---|---|---|
| `User` | Login identity for all 5 roles. Students use `@student.guc.edu.eg`, staff `@guc.edu.eg`. Updated with password comparison safety, account status flags (`isActive`, `status`), and password reset token tracking. | `email` (unique), `passwordHash` / `password` (hidden by default), `fullName`, `role`, `isActive`, `status`, `resetToken`, `resetTokenExpires` | 001-005, 010, everything that needs "who is logged in" |
| `Student` | Academic profile of a student, 1:1 with a `User` whose role is a student role. | `user`, `studentId` (unique), `faculty`, `major`, `currentSemester`, `gpa`, `completedHours`, `academicStanding`, `advisingReasons[]`, `advisor` (-> User), `groupNumber`, `workflowStatus`, `blockingStep` (what the workflow is waiting on; set by services only), `probationStreak` (semesters in a row ended on probation, default 0), `lastStandingTerm` (-> Term, the last semester counted), `probationWarningSentAt` (the REQ-118 email of the current streak) | 004, 006-009, 014-015, 030, 050-053, 118 |
| `Preference` | An advising student's ranked scheduling preferences for one term. Submitting again updates it. | `student` (-> Student), `term`, `items[]` (embedded, sorted: `priority` 1 = most important, `type` from `PREFERENCE_TYPES`, then `day` / `startTime` + `endTime` / `groupNumber` + optional `courseCode`, `slotType` depending on the type), `note`, `submittedAt`, `revision`; unique on student + term | 057, 058 |
| `AdvisingSchedule` | An advising student's schedule for one term, built by an Advisor or Coordinator. Normal students' standard schedules are in `Schedule` instead. | `student` (-> Student), `term`, `status` (`draft` -> `ready_for_review` -> `processed`, from `ADVISING_SCHEDULE_STATUS`; reopening returns it to `draft`), `entries[]` (embedded: `offering`, `courseCode`, `slotType`, `slotId`, `week` A/B/null, `isMandatory`), `mandatoryCourses[]` (course codes chosen as mandatory in REQ-063; the source of truth, since a slot save rebuilds `entries[]`), `createdBy`, `updatedBy`, `processedBy` (-> User), `processedAt`, `version` (1 for a new schedule, +1 at every reopening; a missing value counts as 1), `reopenedBy` (-> User), `reopenedAt`, `reopenReason` (the latest reopening, max 500), `reopenings[]` (every reopening: `reason`, `by` -> User, `at`, oldest first); unique on student + term. **Seats:** a saved draft holds one seat in each slot of `entries[]` (`Offering.slots.assignedCount`); saving gives back the seats of removed slots and takes the seats of new ones in one transaction (`advisingSeats.js`). `seatsHeld` (true once every slot of `entries[]` holds its seat; missing on schedules saved before REQ-076, which hold none: their first save or Ready for Student Review takes them all, and `server/scripts/hold-advising-seats.js` takes those of old Ready and Processed schedules). **Reopening (REQ-082):** before the advising deadline the assigned Advisor or the Coordinator can reopen; after it only the Coordinator can reopen and edit the reopened draft (slots, mandatory courses and other courses alike, `draftAccess.js`) | 062, 074-082, and read by 031-033, 049 |
| `RevokedToken` | A login token that was logged out. `authenticate` rejects every token listed here. Rows delete themselves when the token would have expired anyway (TTL index). | `jti` (the token's unique id, unique), `user`, `expiresAt` | 003, every protected endpoint |
| `Course` | Catalogue entry (electives included). The administrator creates, views and edits courses. | `code` (unique, matches `COURSE_CODE_REGEX`, e.g. `CSEN 102`), `name`, `creditHours`, `lectureHours`, `tutorialHours`, `labHours`, `type` (core/elective/huma), `majors[]`, `recommendedSemesters[]` (`{ major, semester 1-10 }`), `offeringSeasons[]`, `prerequisites[]` (course codes) | 018-020 (021 and 128 still to come); read by 022-029 and 054-056 |
| `Notification` | An in-app notification for one user. Never deleted, only marked as read. | `user`, `type` (general/account/advising/schedule), `title`, `message`, `ref` (optional `kind` + `id` of the related record), `isRead`, `readAt` | 005, and every feature that notifies a user (Sprint 2: 117-120) |
| `Term` (**built**) | An academic term with its dates and deadlines. | `academicYear`, `season` (Winter/Spring/Summer), `termStart`, `termEnd`, `teachingStart`, `teachingEnd`, `advisingDeadline`, `swapDeadline`; unique on year + season | 016, 017 |
| `Offering` | A catalogue course offered in one academic term, with embedded teaching slots. | `course` (-> Course), `term` (-> Term), `instructors[]` (names), `eligibleGroups[]`, `isPublished`, `slots[]`; unique on course + term | 022 (USS-35), 023, 025, 026, 027 |
| `ScheduleTemplate` | Standard weekly schedule of one normal-student group (term + major + semester + group), built by the Coordinator from published offerings. **This is the version in use; it extends the planned `slotIds[]` design without breaking it.** | `term`, `major`, `semester`, `groupNumber`, `status` (`draft`/`published`), `courses[]` (`offering` + `slots[]` of `slotId` and nullable `week` `A`/`B` for an every-other-week session, `null` = weekly; `slotIds[]` is still stored and kept in sync automatically, and data sent with only `slotIds[]` is saved as all weekly), `createdBy` (-> User, optional); unique on term + major + semester + group. Rules and the edit lock: design decision 11 | 028, 029, 030 |
| `Schedule` | A student's schedule for one term. | `student`, `term`, `status`, `groupNumber`, `template` (-> ScheduleTemplate); the sessions are derived from the template, not stored as `entries[]`; unique on student + term | 030-034, 049 |
| `AcademicRecord` | One row per course attempt (history, transcript, failed courses). A makeup is its own row (`sitting`). | `student` (-> Student), `course`, `courseName`, `creditHours`, `academicYear`, `season`, `sitting` (regular/first_makeup/second_makeup), `status` (passed/failed/current/unattended), `grade` (required for passed/failed), `gradePoint`; unique on student + course + year + season + sitting | 054-056, 061 |
| `Wallet` | One wallet per advising student. The balance changes only together with a `WalletTransaction` row. | `student` (-> Student, unique), `balance` (min 0) | 089; future writers 091, 102 |
| `WalletTransaction` | One refund credit or payment debit on a student's wallet. Rows are never edited or deleted. | `student` (-> Student), `type` (credit/debit), `amount` (min 1), `balanceAfter` (min 0), `description`, `related` (optional `kind` + `id` of the request or payment); index on student + createdAt | 089; future writers 091, 102 |
| `Advisor` (**built**) | An advisor User added to / removed from the advising system. | `user` (unique -> User), `status` (`active`/`removed`), `addedBy` (-> User), `addedAt`, `removedAt`; timestamps and indexes on status | 011-013 |
| `CalendarConnection` (**built**) | A student's OAuth link to Google Calendar and the events the app made there (REQ-116). Never the calendar password. | `user` (-> User), `provider` (`CALENDAR_PROVIDERS`), `accountEmail`, `tokens` (`access`, `refresh` encrypted by `utils/tokenCrypto.js`, `expiresAt`, `scope`; `select: false`), `calendarId` (`primary`), `connectedAt`, `lastSyncedAt`, `needsReconnect`, `syncingUntil` (sync lock), `events[]` (`key` = `term:offering:slot:week`, `externalId`); unique on user + provider | 116 |
| `AdvisorAssignment` (**built**) | Append-only history of which advisor had which student. | `student` (-> Student), `advisor` (-> Advisor), `assignedBy` (-> User), `assignedAt`, `unassignedAt` (empty = current); timestamps and indexes for current student/advisor assignments | 014, 015 |
| `ExtraHoursRequest` (**built**) | An Advisor's request for extra credit hours for an advising student in one term, then the Coordinator's decision, then the student's settlement. Built to the Sprint 2 contract below; details in "Implemented extra-hours request contract". | `student`, `term`, `advisingSchedule` (optional), `requestedBy` (-> User), `courses[]` (`course` -> Course, `courseCode`, `hours`, `isRepeat`, `rate`, `subtotal`), `totalHours`, `totalCost`, `eligibility`, `status` (`EXTRA_HOURS_DECISION`), `decidedBy`, `decidedAt`, `responseNote`, `settlement` (`status`, `option`, `method`, `financialRecord`), `history[]`, `bachelorProject`, `projectHours`; indexes on student + term + status, status + createdAt, requestedBy + createdAt | 083-087, 095, 096, 120; later 088, 090-097 |
| `GraduationPlan` (**built**) | An advisor's plan that puts every remaining course of an advising student in Winter, Spring or Summer. The advisor chooses each course's term; the server only checks the choice. A draft is visible only to its `advisor`. | `student` (-> Student), `advisor` (-> User, the creator), `status` (`GRADUATION_PLAN_STATUS`: `draft`, `submitted`, `accepted`), `terms[]` (embedded: `order`, `season`, `semester`, `courseCodes[]`, `creditHours`; at most 3, the next Winter, Spring and Summer; empty terms are not stored, order and hours are always worked out by the server), `exitExamRequest` (-> ExitExamRequest, empty unless the advisor marked it and its course is a failed remaining course not placed in a term), `submittedAt`, `decidedBy` (-> User), `decidedAt`, `responseNote`, `history[]` (append-only: `status`, `by`, `at`, `note`); unique on student + advisor while the status is `draft` (one draft per advisor and student) or `submitted` (one submitted plan per advisor and student), and unique on student while the status is `accepted` (one accepted plan per student, REQ-113; acceptance checks the plan again on the student's record). REQ-114 reads the student's accepted plan through GET `/api/my-graduation-plan` (accepted status only). Rules: [Graduation plans](PROJECT_STRUCTURE.md#graduation-plans-req-103-to-req-106) | 103-106; later 107, 110-114 |
| `ExitExamRequest` (**built**) | An advisor's request to cover the one remaining failed course with an exit exam, then the Coordinator's decision. REQ-108 creates it (`POST /api/exit-exam-requests`), REQ-109 decides it (`/api/exit-exam-reviews`), REQ-103 and 107 read an `approved` request. Unique on `student` while the status is `approved` (partial index: at most one approved exit exam per student). | `student` (-> Student), `advisor` (-> User), `courseCode`, `reason`, `status` (`EXIT_EXAM_STATUS`: `pending`, `approved`, `rejected`), `decidedBy` (-> User), `decidedAt`, `responseNote`, `history[]` (append-only: `status`, `by`, `at`, `note`) | 108, 109, 115; read by 103 |
| `MandatoryRemovalRequest` | An advisor's request to remove one mandatory course of an advising student for one term; the Coordinator decides (REQ-069). | `student` (-> Student), `term`, `courseCode`, `reason` (`MANDATORY_REMOVAL_REASONS`), `note`, `requestedBy` (-> User), `status` (`MANDATORY_REMOVAL_STATUS`), `decidedBy`, `decidedAt`, `decisionNote`, `history[]` (`requested`, `approved`, `rejected`); unique on student + term + course while `pending`; index on status + createdAt | 064-069 |
| `ScheduleActivity` (**built**) | Append-only log of processing and reopening an advising schedule (REQ-123 to 126). Written only through `recordScheduleActivity()` (`scheduleActivity.service.js`), which never throws and is called after the schedule is saved. | `student` (-> Student), `studentId` (snapshot of the GUC ID, for display and search), `term`, `schedule` (-> AdvisingSchedule), `action` (`SCHEDULE_ACTIVITY_ACTIONS`), `version` (starts at 1; processed = 1 + earlier reopenings, a reopening opens the next version), `performedBy` (-> User), `staffName`, `staffEmail`, `staffRole` (snapshots taken at the time), `reason` (required for `reopened`), timestamps; indexes on student + createdAt, action + createdAt, createdAt | 081, 082, 123-126 |
| `FinancialRecord` (**built**) | One payment attempt, deferred charge or reversal of an extra-hours request (REQ-097 created it). Never card numbers, CVVs or gateway passwords. | `student` (-> Student), `request` (-> ExtraHoursRequest), `option` (`SETTLEMENT_OPTIONS`), `method` (`PAYMENT_METHODS`; empty for a deferral), `amount` (min 1), `status` (`FINANCIAL_RECORD_STATUS`), `transactionRef` and `deferredChargeRef` (each unique when set), `installment` (`label`, `dueDate`), `paidAt`, `failureReason` (REQ-093: the gateway's message for a failed card payment), `reversal` (`by`, `at`, `reason`, `walletTransaction`); indexes on student + createdAt and on request | 097; writers 091, 092, 093, 102; read by 094, 098-101, 127 |
| `CancellationRequest` (**built**) | REQ-102: an advising student's request to cancel a `paid` or `deferred_to_next_installment` extra-hours request, decided by the Coordinator or Administrator (decision 25). | `student` (-> Student), `request` (-> ExtraHoursRequest), `financialRecord` (-> FinancialRecord, the record that settled it when asked), `reason` (the student's, required, max 500), `requestedBy` (-> User), `status` (`CANCELLATION_REQUEST_STATUS`: `pending` -> `approved`, `rejected` or `withdrawn`), `decidedBy`, `decidedAt`, `decisionNote` (required to reject, max 500), `history[]` (`action` requested/approved/rejected/withdrawn, `by`, `at`, `note`; append-only). Unique `{ request }` while `pending`; indexes `{ status, createdAt }` and `{ student, createdAt }`. |
| `ExamSchedule` (**built**, Sprint 3) | The final exam timetable of one term: generated from the counted enrolments, adjusted by the Coordinator, published to students. See "Implemented exam schedule contract". | `term` (-> Term, unique), `status` (`EXAM_SCHEDULE_STATUS`: `draft`, `published`), `settings` (`startDate`, `endDate` date-only at UTC midnight, `excludedWeekdays[]` weekday names, `excludedDates[]`, `periods[]` 1-4 `{ startTime, endTime }`, `seatsPerPeriod` or null, `rooms[]` `{ name, capacity }`), `exams[]` (embedded with `_id`: `offering` (-> Offering), `course` (-> Course), `courseCode`, `courseName`, `date`, `period` (index into `settings.periods`), `studentCount`, `locked`, `rooms[]` `{ name, seats }`, `unseated`), `summary` (counts and timetable quality), `seed`, `version` (+1 at every generation), `enrolmentHash`, `generatedBy`, `generatedAt`, `updatedBy`, `publishedBy` (-> User), `publishedAt` | Sprint 3 final exam schedule |

### Planned (Sprint 1): closed

All Sprint 1 models are built (see "Built"), including `Preference`. `PasswordResetOtp` is not built: the reset fields are on `User`
(see its row). Delete this note if REQ-002 ever needs a separate collection.

### Implemented Term contract (REQ-016/017)

`server/src/models/Term.js` defines the `Term` model (MongoDB collection `terms`). Creation requires exactly the eight business fields listed below; Mongoose also supplies `_id`, `createdAt` and `updatedAt`.

| Field                          | Stored type / rule                                                                                    |
| ------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `academicYear`                 | Required trimmed string, consecutive four-digit years in `YYYY/YYYY` format, for example `2026/2027`. |
| `season`                       | Required string from `TERM_SEASONS`: `Winter`, `Spring`, `Summer`.                                    |
| `termStart`, `termEnd`         | Required `Date` instants for the academic term start/end.                                             |
| `teachingStart`, `teachingEnd` | Required `Date` instants for teaching start/end.                                                      |
| `advisingDeadline`             | Required `Date` instant for the advising deadline.                                                    |
| `swapDeadline`                 | Required `Date` instant for normal-student whole-schedule swaps.                                      |

The compound unique index `{ academicYear: 1, season: 1 }` prevents duplicate identities, including when either identity field is updated. The index must exist in the target database before serving writes. Input validation requires valid ISO calendar timestamps with a time and explicit `Z` or `+/-HH:mm` timezone; impossible calendar dates are rejected. Dates are stored as instants and returned in UTC, retaining millisecond precision rather than the submitted textual offset.

There are exactly six date/deadline fields. No chronological ordering, containment, term-overlap or future-only constraint is imposed. An administrator may update any of the eight fields, including an expired deadline. Atomic partial updates preserve omitted fields and `_id`, run model validators and maintain `updatedAt`. Changing a deadline does not retroactively change past actions or workflow/request statuses.

Dependent advising and swap services must read the current stored term and call `assertDeadlineOpen()` from `server/src/utils/deadline.js` immediately before the affected mutation. The exact deadline instant is allowed; strictly later actions receive `403`. Missing or invalid stored deadline dates fail closed with `TypeError`. The guard does not restrict term administration or read-only actions. Advising/swap action endpoints and their authorization/atomicity are the responsibility of those separate requirement owners; supplying the term and guard does not claim those workflows are implemented.

### Implemented Offering contract (REQ-022 / REQ-023 / USS-35)

`server/src/models/Offering.js` defines MongoDB collection `offerings`. The administrator
creates an offering through `POST /api/offerings`. The service resolves existing Course
and Term records; it does not create or modify either dependency. Academic year and
season belong to the referenced Term rather than duplicate Offering fields.

| Field                           | Stored type / rule                                                                                                                                                             |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `course`, `term`                | Required ObjectId references to `Course` and `Term`; HTTP input requires 24-character hexadecimal IDs.                                                                         |
| `instructors`                   | Required nonempty array of trimmed nonempty names. Names are the current contract because no instructor reference model exists.                                                |
| `eligibleGroups`                | Required nonempty array of `{ major, semester }`. Major uses `MAJORS`: `CS` or `DMET`; semester is an integer from 1 through 12. Embedded groups have timestamps and no `_id`. |
| `isPublished`                   | Required Boolean. The HTTP body must contain an actual Boolean; the UI initially selects false.                                                                                |
| `slots`                         | Required nonempty array of embedded teaching groups. Any nonempty combination of lecture, tutorial and lab is accepted, including lab-only.                                    |
| `_id`, `createdAt`, `updatedAt` | Supplied by Mongoose for the offering; each slot also receives its own identifier and timestamps.                                                                              |

| Slot field             | Stored type / rule                                                                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `type`                 | Required `lecture`, `tutorial` or `lab` from `SLOT_TYPE_VALUES`.                                                                                       |
| `groupNumber`          | Required positive safe integer.                                                                                                                        |
| `day`                  | Required `Saturday`, `Sunday`, `Monday`, `Tuesday`, `Wednesday` or `Thursday`.                                                                         |
| `startTime`, `endTime` | Required zero-padded 24-hour `HH:mm` strings, `00:00` through `23:59`; end must be strictly after start on the same day.                               |
| `room`                 | Required trimmed nonempty string.                                                                                                                      |
| `maxCapacity`          | Required positive safe integer.                                                                                                                        |
| `assignedCount`        | Server initializes this to zero. Stored values must be nonnegative integers no greater than maximum capacity. Creation input cannot supply this field. |
| `remainingCapacity`    | Serialized virtual equal to `maxCapacity - assignedCount`; not stored or accepted in creation input.                                                   |

The unique index `{ course: 1, term: 1 }` prevents duplicate course/term offerings,
including concurrent creation. Ensure the index exists in the target database before
serving writes. Offering creation writes the offering and its slots together in one
document. It does not infer eligibility, required slot types or capacities from catalogue
hours or recommended semesters. Catalogue major codes (`CSEN`, `DMET`) and recommended
semesters (1-10) remain distinct from offering eligibility (`CS`, `DMET`, semesters 1-12).

REQ-023 adds administrator-only reads. `GET /api/offerings` requires a valid selected
term and returns its published and unpublished offerings with populated Course and Term
records plus pagination metadata. `GET /api/offerings/:offeringId` returns one populated
offering. Hydrated slot serialization includes `remainingCapacity`, calculated from the
stored maximum and assigned count. The client selects a stored term by academic year and
season, then selects an offering from that term's list; it never accepts a manually typed
identifier for this flow.

`getPublishedOfferingForTerm(offeringId, termId)` loads an offering in the selected term,
returns 404 for missing/wrong-term offerings and 403 for unpublished ones. Schedule
template selection filters to published offerings, and the assignment service also checks
publication in its atomic seat update. See [REQ-22.md](REQ-22.md) and [REQ-23.md](REQ-23.md)
for API contracts and verification.

REQ-026 deletes offerings and slots for real (no soft delete): it is only allowed while no
student is assigned, so no history is lost; hiding an offering that should stay on record is
REQ-027's unpublish. An offering is refused (409) while any slot has `assignedCount > 0`; a
slot is refused (409) while it has assigned students, and the last slot is refused (400)
because an offering needs at least one. The delete query repeats these conditions
(`deleteOne` with no slot above 0, `updateOne` + `$pull` with the slot at 0 and `slots.1`
present), so a concurrent assignment cannot slip through. Both are also refused (409) while a
`ScheduleTemplate` (draft or published) picked the offering or slot (`courses.offering`, or
`courses.slots.slotId` / old `courses.slotIds`); the message names the templates, and the
coordinator removes the pick first. This check is not atomic with the delete. Editing an offering
or a slot is REQ-025 (below).

REQ-027 changes only `isPublished`, through `PATCH /api/offerings/:offeringId/publication`.
Publishing is always allowed. Unpublishing is refused (409) while any slot has
`assignedCount > 0`: a processed schedule has taken those seats, and an unpublished offering
is invisible to scheduling, so it would invalidate the schedule. The update repeats the
condition in its filter (`'slots.assignedCount': { $not: { $gt: 0 } }`) and treats
`matchedCount === 0` as a concurrent assignment (409). Unpublishing is also refused (409) while a
`ScheduleTemplate` (draft or published) picked the offering (`courses.offering`), as for REQ-026: the
template could no longer be published or have students assigned. The message names the templates.

REQ-025 edits an offering or one slot in place; no field is added to the model.
`PATCH /api/offerings/:offeringId` may change `instructors` (nonempty list of names) and/or
`eligibleGroups` (nonempty list of `{ major, semester }`); fields not sent are kept. `course`
and `term` are refused (400) because they would make it a different offering, `isPublished`
because it is REQ-027's endpoint, and `slots` because slots are edited one at a time.
`PATCH /api/offerings/:offeringId/slots/:slotId` may send any of `type`, `groupNumber`, `day`,
`startTime`, `endTime`, `room` and `maxCapacity`; only those fields are `$set`, and
`assignedCount` / `remainingCapacity` are refused (400). The slot rules, in order
(`updateSlot` and `checkPickedSlotMove` in `offering.service.js`):

1. The offering and the slot must exist (404).
2. The saved slot merged with the sent fields must have `startTime < endTime` (400), so one
   time can be sent alone.
3. `maxCapacity` can't go below `assignedCount` (409). The update filter repeats it
   (`slots: { $elemMatch: { _id, assignedCount: { $lte: maxCapacity } } }`) and treats
   `matchedCount === 0` as "the slot changed meanwhile" (409).
4. The `ScheduleTemplate`s of the offering's term, draft and published, that picked the slot
   are found. A slot no template picked is not checked further (like creation).
5. A picked slot keeps its `type` and `groupNumber` (409), because templates picked it as that
   session and group.
6. A picked slot whose day, time or room changes must not clash (409):
   - in every template that picked it, with another session of that template, except two
     every-other-week sessions of the same type in different weeks (design decision 11);
   - with any other slot picked by a template of the term in the same room (compared ignoring
     case and spaces) at an overlapping time, unless the two are only used in opposite weeks
     (A and B).

Overlap means same day and `aStart < bEnd && bStart < aEnd`, so touching times don't clash.
Template picks are read from `courses[].slots[]` (`slotId`, `week`); old data with only
`slotIds[]` counts as weekly. Known gaps: room clashes are only checked between template-picked
slots (creation and REQ-028 template picks don't check rooms); slots used by
`AdvisingSchedule.entries` are not checked, so changing the type of such a slot leaves the
entry's copied `slotType` stale (advising workflow, Sprint 2); instructor clashes are out of
scope.

REQ-025 can also add one slot to an existing offering: `POST /api/offerings/:offeringId/slots`
takes the creation slot fields and `$push`es the slot with `assignedCount: 0`. A new slot has no
students and no template has picked it, so the capacity and clash rules don't apply (like
creation). Eligible groups and slots must stay distinct, as on creation: the model and the Joi
schemas refuse a repeated `{ major, semester }` and a repeated slot (same type, group number, day,
start, end and room), `updateSlot` refuses an edit that turns a slot into a copy of another, and
`addSlot` refuses a copy of an existing slot (400 "Slots must be distinct"). The `addSlot` update
filter repeats the duplicate rule (`slots: { $not: { $elemMatch: ... } }`), so the same slot
added twice at once is saved only once.

### Implemented Schedule contract (REQ-030)

`server/src/models/Schedule.js` defines collection `schedules`: one standard schedule per normal student per term.
Advising-student schedules are not stored here; they get their own model with a different name.

| Field         | Stored type / rule                                                                                                                                                      |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `student`     | Required ObjectId reference to `Student`.                                                                                                                               |
| `term`        | Required ObjectId reference to `Term`.                                                                                                                                  |
| `status`      | Required; `processed` for every standard schedule (workbook: "a student's processed schedule is created from the assigned group's published template").                 |
| `groupNumber` | Required positive integer: the assigned group.                                                                                                                          |
| `template`    | Required ObjectId of the group's published `ScheduleTemplate`. REQ-029 (schedule template updates) locks a template against edits once any schedule references it here. |

- The schedule does not copy sessions. `getScheduleSessions(schedule)` in `server/src/services/scheduleSessions.service.js` returns `[{ offering, courseCode, slotType, slotId, week, day, startTime, endTime, room }]` from the template picks and `Offering.slots` (`week` `A`/`B`, `null` = weekly). Readers (REQ-031/032/033/049) call it instead of reading templates themselves.
- Only active normal students whose `major` and `currentSemester` match the template can be assigned, and only to a published template.
- Seats follow design decision 2: every slot of the template is taken atomically, all or nothing, and a full slot blocks that student (409). Reassigning takes the new seats first, then releases the old template's seats; a slot both templates use keeps its seat. Each seat is taken only while its offering is published: publication is part of the atomic seat update, so an offering unpublished meanwhile gives 409 and nothing is assigned. Every picked offering must also belong to the template's term.
- On success the service sets `Student.groupNumber` and `Student.workflowStatus` = `Schedule Assigned` (design decision 6).
- Auto-assign places only students without a schedule in that term, each in the least-full published group; it never moves an assigned student. Moving a student is a manual reassign.

### Implemented Wallet contract (REQ-089)

`server/src/models/Wallet.js` and `server/src/models/WalletTransaction.js` define collections `wallets` and `wallettransactions`.

| Field | Stored type / rule |
| --- | --- |
| `Wallet.student` | Required ObjectId reference to `Student`; unique, so a student has at most one wallet. |
| `Wallet.balance` | Required number, default 0, never below 0. |
| `WalletTransaction.student` | Required ObjectId reference to `Student`. |
| `WalletTransaction.type` | Required `credit` (refund) or `debit` (payment) from `WALLET_TRANSACTION_TYPE_VALUES`. |
| `WalletTransaction.amount` | Required number, at least 1. Always positive; `type` gives the direction. |
| `WalletTransaction.balanceAfter` | Required number, never below 0: the wallet balance right after this transaction. |
| `WalletTransaction.description` | Required trimmed string, at most 200 characters. |
| `WalletTransaction.related` | Optional `{ kind, id }` pointing at the request or payment that caused the transaction, for example `{ kind: 'ExtraHoursRequest', id }`. Empty in Sprint 1. |

- REQ-089 is read-only: `GET /api/wallets` (advising students only) returns the logged-in student's `balance` and `transactions`, newest first. A student without a wallet gets balance 0 and an empty list; reading never creates a wallet.
- Features that move money (Sprint 2: wallet payment and refunds) must update `Wallet.balance` and insert the `WalletTransaction` together, with `balanceAfter` equal to the new balance, and should fill `related` with the request or payment that caused it.
- Amounts are in EGP (the workbook prices extra hours in EGP). Demo data: `server/seeds/06-wallets.seed.js` (3 advising students).

### Implemented calendar sync contract (REQ-116)

`server/src/models/CalendarConnection.js` defines collection `calendarconnections`. Decided by the owner (Khalid): **Google Calendar** is the supported
provider (`outlook` stays in `CALENDAR_PROVIDERS`; its endpoints answer 400 "not supported yet"). Setup: `docs/CALENDAR_SETUP.md`.

- **OAuth only.** The student signs in on Google's page (authorization-code flow, scopes `openid email calendar.events`, offline access).
  The `state` is a 10-minute JWT bound to the student and provider. Google returns to `CLIENT_URL/my-schedule`; the page posts
  `{ code, state }` to `POST /api/calendar/google/connect`. No password is accepted (the body refuses any `pass*` field) or stored.
- **Tokens** are AES-256-GCM encrypted with a key derived from `JWT_SECRET` and hidden by default. An expired access token is refreshed;
  a refused refresh sets `needsReconnect` and the student connects again.
- **Sync** (`POST /api/calendar/google/sync`) reads only the **processed** schedule (`getMyProcessedScheduleForExport`, REQ-049 rules; 409
  otherwise). `calendarEvents.js` makes one recurring event per session in `UNIVERSITY_TIMEZONE` (`Africa/Cairo`): first occurrence on
  the first matching weekday from `teachingStart`, `RRULE:FREQ=WEEKLY;INTERVAL=1` (`2` for week A/B, week A = teaching week 1),
  `UNTIL` = end of the last teaching day. Summary = course code, name and slot type; location = room; description adds group, time,
  instructors (when present) and term. A sync updates the events in `events[]`, recreates ones deleted in Google, creates new ones and
  deletes the ones whose session is gone. Progress is saved even if Google fails half-way; `syncingUntil` stops two syncs at once.
- **Disconnect** (`DELETE /api/calendar/google`) deletes the app's events, revokes the token and deletes the connection (also when Google
  cannot be reached; the reply counts the events left).
- `GET /api/calendar` gives the status per provider, including `changedSinceSync` (schedule `updatedAt` after `lastSyncedAt`).
- Every endpoint: Normal and Advising Students only. No notification event and no workflow rule (syncing is not a workflow step).
- No seed: tokens need a real Google sign-in.

### Implemented extra-hours request contract (REQ-083 to 087, 095, 096, 120)

`server/src/models/ExtraHoursRequest.js` defines collection `extrahoursrequests`, following the `ExtraHoursRequest` row of "New
collections" below. Routes `server/src/routes/extra-hours.routes.js` (mounted at `/api/extra-hours`), service
`services/extraHours.service.js`, client `api/extraHours.js` and `src/areas/extraHours.jsx`. Owner: Eslam. The advising-schedule
model, routes and service are not changed, except that `processingBlockers()` (REQ-081) asks this service.

| Field | Stored type / rule |
| --- | --- |
| `student`, `term`, `requestedBy` | Required references to `Student`, `Term` and the Advisor's `User`. |
| `advisingSchedule` | Optional reference to the student's `AdvisingSchedule` for the term, when a draft exists. |
| `courses[]` | At least one; no `_id`. `course` (-> Course), `courseCode` (copied), `hours` (the catalogue `creditHours`), `isRepeat` (true when the student has a `failed` or `unattended` `AcademicRecord` for the course), `rate` (`EXTRA_HOURS_RATES`: 1000 repeated, 800 new, EGP per hour), `subtotal` (`hours x rate`). |
| `totalHours`, `totalCost` | Sums of `courses[].hours` and `courses[].subtotal`, whole hours and whole EGP. |
| `bachelorProject`, `projectHours` | REQ-060 (decision 22): `true` and the bachelor project's credit hours when the request holds the courses taken with the bachelor project; `false` and `0` otherwise. In this mode every course hour is an extra hour (`hoursAboveAllowance` = the course hours, so the "fits within the allowance" rule does not apply), `projectHours` count towards the 34-hour maximum, and approval checks them again. Only the bachelor project service sets this mode; the route body cannot. |
| `eligibility` | Each REQ-083 rule as checked when the request was made: `notOnProbation`, `graduatingWithinYear`, `allowance` (`allowedCreditHours(student)`, `null` when the semester has none), `scheduledHours` (hours in the term's draft), `otherExtraHours` (the student's other active requests), `projectedHours`, `maximumHours` (34), `hoursAboveAllowance`, `hoursAboveAllowanceLimit` (3, or `null` when graduating within one year), `passed`. |
| `status` | `EXTRA_HOURS_DECISION`, default `pending`. `pending` -> `approved` or `rejected` (REQ-087), or `pending` -> `withdrawn` (REQ-096). |
| `decidedBy`, `decidedAt`, `responseNote` | The decision fields (Sprint 2 convention). `responseNote` is required for a decision, at most 500 characters. A withdrawal sets only `decidedAt`. |
| `settlement` | Empty until approved: `status` (`SETTLEMENT_STATUS`), `option` (`SETTLEMENT_OPTIONS`), `method` (`PAYMENT_METHODS`), `financialRecord` (-> FinancialRecord). Approval sets `status` = `awaiting_payment_choice`; the settlement flow (REQ-090 to 095) writes the rest. |
| `history[]` | Append-only, no `_id`: `status` (a decision or a settlement status), `by` (-> User), `at`, `note`. The request adds `pending`; a decision adds `approved` or `rejected` with the note; approval also adds `awaiting_payment_choice` at the same moment with no `by` (it starts automatically). The settlement flow must `$push` each settlement status it sets. Never edit or remove an entry. |

- **Hours rules (REQ-083).** All numbers come from `CREDIT_HOUR_LIMITS` and `allowedCreditHours(student)` from
  `services/creditRules.service.js` (REQ-059, decision 19). Each course counts once across the draft and the student's active requests
  (`pending`, or `approved` and not `cancelled` or `refunded`). With `projected = draft hours + other active requests + this request`
  and `above = projected - allowance`, a request is refused when: the student is on probation (REQ-059 GPA rule or
  `academicStanding: 'Probation'`); `projected` is over 34; the courses fit within the allowance (`projected <= allowance`: add them to
  the draft instead); or the student is not graduating within one year and `above` is over 3. A course must exist, be published in the
  term, not be passed, and not already be in the draft or another active request. "Graduating within one year" is provisional, see
  "Open questions". In the student's bachelor term (decision 22) a normal request is refused; the bachelor project's own request
  (bachelor-project mode) counts the project's hours in `projected` and every course hour in `above`.
- **Race-safe.** The request and the approval run inside `runInTransaction()`: they first write the student document (`$currentDate:
  updatedAt`), so two at the same time conflict and MongoDB retries the second, which then sees the first. Decisions and withdrawals
  update only with the filter `status: 'pending'`, so a request is decided or withdrawn once.
- **Endpoints** (all need a login; the role is checked on the server):

| Method and path | Who | What |
| --- | --- | --- |
| `GET /students/:studentId/options` | the student's assigned Advisor | REQ-083: the term's requestable courses (`id`, `code`, `name`, `hours`, `isRepeat`, `rate`) and the student's `eligibility` picture. |
| `POST /students/:studentId` | the student's assigned Advisor | REQ-083: body `{ termId?, courseIds }` (1-10 distinct). Hours, repeat flag and price are worked out by the server. 201. |
| `GET /` | Coordinator, Advisor, advising student | REQ-084/085/086/095: `parsePage` + `paginate`, reply `{ items, meta }`, newest first. Filters (combined): `studentId` (full or partial ID, digits and a dash), `advisorId`, `status`, `settlementOption`, `settlementStatus` (or `not_started`), `termId`. |
| `GET /:id` | same as the list | REQ-095: one request with `history` (oldest first). Outside the viewer's scope it answers 404. |
| `POST /:id/decision` | Coordinator | REQ-087: body `{ decision: 'approved' \| 'rejected', note }`. |
| `POST /:id/withdraw` | Advisor (the requester or the student's advisor) | REQ-096: pending only; approved, rejected, paid or deferred requests answer 409 (approved ones use the cancellation or refund flow). |

- **Who sees what (REQ-095).** Coordinators: every request. Advisors: their assigned students' requests and the ones they made. An
  advising student: only their own (the `studentId` search is ignored). Each item also carries `canDecide` and `canWithdraw` for the
  viewer.
- **Approval (REQ-087)** checks the rules again against the hours as they are now (the request itself excluded from "other requests")
  and that the itemized cost still equals `totalCost`; otherwise 409 with the reason. It does not activate the hours or add the courses
  to the schedule: settlement does (REQ-092). Rejection and withdrawal keep the request (deactivate, never delete); it then no longer
  counts toward the limits.
- **After saving** (outside the transaction): `recomputeWorkflowState(student)`; a request sends `extraHours.requested` (REQ-120, every
  active Coordinator except the actor); a decision sends `extraHours.decided` to the student. Withdrawal sends nothing (no event yet).
- **Workflow.** `services/workflowRules/approval.rule.js` (priority 50): `Pending Approval` / `Approval pending` while a request of the
  student is `pending`. After approval, `settlement.rule.js` (Omar Ahmed) decides `Awaiting Payment Choice`.
- **Processing (REQ-081).** `processingBlockers()` in the advising-schedule service returns `EXTRA_HOURS_PENDING` for a pending request
  and `EXTRA_HOURS_PAYMENT` for an approved one still `awaiting_payment_choice` in that term. They stop processing, not marking the
  draft ready for review.
- **Pages.** `/extra-hours-requests` and `/extra-hours-requests/:id` (Coordinator, Advisor), `/my-extra-hours-requests` and
  `/my-extra-hours-requests/:id` (advising student). The request dialog is on the advising student page (`advising-students/:id`).
- **Seed.** `server/seeds/11-extraHours-demo.seed.js`: one request in each state (pending, awaiting payment choice, rejected,
  withdrawn, paid, deferred) for Winter 2026/2027.
- **Tests.** `server/tests/extraHours.request.test.js`, `extraHours.list.test.js`, `extraHours.decision.test.js`,
  `extraHours.rules.test.js`, `coordinatorNotifications.test.js`, the REQ-081 blocker tests in `advisingSchedule.test.js`, and
  `client/tests/extraHours.test.jsx`.

### Implemented exam schedule contract (Sprint 3, final exam schedule)

Owner: Omar Elhousseiny. No official requirement text: the rules below were decided with the PO. `server/src/models/ExamSchedule.js`
defines collection `examschedules`, one document per term (unique index on `term`). Constants live in
`server/src/config/examSchedule.js` until the Scrum Master moves them into `constants.js`. Publishing sends
`examSchedule.published` to every counted student with an exam (after saving). The REQ-116 Google Calendar sync also adds the
student's published exams (one single event per exam, key `exam:<term>:<offering>`, location = rooms); a sync works when either
the processed schedule or the published exams exist. Rooms: `settings.rooms[]` `{ name, capacity }` (at most 50, unique names);
when set, the seats of a period are their total capacity (`seatsPerPeriod` is ignored) and each exam gets `rooms[]`
`{ name, seats }` (smallest room that holds it, else the biggest rooms until seated; rooms are not shared within a period) and
`unseated` (students left without a seat). No workflow rule (exams are not a workflow step).

**Who is counted** (`services/examTimetable/enrolments.js`, the only place that reads enrolments):

- Normal students: `Schedule` (student + term) -> its `ScheduleTemplate` (only a `published` one) -> `courses[].offering`.
- Advising students: `AdvisingSchedule` for the term with status `ready_for_review` or `processed`; the distinct offerings of
  `entries[]`. A `draft` (also a reopened one) is not counted and is reported as `draftsSkipped`.
- As in `scheduleLookup.findSchedules`, a student with an `AdvisingSchedule` in the term (any status) is read from it only.
- Only students whose account is active count. `studentsWithoutSchedule` = active students (both roles) with no counted schedule.
- A course has a final exam when its catalogue `lectureHours + tutorialHours > 0` (lab-only courses have none) and it is not the
  bachelor project (`CSEN 6801`, `isProjectCourse()` in `bachelorTerm.js`). One exam per offering: all groups sit it together.

**Window.** `startDate`..`endDate` (both included, at most 60 days), minus `excludedWeekdays` (default `Friday`) and
`excludedDates`; 1 to 4 periods a day in order without overlap (default 09:00-11:00, 12:30-14:30, 15:30-17:30);
`seatsPerPeriod` a positive whole number or `null` (unlimited). The suggested window is the day after `Term.teachingEnd` (Cairo
calendar day) to `Term.termEnd`. Dates are calendar days stored as UTC midnight; clients read the `YYYY-MM-DD` part.

**Solver** (`services/examTimetable/solver.js`, pure, deterministic per seed): for every student and pair of their exams, same
slot (a clash) costs 10000, same day 16, one calendar day apart 4, two days apart 1; each seat over `seatsPerPeriod` costs 1000.
DSatur-style greedy start (locked exams first, never moved), then late-acceptance hill climbing (move, swap two exams, swap two
slots) with a mulberry32 PRNG. Too few slots gives the best timetable found with clashes; `summary.feasible` is false when
`clashes > 0` or `seatOverflow > 0`.

**Summary:** `studentsCounted`, `normalStudents`, `advisingStudents`, `studentsWithoutSchedule`, `draftsSkipped`, `examCount`
(from the generation), and `clashes`, `sameDay`, `backToBack`, `twoDaysApart` (student pairs), `seatOverflow` (seats),
`score`, `feasible`, `studentsAffected { clashes, sameDay, backToBack, twoDaysApart }` (recomputed after every move).
`enrolmentHash` (sha1 of who takes which exam) is stored at generation; `stale` in the replies is true once it differs.

| Method and path | Who | What |
| --- | --- | --- |
| `GET /api/exam-schedules?term=` | Coordinator, Administrator | `{ term: { id, academicYear, season, teachingEnd, termEnd }, defaults: { startDate, endDate, excludedWeekdays, excludedDates, periods, seatsPerPeriod: null }, schedule }`; `schedule` is null before the first generation. Without `term`: the term being advised, else the latest (`termLookup.js`). |
| `POST /api/exam-schedules/generate` | Coordinator, Administrator | Body `{ term, startDate, endDate, excludedWeekdays?, excludedDates?, periods?, seatsPerPeriod?, rooms?, seed? }`. Creates or replaces the term's draft (`version` + 1); locked exams keep their slot if it is still in the window, otherwise they are unlocked. 409 when published, 400 when no course with a final exam has students. Weekdays are names; numbers 0 (Sunday) to 6 are also accepted and stored as names. |
| `PATCH /api/exam-schedules/:id/exams/:examId` | Coordinator | Body `{ date, period, locked? }`: moves one exam of a draft to a usable day and an existing period (400 otherwise, 409 when published). |
| `POST /api/exam-schedules/:id/publish` | Coordinator | Body `{ acceptClashes? }`. 409 when already published; 409 "This timetable has N clashes. Fix them or confirm publishing anyway." unless `acceptClashes: true`. |
| `POST /api/exam-schedules/:id/unpublish` | Coordinator | Back to a draft (409 when it is a draft). |
| `GET /api/exam-schedules/:id/conflicts?type=clash\|sameDay\|backToBack&page&limit` | Coordinator, Administrator | `{ items: [{ studentId, studentDbId, fullName, studentType, exams: [{ courseCode, date, period, startTime }] }], meta }`, by student ID. |
| `GET /api/exam-schedules/:id/conflicts/export?type=` | Coordinator, Administrator | CSV of the conflict report (`utils/csvExport.js`, decision 20): Conflict, Student ID, Student name, Student type, Exams involved (`CSEN 701 2027-01-09 09:00; ...`). One row per student and kind, by kind (clashes, same day, back to back) then student ID; the same students as the conflicts lists (one shared rule). Without `type` every kind, with it one kind (400 for an unknown type). File `exam-conflicts-2026-2027-winter.csv` (`...-winter-clash.csv` for one kind). |
| `GET /api/exam-schedules/:id/export` | Coordinator, Administrator | CSV (`utils/csvExport.js`, decision 20): Date, Day, Start, End, Course code, Course name, Students, Rooms. File `exam-schedule-2026-2027-winter.csv`. |
| `GET /api/my-exams?term=` | Normal and advising students | `{ published, term: { id, academicYear, season }, publishedAt?, counted?, exams: [{ courseCode, courseName, date, period, startTime, endTime, rooms, offeringId }] }`: the student's own exams by the same counting rules, only when the timetable is `published` (otherwise `published: false`, `exams: []`). `counted` (published only) is false when the student's own schedule is not counted (none, an advising draft, an unpublished template), so the page says the schedule is not final yet instead of "no exams". Without `term`: the current term, or, when it has no published timetable with the student's exams, the latest published timetable that has some. |

A schedule in the replies: `id`, `term`, `status`, `settings` (dates as ISO strings), `exams` (sorted by date, period, course code:
`id`, `offeringId`, `courseCode`, `courseName`, `date`, `period`, `startTime`, `endTime`, `studentCount`, `locked`, `rooms`, `unseated`), `summary`,
`version`, `seed`, `generatedAt`, `generatedBy { name, email }`, `publishedAt`, `publishedBy { name, email }`, `updatedAt`, `stale`.
Writes are conditional on `status` and `version`, so a change made meanwhile answers 409 instead of being overwritten.
Course deletion needs no new check (decision 10): every exam's course has an `Offering`, which already blocks deleting it.

### Sprint 2 design (contract)

Every Sprint 2 model is created by its owner (slot from the Sprint 2 assignment) in their own PR. The field lists below
are the agreed contract for everything other people read: adding a field is fine, renaming or changing the meaning of
one needs a message to the team first. Add the model's row to "Built" in the same PR that creates it.

**Conventions for every Sprint 2 request model**

- `status` is an enum from `constants.js` (table below). Only the transitions listed in the requirement are allowed.
- Decision fields: `decidedBy` (-> User), `decidedAt`, `responseNote`.
- `history[]` is append-only: `{ status, by (-> User), at, note }`. The "status and decision history" views
  (REQ-038, 041, 095) read it. Never rewrite it.
- A change that touches more than one document (seats, schedule, wallet) runs inside `runInTransaction()` (decision 14).
- Money is whole EGP and hours are whole credit hours.
- Anything a user must hear about calls `notifyEvent()` (decision 16) after the change is saved.

**Shared constants** (Khalid adds all of these to `constants.js` in one PR before Sprint 2 work starts, so nobody else edits
that file for Sprint 2 constants)

| Constant | Values | Used by |
|---|---|---|
| `SWAP_REQUEST_STATUS` | `open`, `completed`, `withdrawn`, `expired` | 035-039 |
| `SLOT_CHANGE_STATUS` | `pending`, `approved`, `rejected`, `withdrawn` | 040-048 |
| `MANDATORY_REMOVAL_STATUS` | `pending`, `approved`, `rejected` | 064-069 |
| `MANDATORY_REMOVAL_REASONS` | `makeup_eligibility`, `deferral_over_157_hours`, `restricted_course_pair` | 064 |
| `EXTRA_HOURS_DECISION` | `pending`, `approved`, `rejected`, `withdrawn` | 083-087, 096 |
| `SETTLEMENT_STATUS` | `awaiting_payment_choice`, `paid`, `deferred_to_next_installment`, `failed`, `cancelled`, `refunded` | 090-095, 102 |
| `SETTLEMENT_OPTIONS` | `pay_now`, `next_installment` | 090 |
| `PAYMENT_METHODS` | `wallet`, `gateway` | 091 |
| `FINANCIAL_RECORD_STATUS` | `paid`, `deferred`, `failed`, `cancelled`, `refunded` | 091-102 |
| `GRADUATION_PLAN_STATUS` | `draft`, `submitted`, `accepted` | 103-114 |
| `EXIT_EXAM_STATUS` | `pending`, `approved`, `rejected` | 108, 109, 115 |
| `SCHEDULE_ACTIVITY_ACTIONS` | `processed`, `reopened` | 081, 082, 123-126 |
| `CALENDAR_PROVIDERS` | `google`, `outlook` | 116 |
| `EXTRA_HOURS_RATES` | repeated course 1000 EGP per hour, new course 800 EGP per hour | 083 |
| `CREDIT_HOUR_LIMITS` | allowance by semester (3-4: 34, 5-6: 30, 7: 28, 8 and later: 24), maximum 34, probation at GPA 3.70 or above (25% fewer hours, rounded up), extra hours above the allowance for a student not graduating within a year: at most 3 | 059, 063, 073, 079, 083 |
| `NOTIFICATION_TYPES` (`constants.js`), `NOTIFICATION_EVENTS` (`config/notificationEvents.js`) | one catalogue entry per event, each with its `audience` (the roles it may reach), see decision 16 | 117, 119, 120 and every feature that notifies |
| `ACADEMIC_STANDING` | `GOOD` (`Good Academic Standing`), `PROBATION` (`Probation`); `ACADEMIC_STANDINGS` is its list | 004, 008, 059, 118 |
| `PROBATION_WARNING` | `afterSemesters: 2` (the warning email goes out at this streak), `semesterSeasons: ['Winter', 'Spring']` (Summer is not a semester) | 118 |
| `APP_NAME` | `Wovn`: the product name in texts the server writes (email sender and body, seeded notifications) | 002, 011, 012, 118 |

**New collections**

| Model | Owner | Purpose | Key fields | REQ |
|---|---|---|---|---|
| `SwapRequest` | Youssef Rafik | A normal student's whole-schedule swap request. | `student`, `term`, `schedule` (-> Schedule, the requester's processed schedule), `fromGroup`, `desiredGroups[]`, `courseCodes[]` (sorted: the exact set used for matching), `status`, `completedBy` (-> Student), `completedAt`, `history[]`; unique on student while `open` (one active request in any term, workbook REQ-035). Built for REQ-035: `POST /api/swap-requests`, `GET /api/swap-requests/current`; the desired groups must be REQ-034 destinations. Built for REQ-036: `GET /api/swap-requests/eligible` (open requests whose desired groups include the viewer's group, with the same course set and term and both schedules processed; the requester stays anonymous). Built for REQ-037: `POST /api/swap-requests/:id/complete` (revalidates, then exchanges both schedules' group and template in one transaction; only the first valid completion succeeds; seat counts do not change). Built for REQ-039: `POST /api/swap-requests/:id/withdraw` (only the student's own open request; completed, withdrawn and expired requests cannot be withdrawn) | 035-039 |
| `SlotChangeRequest` | Youssef Rafik (student side), Aly (staff side) | An advising student's request to change one slot of a Ready for Student Review schedule. | `student`, `advisingSchedule`, `term`, `offering`, `courseCode`, `slotType`, `currentSlotId`, `preferenceNote`, `status`, `replacementSlotId` (set when approved), decision fields, `history[]`; index on status + createdAt | 040-048 |
| `MandatoryRemovalRequest` | Abdelrahman Ossama | An advisor's request to remove a mandatory course. | `student`, `term`, `courseCode`, `reason`, `note`, `requestedBy` (-> User), `status`, decision fields, `history[]`. Built for REQ-064: `POST /api/mandatory-removals`; REQ-065 to 067: `GET /api/mandatory-removals`; REQ-068/069: `GET /api/mandatory-removals/:id` and `POST /api/mandatory-removals/:id/decision`. The decision is stored in `decisionNote`, `decidedBy`, `decidedAt` and a `history[]` row; an approval also takes the course out of `AdvisingSchedule.mandatoryCourses` and `entries[]` of an unprocessed schedule. | 064-069 |
| `ExtraHoursRequest` | Eslam | An advisor's request for extra credit hours, then the Coordinator's decision, then the student's settlement. | `student`, `term`, `advisingSchedule`, `requestedBy` (-> User), `courses[]` (`courseCode`, `hours`, `isRepeat`, `rate`, `subtotal`), `totalHours`, `totalCost`, `eligibility` (each rule checked and its result), `status` (`EXTRA_HOURS_DECISION`), decision fields, `settlement` (`status`, `option`, `method`, `financialRecord` -> FinancialRecord; empty until approved), `history[]`, `bachelorProject`, `projectHours`. **Built** for 083-087, 095, 096 (see "Implemented extra-hours request contract"); `eligibility` stores each rule and its numbers, and `advisingSchedule` is optional | 083-088, 090-097 |
| `FinancialRecord` | Omar Ahmed | One payment, deferred charge or reversal of an extra-hours request. **Built** (see "Built"). | `student`, `request` (-> ExtraHoursRequest), `option`, `method`, `amount`, `status`, `transactionRef` (gateway or wallet reference, unique when set), `deferredChargeRef` (unique when set), `installment` (`label`, `dueDate`), `paidAt`, `failureReason` (REQ-093), `reversal` (`by`, `at`, `reason`, `walletTransaction` -> WalletTransaction). Never card numbers, CVV or gateway passwords | 091-094, 097-102, 127 |
| `GraduationPlan` | Zeiad | An advisor's plan for the remaining courses of an advising student. **Built** for REQ-103 to 107 and 113 (see "Built"). | `student`, `advisor` (-> User, the creator), `status`, `terms[]` (`order`, `season`, `courseCodes[]`, `creditHours`), `exitExamRequest` (-> ExitExamRequest, optional), `submittedAt`, decision fields, `history[]`. A draft is visible only to `advisor`; a rejection returns the plan to `draft` and is kept in `history[]` | 103-107, 110-114 |
| `ExitExamRequest` | Zeiad | An advisor's request to cover the one remaining failed course with an exit exam. **Built** (see "Built"): created by REQ-108, decided by REQ-109. | `student`, `advisor` (-> User), `courseCode`, `reason`, `status`, decision fields, `history[]` | 108, 109, 115 |
| `ScheduleActivity` | Omar Elhousseiny | Append-only log of processing and reopening an advising schedule. | `student`, `term`, `schedule` (-> AdvisingSchedule), `action`, `version`, `performedBy` (-> User), a snapshot of `staffName`, `staffEmail`, `staffRole` taken at the time, `reason` (required for `reopened`) | 081, 082, 123-126 |
| `CalendarConnection` | Khalid | A user's OAuth link to a calendar provider. **Built** (see "Built" and "Implemented calendar sync contract"). | `user`, `provider`, `accountEmail`, tokens (encrypted, hidden by default; never the calendar password), `calendarId`, `connectedAt`, `lastSyncedAt`, `needsReconnect`, `syncingUntil`, `events[]` (`key`, `externalId`); unique on user + provider | 116 |
| `ReminderLog` | Aly | Remembers which reminders and warning emails were sent, so a job never sends twice. | `kind` (`advising_deadline`, `probation_warning`), `user`, `term`, `key` (unique; `probation_warning:<user>:<term>` for REQ-118), `sentAt` | 118, 121 |
| `BachelorProject` | Abdulrahman Mohamed | A bachelor project added to an eligible advising student, in Winter or Spring, with up to four extra courses. | `student` (-> Student, unique), `term` (-> Term), `season` (Winter or Spring), `courses[]` (`course`, `courseCode`, `group`), `extraHoursRequest` (-> ExtraHoursRequest), `createdBy` (-> User). Its term is the student's bachelor term: see decision 22 | 060 |

**Changes to built models**

- `AdvisingSchedule`: add `mandatoryCourses[]` (course codes chosen as mandatory in REQ-063; REQ-069 removes from it) and `entries[].isMandatory`. Reopening (REQ-082) sets the status back to `draft`, increases `version` and writes a `ScheduleActivity`. Processing (REQ-081) writes one too. Built for REQ-063: `mandatoryCourses[]` is the source of truth. `entries[].isMandatory` is set by the REQ-063 save; the slot save (REQ-074) rebuilds `entries[]`, so readers use `mandatoryCourses`, not the flag. Built for REQ-071/072: `addedCourses[]` holds the codes of the other (non-mandatory) courses an advisor added. **Only a chosen course gets slots (REQ-071/075):** `saveDraft` refuses (400) the slots of a course that is not in `mandatoryCourses[]`, `addedCourses[]` or the saved `entries[]` (in the bachelor term: the project's approved courses), and the editor lists only these courses (`schedule.chosenCourses` of `GET .../draft`). A course the saved draft already holds stays a course of the draft (drafts saved before REQ-071; it is listed and can be removed). Removing a course (REQ-072) gives back the seats of its slots in the same transaction (`advisingSeats.js`). Validation reports an added course that has no slots (`ADDED_NO_SLOTS`) or is no longer offered (`ADDED_NOT_OFFERED`), REQ-079.
  
- `Schedule`: a swap (REQ-037) exchanges `groupNumber` and `template` between the two students' schedules. Seat counts do
  not change because each group loses one student and gains one.
- `Notification`: `type` takes the values of `NOTIFICATION_TYPES`; add an `event` field with the event key. Created only
  through `notifyEvent()`.
- `Student`: `workflowStatus` and `blockingStep` gain the values below. Written only through
  `recomputeWorkflowState()` (decision 17).
- `Student` (REQ-118, built): `probationStreak`, `lastStandingTerm` and `probationWarningSentAt`, written only by
  `services/probationStanding.service.js` (see decision 26).
- `Wallet` and `WalletTransaction`: `related.kind` also takes `ExtraHoursRequest` and `FinancialRecord`. The writers are
  REQ-091 (debit) and REQ-102 (credit) and follow decision 15.

**Workflow status and blocking step for Sprint 2.** Every value below already exists in `constants.js`
(`NORMAL_WORKFLOW_STATUSES`, `ADVISING_WORKFLOW_STATUSES`, `BLOCKING_STEPS`), so Sprint 2 adds no new status. The only decision
is when each one applies. Each area adds one rule file in `server/src/services/workflowRules/` (decision 17) and calls
`recomputeWorkflowState(studentId)` after its action.

| Student | `workflowStatus` | `blockingStep` | Rule file (owner) |
|---|---|---|---|
| Normal | `Schedule Assigned` | none | `normalSchedule.rule.js` (Wave 0, built) |
| Normal | `Swap Request Open` | `Swap request awaiting review` | `swap.rule.js` (Youssef Rafik) |
| Normal | `Swap Completed`, `Swap Withdrawn`, `Swap Expired` | none | `swap.rule.js` (Youssef Rafik) |
| Advising | `Draft` | `Advisor to complete the draft` | `advisingSchedule.rule.js` (Wave 0, built) |
| Advising | `Ready for Student Review` | `Student review or slot-change request` | `advisingSchedule.rule.js` (Wave 0, built) |
| Advising | `Change Request Pending` | `Slot-change request decision` | `slotChange.rule.js` (Aly) |
| Advising | `Pending Approval` | `Approval pending` (a mandatory-removal or extra-hours request waits for the Coordinator) | `approval.rule.js` (Eslam, with Abdelrahman Ossama's removal requests; built for extra-hours requests) |
| Advising | `Awaiting Payment Choice` | `Student payment choice` | `settlement.rule.js` (Omar Ahmed) |
| Advising | `Deferred to Next Installment` | `Awaiting settlement (next installment)` | `settlement.rule.js` (Omar Ahmed) |
| Advising | `Ready to Process` | `Advisor to process the schedule` | `readyToProcess.rule.js` (Youssef Roshdy) |
| Advising | `Processed` | none | `advisingSchedule.rule.js` (Wave 0, built) |
| Advising | `Reopened` | `Advisor to update the reopened schedule` | `reopened.rule.js` (Youssef Roshdy) |

Priorities: the base schedule rules have priority 10; a rule for an open request uses 50; "Reopened" uses 60. The highest priority
that returns a result wins. The Sprint 1 code that writes these two fields directly (`recordWorkflow` in the advising schedule service,
the schedule assignment service) stays as it is; new Sprint 2 actions call `recomputeWorkflowState` instead.

### Implemented Smart Swap Marketplace contract (Sprint 3)

Normal students rank up to three groups they would move to; the system finds direct swaps and three-student cycles
("double switches"), asks every member to confirm, then moves them all at once. It runs beside the manual swap flow
(REQ-035 to 039), which is unchanged. Constants: the Sprint 3 block at the end of `constants.js`.

`SwapEntry` (collection `swapentries`): one per student and term while active.

| Field | Rule |
| --- | --- |
| `student`, `term` | Required references. Unique together while `status` is `searching` or `on_hold`. |
| `fromTemplate`, `fromGroup` | The student's group (published `ScheduleTemplate`) when the entry was made. |
| `preferences[]` | 1 to 3 of `{ template, groupNumber, rank (1-3), autoAccept }`, distinct groups and ranks. Groups are templates, because a group number alone is not unique across majors and semesters. |
| `status` | `searching`, `on_hold` (in a pending match), `completed`, `withdrawn`, `expired`. |
| `currentMatch` | The pending `SwapMatch` while on hold. |
| `history[]` | Append-only `{ event, at, match, note }`; events in `SWAP_ENTRY_EVENTS`. |

`SwapMatch` (collection `swapmatches`):

| Field | Rule |
| --- | --- |
| `term`, `type` | `direct` (2 members) or `cycle3` (3 members). |
| `members[]` | `{ entry, student, user, fromTemplate, fromGroup, toTemplate, toGroup, rank, confirmed, autoAccepted, confirmedAt }`; each member gets the next member's group. |
| `memberKey` | Sorted student ids joined with `-`. A set that was cancelled or expired is never matched again in that term. |
| `status` | `pending`, `completed`, `cancelled`, `expired`. |
| `expiresAt` | 24 hours after the match, never later than `Term.swapDeadline`. |
| `cancelReason`, `cancelledBy`, `completedAt`, `endedAt` | How it ended. |

- Matching (`swapMatching.service.js`): `findSwapMatches` is pure (direct swaps first, then the lowest total rank, then
  the oldest entry); `runMatching(termId)` claims each entry only while it is still `searching`, so no student is in two
  matches. It runs when an entry is created, edited or released, from "Run matching now", and in the background sweep
  every 15 minutes (`jobs/index.js`). Entries whose student moved to another group meanwhile are closed.
- Lifecycle (`swapMatch.service.js`): `confirmMatch`, `declineMatch` (also used to withdraw while on hold),
  `completeMatch`, `releaseMatch`, `expireDueMatches`, `expireTermEntries`. Completion revalidates the deadline, each
  schedule (processed, still in `fromTemplate`) and eligibility (REQ-034), then in one transaction moves every
  `Schedule` and `Student.groupNumber`, completes the entries and closes any open REQ-035 request of the members.
  Group sizes never change. Any failure cancels the match: members whose group changed are closed, the rest search again.
- Workflow: `workflowRules/swapMarket.rule.js` (priority 55). An active entry shows `Swap Request Open`; the latest
  finished entry shows its outcome unless a newer manual swap request exists.
- Notifications: `swapMarket.matchFound`, `swapMarket.completed`, `swapMarket.cancelled`, `swapMarket.expired`,
  `swapMarket.entryClosed`.
- Student side (`swapEntry.service.js`, routes under `/api/swap-market`): `eligible-groups` (REQ-034 destinations),
  `POST entries` (join: 403 after the deadline, 409 with an open REQ-035 request or an active entry; the list order is
  the rank), `GET|PATCH entries/me` (edit only while `searching`), `POST entries/me/withdraw` (on hold: cancels the
  match for everyone), and `matches/:id` with `confirm` and `decline` (`keepSearching`). Matching runs after every join
  and edit. The status shown to the student adds `match_found` / `waiting_for_others` (on hold, before / after their
  own confirmation) and `cancelled` (withdrawn by the system, with a note).
- No emails: every marketplace event is an in-app notification only (decided for Sprint 3; the demo shows the bell).

## Relationships

```mermaid
erDiagram
  User ||--o| Student : "profile"
  User ||--o| Advisor : "is"
  Student }o--o| User : "current advisor"
  Student ||--o{ AdvisorAssignment : "history"
  Term ||--o{ Offering : "has"
  Course ||--o{ Offering : "delivered as"
  Term ||--o{ ScheduleTemplate : "has"
  Offering ||--o{ ScheduleTemplate : "used by"
  Student ||--o{ Schedule : "has"
  Term ||--o{ Schedule : "for"
  ScheduleTemplate ||--o{ Schedule : "assigned group"
  Student ||--o{ AcademicRecord : "attempts"
  Student ||--o{ Preference : "submits"
  Student ||--o{ AdvisingSchedule : "advising schedule"
  Term ||--o{ AdvisingSchedule : "for"
  Offering ||--o{ AdvisingSchedule : "entries point to its slots"
  Student ||--o| Wallet : "owns"
  Student ||--o{ WalletTransaction : "history"
  Student ||--o{ SwapEntry : "marketplace entry"
  SwapEntry }o--o| SwapMatch : "current match"
  Term ||--o{ SwapMatch : "for"
  User ||--o{ Notification : "receives"
  User ||--o{ RevokedToken : "logged-out tokens"
  Student ||--o{ SwapRequest : "requests"
  Term ||--o{ SwapRequest : "for"
  Student ||--o{ SlotChangeRequest : "requests"
  AdvisingSchedule ||--o{ SlotChangeRequest : "changes a slot of"
  Student ||--o{ MandatoryRemovalRequest : "subject of"
  Student ||--o{ ExtraHoursRequest : "subject of"
  Term ||--o{ ExtraHoursRequest : "for"
  AdvisingSchedule |o--o{ ExtraHoursRequest : "term draft"
  ExtraHoursRequest ||--o{ FinancialRecord : "settled by"
  Student ||--o{ FinancialRecord : "owes or paid"
  FinancialRecord }o--o| WalletTransaction : "refund credit"
  Student ||--o{ GraduationPlan : "has"
  GraduationPlan }o--o| ExitExamRequest : "may use"
  Student ||--o{ ExitExamRequest : "subject of"
  AdvisingSchedule ||--o{ ScheduleActivity : "logs"
  User ||--o{ CalendarConnection : "links"
  User ||--o{ ReminderLog : "received"
```

## Shared collections: talk before changing

These are read by several features. Adding a field is fine; renaming, removing or changing the meaning of one needs a message to the team first.

- **User, Student**: everyone.
- **Term, Course, Offering**: templates, schedules, swaps, advising. The owners of REQ-016/017, 018-021 and 022-027 should merge their models into `dev` early (first 1-2 days), because schedule work depends on them.
- **Schedule**: REQ-030-034 and 049 now, the whole advising workflow in Sprint 2.
- **AdvisingSchedule**: REQ-062/074/080/081 and Youssef Roshdy's REQ-075-079 (slots, seats, validation) and REQ-082 (reopen with a reason); REQ-063 adds `mandatoryCourses[]`. A slot-change approval (REQ-043/044) must move seats with `advisingSeats.js`.
- **Wallet, WalletTransaction**: REQ-089 now; wallet payment (091) and refunds (102) in Sprint 2.
- **ExtraHoursRequest, FinancialRecord**: Eslam's decision flow, Omar Ahmed's settlement and refunds, Omar Elhousseiny's records list and Abdulrahman Mohamed's bachelor-project courses all read them. Agree changes in the team chat first.
- **SlotChangeRequest**: written by Youssef Rafik (student side) and Aly (staff side); read by Youssef Roshdy's `processingBlockers()`.
- **ScheduleActivity**: written by Youssef Roshdy's processing and reopening through `recordScheduleActivity()`, owned by Omar Elhousseiny.
- **Notification, Student.workflowStatus / blockingStep, constants.js**: Khalid owns the helpers (`notifyEvent`, `recomputeWorkflowState`) and all Sprint 2 constants. Use them; do not write these values by hand.

## Design decisions

1. **One `User` collection with five roles** (`normal_student`, `advising_student`, `advisor`, `coordinator`, `administrator`): matches the five stakeholders in the workbook, so authorisation is a single check. A student moving from normal to advising is a change of `role`.
2. **Slots are embedded in `Offering`**. Future seat-assignment features can take a seat with one atomic update on one document (the "last seat" rules); REQ-022 only creates slots with zero assignments. Proposed pattern:
   `Offering.updateOne({ _id, slots: { $elemMatch: { _id: slotId, assignedCount: { $lt: max } } } }, { $inc: { 'slots.$.assignedCount': 1 } })`
   and treat `modifiedCount === 0` as "slot is full". Schedules refer to a slot by offering id + `slotId`.
3. **Prerequisites are stored as course codes**, not references, so the CSV import stays simple. Check in the service that the codes exist.
4. **Course codes are stored exactly as in the curriculum sheet** (`CSEN 102`, `CHEMp 102`). Do not change case or spacing.
5. **Remaining courses are computed**, not stored: curriculum courses minus the passed `AcademicRecord` rows.
6. **`Student.workflowStatus` is set by services** when workflow actions happen. Nobody edits it by hand; list screens and filters read it.
7. **Passwords**: only `passwordHash` (bcrypt) is stored and it is hidden from queries by default (`select: false`). Never log or return it.
8. **Logout (REQ-003)** revokes a single token: every token carries a unique id (`jti`), `POST /api/auth/logout` stores that id in `RevokedToken`, and `authenticate` rejects stored ids. Tokens are not kept in the database otherwise. Tokens issued before this existed have no id and just expire.
9. Notifications (REQ-005) are created by other features with `createNotification()` from `server/src/services/notification.service.js`. They are never deleted; reading one only sets `isRead` and `readAt`.
10. **Course rules.** The code can be changed by the administrator. Every course has at least one major, one offering season and one `recommendedSemesters` entry. Each `recommendedSemesters.major` must also be in `majors`, with at most one entry per major, so a course can sit in a different semester for each major (e.g. `DMET 502`). `lectureHours`, `tutorialHours` and `labHours` are required, non-negative, and must add up to `creditHours`. A prerequisite must be an existing course code and cannot be the course itself. Codes are stored exactly as typed (surrounding spaces are trimmed). A course that is in use cannot be deleted (409): it is a prerequisite of another course, it is referenced by an `Offering`, or it appears in an `AcademicRecord`. New collections that reference a course must add their check to `findCourseDependencies` in `course.service.js`.
11. **Schedule templates (REQ-028, REQ-029)** store only references (`offering` + `slotId`), never times or rooms: day, time and room are read from `Offering.slots`. Rules:
   - The sessions a course needs come from its `lectureHours`, `tutorialHours` and `labHours` (2 hours = 1 session). An odd hour is one every-other-week session (`week` `A` or `B`, `null` = weekly); the Coordinator chooses which offered slot it is.
   - A template for group N uses only slots whose own `groupNumber` is N.
   - Two sessions may not overlap, except two every-other-week sessions of the same type (lecture with lecture, tutorial with tutorial, lab with lab) in different weeks.
   - A draft may be partial but never wrong; publishing needs every course fully covered.
   - Only the picks and the draft/published status can change (term, major, semester and group are fixed), and only until a `Schedule` references the template through `Schedule.template`. After that `PATCH` answers 409, so REQ-030 must store `Schedule.template` as the template's ObjectId.
12. **Wallet (REQ-089).** The balance is stored on `Wallet` and every change to it is recorded as one `WalletTransaction` with the resulting `balanceAfter`, so the history always explains the balance. Transactions are never edited or deleted; a mistake is corrected with a new transaction. A student without a wallet is shown balance 0 rather than creating an empty wallet on read.

13. **Request models share one shape** (see "Conventions for every Sprint 2 request model"). A view never invents a
    status; it shows the stored one. A swap request is `open` until its term's `swapDeadline` passes. After that it is
    treated as `expired`: the swap service runs `expireIfDue()` before every read and every action, so no scheduled job is needed.
14. **Several documents, one transaction.** `runInTransaction(fn)` (`server/src/utils/transaction.js`, built by Khalid) wraps
    `session.withTransaction`; Atlas clusters are replica sets, so transactions work. Use it for swap completion (037),
    slot-change approval (048), slot assign, change and remove (076-078), payments (091) and refunds (102). Keep the atomic
    seat filters from decision 2 inside the transaction as well. Tests mock the helper so that it just calls `fn`.
    **Advising seats (open, until REQ-076 is built).** An advising-schedule entry must hold exactly 1 seat
    (`Offering.slots.assignedCount`) from the moment the schedule is Ready for Student Review. REQ-076 takes it,
    REQ-077 moves it, and REQ-078 gives it back. REQ-048 approval already relies on this: it takes the replacement's seat
    and gives back the current slot's seat. Today no advising action takes seats (saving, Ready for Student Review and
    processing leave the counts alone), so until REQ-076 lands, approval can return 409 or give back another student's
    seat. Do not "fix" REQ-048 for this; build the seat taking in REQ-076 to match it.
15. **Wallet money (extends decision 12).** Paying from the wallet is one transaction: conditional debit
    (`balance >= amount`), one `WalletTransaction`, one `FinancialRecord`, and the `ExtraHoursRequest.settlement` update.
    A refund is the same in reverse and is allowed only while the record is `paid`, so it cannot happen twice. Choosing
    "next installment" (092) creates a `deferred` `FinancialRecord` and never touches the wallet. The gateway is a sandbox:
    store only its reference and status, never card data.
16. **Notifications.** `NOTIFICATION_EVENTS` (`server/src/config/notificationEvents.js`) is the one catalogue: each event key has a type,
    recipients, a title and a message. Feature owners call `notifyEvent('swap.completed', { users: [...], requestId, actor, ... })`
    from `notification.service.js` once their change is saved (never inside `runInTransaction`); the catalogue decides the rest. A failing
    notification never rolls the change back, and the person who did the action (`actor`) is not notified. `Notification.event` stores the
    key. Khalid checks REQ-117, 119 and 120 end to end at the end of the sprint. To add an event, ask Khalid.
    Built for REQ-117/119: every event has an `audience` (roles); a named user whose role is not in it is skipped, so a
    swap event never reaches an advising student. `notifyStudent(eventKey, studentId, payload)` notifies the user of a
    request's own student (Student id as stored on the request) and never throws. Senders: graduation-plan and exit-exam
    decisions (both outcomes, with the note), advisor assignment (`advisor.studentAssigned`, the new advisor only).
17. **Workflow status is derived.** `recomputeWorkflowState(studentId)` (`workflowState.service.js`, Khalid) reads the
    student's schedule and open requests and writes `workflowStatus` and `blockingStep`. Each area adds one small rule file in
    `server/src/services/workflowRules/` (loaded automatically, like routes) and calls the function after its action. Nobody
    writes these two fields by hand.
18. **Scheduled work** (REQ-118, 121) lives in `server/src/jobs/*.job.js`, started by one runner from `server.js`, and can
    also be run once with `npm run jobs:run`: the evaluation allows no code or database edits, so every job must be
    triggerable on demand and must work on real data. `ReminderLog` prevents duplicates.
19. **Credit rules.** The numbers live in `CREDIT_HOUR_LIMITS`; the calculation is one pure function,
    `allowedCreditHours(student)` (REQ-059, Abdulrahman Mohamed), used by 063, 073, 079 and 083.
20. **Exports** (REQ-126, 127) use one helper, `server/src/utils/csvExport.js`, built by Omar Elhousseiny.
21. **Seeds.** Every owner seeds each state the evaluator must see (for example an open swap request, a pending slot
    change, an approved extra-hours request awaiting the payment choice, a submitted graduation plan). Sprint 2 seed files
    use the numbers 10 to 19, one per slot: Khalid 10, Eslam 11, Omar Elhousseiny 12, Aly 13, Zeiad 14, Omar Ahmed 15,
    Youssef Rafik 16, Youssef Roshdy 17, Abdulrahman Mohamed 18, Abdelrahman Ossama 19, named `NN-area-demo.seed.js`.
22. **Next installment (REQ-092, confirmed by Khalid).** Installments have fixed due dates per season and never depend on
    when a term starts, so `Term` is not read. A deferral goes to the season after the request's term (Winter -> Spring ->
    Summer -> Winter of the next academic year), due on 1 Oct (Winter), 1 Feb (Spring) or 1 Jun (Summer), 00:00 UTC.
    Winter falls in the first year of `YYYY/YYYY`, Spring and Summer in the second. `FinancialRecord.installment` stores
    `{ label: "<Season> <Year> installment", dueDate }`, for example "Spring 2027 installment", 1 Feb 2027. One function
    holds the rule: `nextInstallment()` in `settlement.service.js`.
23. **Bachelor term (REQ-060). Every requirement that adds courses to a term or counts a term's hours follows it.**
    The term a student's active `BachelorProject` is added to is the student's *bachelor term*. In that term the schedule
    holds **only the bachelor project and the courses of its extra-hours request** (at most two core and two humanities:
    German courses, Seminar, Introduction to Management, Project Management).
    - The project is the catalogue course `CSEN 6801` Bachelor Project (seed 03 and the evaluation curriculum: 20 hours,
      semester 8, Winter and Spring, CSEN and DMET). Its hours count towards the 34-hour maximum. It is never one of its own
      courses and never a draft entry with slots; it is counted as hours.
    - Its courses are picked only on the Bachelor project page and are requested in bachelor-project mode of
      `requestExtraHours`. **Every hour of them is an extra hour** (option A, provisional until the PO answers: see
      "Open questions"), so the "fits within the allowance" rule does not apply to them, and a Coordinator may request them too.
    - The courses enter the draft only **after the Coordinator approves** the request (REQ-087); processing still waits for
      the payment choice (REQ-081). No other course can be added in that term: not from the eligible courses (REQ-070), not
      through the draft (REQ-071, REQ-074), and not with a normal extra-hours request (REQ-083, refused with 409).
    - A mandatory course (REQ-061/063) in the bachelor term can only be taken as one of the project's courses; otherwise
      its removal is requested (REQ-064).
    - The project can be added only while that term's draft holds no courses. A project whose request is withdrawn,
      rejected, cancelled or refunded is released: the term is a normal term again and a new project can be added.
    - **How to follow it:** call `bachelorTermOf(studentId, term)` from `server/src/services/bachelorTerm.js`
      (`docs/SERVER_HELPERS.md`, section 6). It returns `null` for a normal term. Its pure helpers give the draft-save problem
      (`bachelorAddProblem`), the validation issues (`bachelorTermIssues`, code `BACHELOR_TERM`) and what the panels show
      (`bachelorTermView`). Already wired into: REQ-063/073 (`advisingCourses.service.js`, `CreditHoursSummary.jsx`),
      REQ-070 (`eligibleCourses.service.js`, the editor's course list in `DraftCoursesPanel.jsx`), REQ-074/080/081 (`advisingSchedule.service.js`:
      `saveDraft` and `validateDraft`) and REQ-083/087 (`extraHours.service.js`). REQ-071 (`draftCourses.service.js`: the add endpoint calls `bachelorAddProblem`). **Still to follow when built:** REQ-079 (the validation
      list must keep the `BACHELOR_TERM` issues of `validateDraft`, or call `bachelorTermIssues`), and any later feature
      that adds a course to a term or counts its hours (for example slot assignment, REQ-076).
24. **Payment gateway (REQ-091, confirmed by Khalid).** The gateway is **Stripe Checkout in a sandbox** (test mode).
    The student types the card on Stripe's hosted page, so card numbers, CVVs and expiry dates never reach the server;
    a `FinancialRecord` keeps only Stripe's payment id (`transactionRef`, `pi_...`) and the result. The server takes one
    optional setting, `STRIPE_SECRET_KEY` in `server/.env`, and accepts only a test key (`sk_test_` or `rk_test_`); without
    one, card payment says it is not set up. Only `server/src/services/stripeGateway.js` talks to Stripe. No webhook:
    when Stripe sends the student back with `session_id`, the server asks Stripe whether that session was paid and that
    it belongs to this student and request; the unique `transactionRef` makes a second confirmation record nothing. The
    amount is always the request's `totalCost` in EGP (sent to Stripe in piastres), never a value from the browser.
    Which methods Stripe offers is set in the Stripe Dashboard, because Stripe refuses `payment_method_types`: Cards on,
    Apple Pay and Google Pay off; the code hides Link. A wallet payment needs the whole amount in the wallet (workbook:
    "split payments are not required") and follows decision 15. The hours apply when the request becomes `paid`: from
    then on it no longer blocks processing the term's schedule.
    **REQ-093 (retry):** a card payment the student leaves without paying (declined then Back, or Back at once) is closed
    at Stripe, so it can no longer be paid, and recorded as a `failed` `FinancialRecord` (with `failureReason`) or a
    `cancelled` one; its `transactionRef` is the payment id, or the session id when no card was tried. The request's
    settlement stays `awaiting_payment_choice` (confirmed with the user): a failed attempt must not stop blocking
    processing, or the hours would apply unpaid. So that REQ-095's history shows Failed and Cancelled, the same
    transaction appends a `failed` or `cancelled` entry (with a note) to the request's `history` without touching
    `settlement`. A request settled meanwhile gets no attempt. A card payment that was charged but cannot settle the
    request (settled another way, no longer approved, or an amount or currency other than `totalCost` in EGP) is kept
    as a `paid` record for a refund, the request is not changed, and the 409 reply carries `details.cardCharged`. A retry is a new Checkout session. Stripe adds the session id only to the
    success link, so the page keeps it in `sessionStorage` before leaving; a student who closes the tab on Stripe leaves
    no record (the session expires after 30 minutes and nothing is charged). No notification is sent.
25. **Refunds and cancelled deferred charges (REQ-102, option two, chosen by the PM).** The advising student asks
    in the app: on a `paid` or `deferred_to_next_installment` request the settlement page offers **Request
    cancellation** with a required reason, which creates a `CancellationRequest` (`pending`). Only one may wait per
    extra-hours request (partial unique index); the student may withdraw it while it waits and ask again after a
    rejection or a withdrawal. A request that is not settled yet has no button. The Coordinators get
    `reversal.requested`. The Coordinator or Administrator decides on **Extra-hours cancellations**; there is no direct
    refund without a student request. **Approving** runs in one transaction: the request is claimed (`pending` ->
    `approved`, so a withdrawal or a second decision at the same moment cannot also win), then a `paid` settlement
    becomes `refunded` (wallet credit, decision 15 in reverse) or a deferred one becomes `cancelled` (the deferred
    `FinancialRecord` becomes `cancelled`, so no installment includes it; the wallet is not touched); any failure rolls
    the approval back. `FinancialRecord.reversal.reason` keeps the student's reason and the request's `history` entry
    keeps it with the optional staff note. A refunded or cancelled request holds no hours (the `ACTIVE` rule), and its
    courses leave the term's advising schedule only while it is a draft or ready for review (their seats are given back
    and the student's pending slot-change requests for them are closed); a processed schedule is not changed. The
    student gets `payment.refunded` or `payment.deferralCancelled`. **Rejecting** requires a note, changes nothing
    else, and sends `reversal.rejected`. Nothing is deleted. The receipt and confirmation stay, marked with the
    reversal. A card payment recorded as `paid` without settling its request (decision 24) is not covered yet.
26. **Probation counter (REQ-118), decided.** `Student.probationStreak` counts the semesters in a row a student ended on
    probation. Recording a semester's standings (`recordSemesterStanding(term)`, `services/probationStanding.service.js`)
    counts each active advising student once per semester: the `academicStanding` the profile shows decides (Probation
    adds one, good standing resets to 0 and clears `probationWarningSentAt`). At `PROBATION_WARNING.afterSemesters` (2)
    the warning goes to the GUC email, once per streak (`ReminderLog`); a failed email is retried on the next run.
    Only Winter and Spring count; a semester not started yet, or older than the student's `lastStandingTerm`, is refused or
    skipped. It runs from `jobs/probationWarning.job.js` (the latest ended semester) and from the Administrator's
    "Record standings" on the Terms page (`POST /api/terms/:termId/standings`). The seeds start probation students at 1.

## Open questions (decide once, then update constants and this file)

- Student ID format: the workbook says `XX-XXXX` but its example is `64-12345`. The code accepts 4 or 5 digits after the dash (`STUDENT_ID_REGEX`).
- Course majors: `Course.majors` and `recommendedSemesters[].major` use `MAJORSCODE` (`CSEN`, `DMET`), while `Student.major` uses `MAJORS` (`CS`, `DMET`). Decide whether to merge them into one constant.
- Week days: `Saturday` to `Thursday` is assumed. Confirm against the university timetable.
- Probation threshold used by the seed data: GPA 3.7 or higher counts as probation (taken from the workbook); real rules belong to the student-standing feature.
- Swap destinations (REQ-034): the workbook only says groups "whose registered course-code set exactly matches the student's subjects". The code also excludes the student's own group and offers groups of another major or semester when the course set is identical. Both points are provisional until the PO confirms them and live in `isEligibleDestination` (`swapDestination.service.js`). No model change.
- **Eligible courses (REQ-070).** The requirement says eligibility "follows the student's semester progression", but the workbook defines no rule. The code returns `recommendedSemester` as information and does not filter on it (decided by the team; confirm with the PO). Failed and unattended courses are never listed (they are the REQ-061 mandatory candidates), so a course whose mandatory status is removed by an approved REQ-069 request is listed nowhere until the PO says otherwise; Abdelrahman Ossama decides how REQ-069 records the approval. No model change.
- **"Graduating within one year" (REQ-083).** How the system decides it (remaining credit hours, a graduation plan, a flag).
  Provisional in the code: `currentSemester` 7 or later (`isGraduatingWithinYear()` in `extraHours.service.js`, one place to change).
- **Notify the Advisor of the extra-hours decision (REQ-087).** `extraHours.decided` is written for the student ("Choose how to pay").
  An Advisor-facing event (for example `extraHours.decidedForAdvisor`: "The Coordinator approved/rejected your extra-hours request for
  <student>") needs to be added to `notificationEvents.js` by Khalid; the service then sends it next to the student's one.
- **Withdrawn extra-hours request (REQ-096).** No notification event exists for it; ask Khalid if the Coordinator should be told.
- **Blocking step values.** The workbook does not define them; the Sprint 2 proposal is in the workflow table above.