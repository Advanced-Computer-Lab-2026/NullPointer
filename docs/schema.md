# Database schema (MongoDB / Mongoose)

This is the agreed design of the database. Models live in `server/src/models/` (one file per model, file name = model name).
**Rule: if you add or change a model, update this file in the same pull request**, and mention it in the PR description
so the others notice.

Status: **built** = exists in the repo now. **planned** = will be created by whoever implements the requirements listed.
The planned field lists are a starting point, not a contract: change them when a requirement needs it, but check the
"shared collections" below first, because other people read those fields.

## Conventions

- Model names are singular PascalCase (`Course`), fields are camelCase, references store an ObjectId (`ref: 'User'`).
- Every schema uses `{ timestamps: true }` (gives `createdAt` and `updatedAt`).
- **Deactivate, never delete** accounts, advisors and history (`isActive`, status fields). The workbook asks for history to be kept.
- Enum values (roles, majors, seasons, slot types...) live in `server/src/config/constants.js`, never typed inline in several places.
- Timetable times are `"HH:mm"` strings, days are `Saturday` to `Thursday`. Academic-term dates and deadlines are full MongoDB `Date` instants, serialized as UTC ISO timestamps; they are not timetable time-of-day strings.
- Seed data for your collections goes in `server/seeds/NN-name.seed.js`.

## Collections

### Built

| Model              | Purpose                                                                                                                                                                                                                                   | Key fields                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Used by (REQ)                                                    |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `User`             | Login identity for all 5 roles. Students use `@student.guc.edu.eg`, staff `@guc.edu.eg`. Updated with password comparison safety, account status flags (`isActive`, `status`), and password reset token tracking.                           | `email` (unique), `passwordHash` / `password` (hidden by default), `fullName`, `role`, `isActive`, `status`, `resetToken`, `resetTokenExpires`                                                                                                                                                                                                                                                                                                                | 001-005, 010, everything that needs "who is logged in"           |
| `Student`          | Academic profile of a student, 1:1 with a `User` whose role is a student role.                                                                                                                                                            | `user`, `studentId` (unique), `faculty`, `major`, `currentSemester`, `gpa`, `completedHours`, `academicStanding`, `advisingReasons[]`, `advisor` (-> User), `groupNumber`, `workflowStatus`                                                                                                                                                                                                                                                                | 004, 006-009, 014-015, 030, 050-053                              |
| `RevokedToken`     | A login token that was logged out. `authenticate` rejects every token listed here. Rows delete themselves when the token would have expired anyway (TTL index). Tracks revoked tokens tied to a specific `user`.                          | `jti` (the token's unique id, unique), `user`, `expiresAt`                                                                                                                                                                                                                                                                                                                                                                                                 | 003, every protected endpoint                                    |
| `Course`           | Catalogue entry (electives included). The administrator creates, views and edits courses.                                                                                                                                                 | `code` (unique, matches `COURSE_CODE_REGEX`, e.g. `CSEN 102`), `name`, `creditHours`, `lectureHours`, `tutorialHours`, `labHours`, `type` (core/elective/huma), `majors[]`, `recommendedSemesters[]` (`{ major, semester 1-10 }`), `offeringSeasons[]`, `prerequisites[]` (course codes)                                                                                                                                                                   | 018-020 (021 and 128 still to come); read by 022-029 and 054-056 |
| `Notification`     | An in-app notification for one user. Never deleted, only marked as read.                                                                                                                                                                  | `user`, `type` (general/account/advising/schedule), `title`, `message`, `ref` (optional `kind` + `id` of the related record), `isRead`, `readAt`                                                                                                                                                                                                                                                                                                           | 005, and every feature that notifies a user (Sprint 2: 117-120)  |
| `Term` (**built**) | An academic term with its dates and deadlines.                                                                                                                                                                                            | `academicYear`, `season` (Winter/Spring/Summer), `termStart`, `termEnd`, `teachingStart`, `teachingEnd`, `advisingDeadline`, `swapDeadline`; unique on year + season                                                                                                                                                                                                                                                                                       | 016, 017                                                         |
| `Offering`         | A catalogue course offered in one academic term, with embedded teaching slots.                                                                                                                                                            | `course` (-> Course), `term` (-> Term), `instructors[]` (names), `eligibleGroups[]`, `isPublished`, `slots[]`; unique on course + term                                                                                                                                                                                                                                                                                                                     | 022 (USS-35); future consumers 023, 025-027                      |
| `ScheduleTemplate` | Standard weekly schedule of one normal-student group (term + major + semester + group), built by the Coordinator from published offerings. **This is the version in use; it extends the planned `slotIds[]` design without breaking it.** | `term`, `major`, `semester`, `groupNumber`, `status` (`draft`/`published`), `courses[]` (`offering` + `slots[]` of `slotId` and nullable `week` `A`/`B` for an every-other-week session, `null` = weekly; `slotIds[]` is still stored and kept in sync automatically, and data sent with only `slotIds[]` is saved as all weekly), `createdBy` (-> User, optional); unique on term + major + semester + group. Rules and the edit lock: design decision 11 | 028, 029, 030                                                    |
| `Schedule`         | A student's schedule for one term.                                                                                                                                                                                                        | `student`, `term`, `kind` (`standard`/`advising`), `status`, `groupNumber`, `template`, `entries[]` (`offering`, `courseCode`, `slotType`, `slotId`); unique on student + term                                                                                                                                                                                                                                                                             | 030-034, 049                                                     |
| `AcademicRecord`   | One row per course attempt (history, transcript, failed courses). A makeup is its own row (`sitting`).                                                                                                                                    | `student` (-> Student), `courseCode`, `courseName`, `creditHours`, `academicYear`, `season`, `sitting` (regular/first_makeup/second_makeup), `status` (passed/failed/current/unattended), `grade` (required for passed/failed), `gradePoint`; unique on student + course + year + season + sitting                                                                                                                                                         | 054-056, 061                                                     |
| Model | Purpose | Key fields | Used by (REQ) |
|---|---|---|---|
| `User` | Login identity for all 5 roles. Students use `@student.guc.edu.eg`, staff `@guc.edu.eg`. | `email` (unique), `passwordHash` (hidden by default), `fullName`, `role`, `isActive`, `statusChangedAt`, `statusChangedBy` (-> User, who last activated/deactivated the account), `resetToken`, `resetTokenExpires` (one-time password-reset code and its expiry, REQ-002) | 001-005, 010, everything that needs "who is logged in" |
| `Student` | Academic profile of a student, 1:1 with a `User` whose role is a student role. | `user`, `studentId` (unique), `faculty`, `major`, `currentSemester`, `gpa`, `completedHours`, `academicStanding`, `advisingReasons[]`, `advisor` (-> User), `groupNumber`, `workflowStatus` | 004, 006-009, 014-015, 030, 050-053 |
| `RevokedToken` | A login token that was logged out. `authenticate` rejects every token listed here. Rows delete themselves when the token would have expired anyway (TTL index). | `jti` (the token's unique id, unique), `user`, `expiresAt` | 003, every protected endpoint |
| `Course` | Catalogue entry (electives included). The administrator creates, views and edits courses. | `code` (unique, matches `COURSE_CODE_REGEX`, e.g. `CSEN 102`), `name`, `creditHours`, `lectureHours`, `tutorialHours`, `labHours`, `type` (core/elective/huma), `majors[]`, `recommendedSemesters[]` (`{ major, semester 1-10 }`), `offeringSeasons[]`, `prerequisites[]` (course codes) | 018-020 (021 and 128 still to come); read by 022-029 and 054-056 |
| `Notification` | An in-app notification for one user. Never deleted, only marked as read. | `user`, `type` (general/account/advising/schedule), `title`, `message`, `ref` (optional `kind` + `id` of the related record), `isRead`, `readAt` | 005, and every feature that notifies a user (Sprint 2: 117-120) |
| `Term` (**built**) | An academic term with its dates and deadlines. | `academicYear`, `season` (Winter/Spring/Summer), `termStart`, `termEnd`, `teachingStart`, `teachingEnd`, `advisingDeadline`, `swapDeadline`; unique on year + season | 016, 017 |
| `Offering` | A catalogue course offered in one academic term, with embedded teaching slots. | `course` (-> Course), `term` (-> Term), `instructors[]` (names), `eligibleGroups[]`, `isPublished`, `slots[]`; unique on course + term | 022 (USS-35); future consumers 023, 025-027 |
| `ScheduleTemplate` | Standard weekly schedule of one normal-student group (term + major + semester + group), built by the Coordinator from published offerings. **This is the version in use; it extends the planned `slotIds[]` design without breaking it.** | `term`, `major`, `semester`, `groupNumber`, `status` (`draft`/`published`), `courses[]` (`offering` + `slots[]` of `slotId` and nullable `week` `A`/`B` for an every-other-week session, `null` = weekly; `slotIds[]` is still stored and kept in sync automatically, and data sent with only `slotIds[]` is saved as all weekly), `createdBy` (-> User, optional); unique on term + major + semester + group. Rules and the edit lock: design decision 11 | 028, 029, 030 |
| `Schedule` | A student's schedule for one term. | `student`, `term`, `status`, `groupNumber`, `template` (-> ScheduleTemplate); the sessions are derived from the template, not stored as `entries[]`; unique on student + term | 030-034, 049 |
| `AcademicRecord` | One row per course attempt (history, transcript, failed courses). A makeup is its own row (`sitting`). | `student` (-> Student), `courseCode`, `courseName`, `creditHours`, `academicYear`, `season`, `sitting` (regular/first_makeup/second_makeup), `status` (passed/failed/current/unattended), `grade` (required for passed/failed), `gradePoint`; unique on student + course + year + season + sitting | 054-056, 061 |
| `Wallet` | One wallet per advising student. The balance changes only together with a `WalletTransaction` row. | `student` (-> Student, unique), `balance` (min 0) | 089; future writers 091, 102 |
| `WalletTransaction` | One refund credit or payment debit on a student's wallet. Rows are never edited or deleted. | `student` (-> Student), `type` (credit/debit), `amount` (min 1), `balanceAfter` (min 0), `description`, `related` (optional `kind` + `id` of the request or payment); index on student + createdAt | 089; future writers 091, 102 |

### Planned (Sprint 1)

The remaining planning rows are team reference only. `Term`, `Offering`, `AcademicRecord`, `Wallet` and `WalletTransaction` are built; their current contracts are detailed below.

| Model | Purpose | Key fields | REQ |
|---|---|---|---|
| `Advisor` | An advisor User added to / removed from the advising system. | `user` (unique), `status` (`active`/`removed`), `addedBy`, `addedAt`, `removedAt` | 011-013 |
| `AdvisorAssignment` | History of which advisor had which student. | `student`, `advisor`, `assignedBy`, `assignedAt`, `unassignedAt` (empty = current) | 014, 015 |
| `Preference` | A student's scheduling preferences for a term. | `student`, `term`, `preferredDays[]`, `avoidedDays[]`, `desiredDaysOff[]`, time ranges, `preferredGroups[]`, `priorityOrder[]`, `note`; unique on student + term | 057, 058 |
| `PasswordResetOtp` | One-time password for password reset, stored hashed, expires automatically (TTL index on `expiresAt`). | `user`, `otpHash`, `expiresAt`, `attempts`, `usedAt` | 002 |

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
publication in its atomic seat update. Editing or deleting offerings remains outside the
current scope. See [REQ-22.md](REQ-22.md) and [REQ-23.md](REQ-23.md) for API contracts and
verification.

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

### Planned (Sprint 2, sketch only)

`SwapRequest`, `SlotChangeRequest`, `MandatoryRemovalRequest`, `ExtraHoursRequest`, `FinancialRecord`, `GraduationPlan`,
`ExitExamRequest`, `ScheduleActivity` (audit log of processing/reopening), `CalendarConnection`. Design them when Sprint 2 starts.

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
  Student ||--o| Wallet : "owns"
  Student ||--o{ WalletTransaction : "history"
  User ||--o{ Notification : "receives"
  User ||--o{ RevokedToken : "logged-out tokens"
  User ||--o{ RevokedToken : "logged-out tokens"
```

## Shared collections: talk before changing

These are read by several features. Adding a field is fine; renaming, removing or changing the meaning of one needs a message to the team first.

- **User, Student**: everyone.
- **Term, Course, Offering**: templates, schedules, swaps, advising. The owners of REQ-016/017, 018-021 and 022-027 should merge their models into `dev` early (first 1-2 days), because schedule work depends on them.
- **Schedule**: REQ-030-034 and 049 now, the whole advising workflow in Sprint 2.
- **Wallet, WalletTransaction**: REQ-089 now; wallet payment and refunds in Sprint 2.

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
10. **Course rules.** The code can never be changed after creation (other courses list it as a prerequisite). Every course has at least one major, one offering season and one `recommendedSemesters` entry. Each `recommendedSemesters.major` must also be in `majors`, with at most one entry per major, so a course can sit in a different semester for each major (e.g. `DMET 502`). A prerequisite must be an existing course code and cannot be the course itself. Codes are stored exactly as typed (surrounding spaces are trimmed).
11. **Schedule templates (REQ-028, REQ-029)** store only references (`offering` + `slotId`), never times or rooms: day, time and room are read from `Offering.slots`. Rules:
   - The sessions a course needs come from its `lectureHours`, `tutorialHours` and `labHours` (2 hours = 1 session). An odd hour is one every-other-week session (`week` `A` or `B`, `null` = weekly); the Coordinator chooses which offered slot it is.
   - A template for group N uses only slots whose own `groupNumber` is N.
   - Two sessions may not overlap, except two every-other-week sessions of the same type (lecture with lecture, tutorial with tutorial, lab with lab) in different weeks.
   - A draft may be partial but never wrong; publishing needs every course fully covered.
   - Only the picks and the draft/published status can change (term, major, semester and group are fixed), and only until a `Schedule` references the template through `Schedule.template`. After that `PATCH` answers 409, so REQ-030 must store `Schedule.template` as the template's ObjectId.
12. **Wallet (REQ-089).** The balance is stored on `Wallet` and every change to it is recorded as one `WalletTransaction` with the resulting `balanceAfter`, so the history always explains the balance. Transactions are never edited or deleted; a mistake is corrected with a new transaction. A student without a wallet is shown balance 0 rather than creating an empty wallet on read.

## Open questions (decide once, then update constants and this file)

- Student ID format: the workbook says `XX-XXXX` but its example is `64-12345`. The code accepts 4 or 5 digits after the dash (`STUDENT_ID_REGEX`).
- Course majors: `Course.majors` and `recommendedSemesters[].major` use `MAJORSCODE` (`CSEN`, `DMET`), while `Student.major` uses `MAJORS` (`CS`, `DMET`). Decide whether to merge them into one constant.
- Week days: `Saturday` to `Thursday` is assumed. Confirm against the university timetable.
- Probation threshold used by the seed data: GPA 3.7 or higher counts as probation (taken from the workbook); real rules belong to the student-standing feature.
- Swap destinations (REQ-034): the workbook only says groups "whose registered course-code set exactly matches the student's subjects". The code also excludes the student's own group and offers groups of another major or semester when the course set is identical. Both points are provisional until the PO confirms them and live in `isEligibleDestination` (`swapDestination.service.js`). No model change.
