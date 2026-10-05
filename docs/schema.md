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
- Times are `"HH:mm"` strings, days are `Saturday` to `Thursday`.
- Seed data for your collections goes in `server/seeds/NN-name.seed.js`.

## Collections

### Built

| Model | Purpose | Key fields | Used by (REQ) |
|---|---|---|---|
| `User` | Login identity for all 5 roles. Students use `@student.guc.edu.eg`, staff `@guc.edu.eg`. | `email` (unique), `passwordHash` (hidden by default), `fullName`, `role`, `isActive` | 001-005, 010, everything that needs "who is logged in" |
| `Student` | Academic profile of a student, 1:1 with a `User` whose role is a student role. | `user`, `studentId` (unique), `faculty`, `major`, `currentSemester`, `gpa`, `completedHours`, `academicStanding`, `advisingReasons[]`, `advisor` (-> User), `groupNumber`, `workflowStatus` | 004, 006-009, 014-015, 030, 050-053 |
| `RevokedToken` | A login token that was logged out. `authenticate` rejects every token listed here. Rows delete themselves when the token would have expired anyway (TTL index). | `jti` (the token's unique id, unique), `user`, `expiresAt` | 003, every protected endpoint |
| `Course` | Catalogue entry (electives included). The administrator creates, views and edits courses. | `code` (unique, matches `COURSE_CODE_REGEX`, e.g. `CSEN 102`), `name`, `creditHours`, `lectureHours`, `tutorialHours`, `labHours`, `type` (core/elective/huma), `majors[]`, `recommendedSemesters[]` (`{ major, semester 1-10 }`), `offeringSeasons[]`, `prerequisites[]` (course codes) | 018-020 (021 and 128 still to come); read by 022-029 and 054-056 |
| `Notification` | An in-app notification for one user. Never deleted, only marked as read. | `user`, `type` (general/account/advising/schedule), `title`, `message`, `ref` (optional `kind` + `id` of the related record), `isRead`, `readAt` | 005, and every feature that notifies a user (Sprint 2: 117-120) |

### Planned (Sprint 1)

| Model | Purpose | Key fields | REQ |
|---|---|---|---|
| `Advisor` | An advisor User added to / removed from the advising system. | `user` (unique), `status` (`active`/`removed`), `addedBy`, `addedAt`, `removedAt` | 011-013 |
| `AdvisorAssignment` | History of which advisor had which student. | `student`, `advisor`, `assignedBy`, `assignedAt`, `unassignedAt` (empty = current) | 014, 015 |
| `Term` | An academic term with its dates and deadlines. | `academicYear`, `season` (Winter/Spring/Summer), `termStart`, `termEnd`, `teachingStart`, `teachingEnd`, `advisingDeadline`, `swapDeadline`; unique on year + season | 016, 017 |
| `Offering` | A course offered in a term, with its slots. | `course`, `term`, `instructors[]`, `eligibleGroups[]` (major + semester), `isPublished`, `slots[]` (embedded: `type`, `groupNumber`, `day`, `startTime`, `endTime`, `room`, `maxCapacity`, `assignedCount`); unique on course + term | 022, 023, 025-027 |
| `ScheduleTemplate` | Standard schedule for a major + semester + group (normal students). | `term`, `major`, `semester`, `groupNumber`, `courses[]` (`offering` + `slotIds[]`) | 028, 029 |
| `Schedule` | A student's schedule for one term. | `student`, `term`, `kind` (`standard`/`advising`), `status`, `groupNumber`, `template`, `entries[]` (`offering`, `courseCode`, `slotType`, `slotId`); unique on student + term | 030-034, 049 |
| `AcademicRecord` | One row per course attempt: history, transcript, failed courses. | `student`, `courseCode`, `courseName`, `creditHours`, `academicYear`, `season`, `status` (passed/failed/current/unattended), `grade`, `gradePoint` | 054-056, 061 |
| `Preference` | A student's scheduling preferences for a term. | `student`, `term`, `preferredDays[]`, `avoidedDays[]`, `desiredDaysOff[]`, time ranges, `preferredGroups[]`, `priorityOrder[]`, `note`; unique on student + term | 057, 058 |
| `PasswordResetOtp` | One-time password for password reset, stored hashed, expires automatically (TTL index on `expiresAt`). | `user`, `otpHash`, `expiresAt`, `attempts`, `usedAt` | 002 |
| `Wallet` + `WalletTransaction` | Balance and its history. The balance changes only together with a transaction row. | Wallet: `student` (unique), `balance`. Transaction: `student`, `type` (credit/debit), `amount`, `balanceAfter`, `description`, `related` | 089 |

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
  Offering ||--o{ Schedule : "entries point to its slots"
  Student ||--o{ AcademicRecord : "attempts"
  Student ||--o{ Preference : "submits"
  Student ||--|| Wallet : "owns"
  Student ||--o{ WalletTransaction : "history"
  User ||--o{ Notification : "receives"
  User ||--o{ RevokedToken : "logged-out tokens"
```

## Shared collections: talk before changing
These are read by several features. Adding a field is fine; renaming, removing or changing the meaning of one needs a message to the team first.
- **User, Student**: everyone.
- **Term, Course, Offering**: templates, schedules, swaps, advising. The owners of REQ-016/017, 018-021 and 022-027 should merge their models into `dev` early (first 1-2 days), because schedule work depends on them.
- **Schedule**: REQ-030-034 and 049 now, the whole advising workflow in Sprint 2.

## Design decisions
1. **One `User` collection with five roles** (`normal_student`, `advising_student`, `advisor`, `coordinator`, `administrator`): matches the five stakeholders in the workbook, so authorisation is a single check. A student moving from normal to advising is a change of `role`.
2. **Slots are embedded in `Offering`**, so a seat can be taken with one atomic update on one document (the "last seat" rules). Pattern:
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

## Open questions (decide once, then update constants and this file)
- Student ID format: the workbook says `XX-XXXX` but its example is `64-12345`. The code accepts 4 or 5 digits after the dash (`STUDENT_ID_REGEX`).
- Course majors: `Course.majors` and `recommendedSemesters[].major` use `MAJORSCODE` (`CSEN`, `DMET`), while `Student.major` uses `MAJORS` (`CS`, `DMET`). Decide whether to merge them into one constant.
- Week days: `Saturday` to `Thursday` is assumed. Confirm against the university timetable.
- Probation threshold used by the seed data: GPA 3.7 or higher counts as probation (taken from the workbook); real rules belong to the student-standing feature.
