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
| `Advisor` | An advisor User added to / removed from the advising system. | `user` (unique), `status` (`active`/`removed`), `addedBy`, `addedAt`, `removedAt` | 011-013[cite: 3] |

### Planned (Sprint 1)

| Model | Purpose | Key fields | REQ |
|---|---|---|---|
| `AdvisorAssignment` | History of which advisor had which student. | `student`, `advisor`, `assignedBy`, `assignedAt`, `unassignedAt` (empty = current) | 014, 015 |
| `Term` | An academic term with its dates and deadlines. | `academicYear`, `season` (Winter/Spring/Summer), `termStart`, `termEnd`, `teachingStart`, `teachingEnd`, `advisingDeadline`, `swapDeadline`; unique on year + season | 016, 017 |
| `Course` | Catalogue entry (electives included). | `code` (unique, exactly as in the curriculum sheet, e.g. `CSEN 102`), `name`, `creditHours`, `type` (core/elective/huma), `majors[]`, `recommendedSemester`, `offeringSeasons[]`, `prerequisites[]` (course codes), `lectureHours`, `tutorialHours`, `labHours` | 018-021, 128 |
| `Offering` | A course offered in a term, with its slots. | `course`, `term`, `instructors[]`, `eligibleGroups[]` (major + semester), `isPublished`, `slots[]` (embedded: `type`, `groupNumber`, `day`, `startTime`, `endTime`, `room`, `maxCapacity`, `assignedCount`); unique on course + term | 022, 023, 025-027 |
| `ScheduleTemplate` | Standard schedule for a major + semester + group (normal students). | `term`, `major`, `semester`, `groupNumber`, `courses[]` (`offering` + `slotIds[]`) | 028, 029 |
| `Schedule` | A student's schedule for one term. | `student`, `term`, `kind` (`standard`/`advising`), `status`, `groupNumber`, `template`, `entries[]` (`offering`, `courseCode`, `slotType`, `slotId`); unique on student + term | 030-034, 049 |
| `AcademicRecord` | One row per course attempt: history, transcript, failed courses. | `student`, `courseCode`, `courseName`, `creditHours`, `academicYear`, `season`, `status` (passed/failed/current/unattended), `grade`, `gradePoint` | 054-056, 061 |
| `Preference` | A student's scheduling preferences for a term. | `student`, `term`, `preferredDays[]`, `avoidedDays[]`, `desiredDaysOff[]`, time ranges, `preferredGroups[]`, `priorityOrder[]`, `note`; unique on student + term | 057, 058 |
| `Notification` | In-app notifications. | `user`, `type`, `title`, `message`, `ref` (kind + id), `isRead`, `readAt` | 005 |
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