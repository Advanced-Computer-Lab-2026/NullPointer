### User - Missing fields in doc
- Doc says: `email` (unique), `passwordHash` (hidden by default), `fullName`, `role`, `isActive`, `statusChangedAt`, `statusChangedBy` (-> User, who last activated/deactivated the account)
- Code says: `email`, `passwordHash`, `fullName`, `role`, `isActive`, `statusChangedAt`, `statusChangedBy`, `resetToken`, `resetTokenExpires` (server/src/models/User.js)
- Proposed fix: `email` (unique), `passwordHash` (hidden by default), `fullName`, `role`, `isActive`, `statusChangedAt`, `statusChangedBy` (-> User), `resetToken`, `resetTokenExpires`

### Student - Field mismatch
- Doc says: `user`, `studentId` (unique), `faculty`, `major`, `currentSemester`, `gpa`, `completedHours`, `academicStanding`, `advisingReasons[]`, `advisor` (-> User), `groupNumber`, `workflowStatus`
- Code says: `user`, `studentId`, `faculty`, `major`, `currentSemester`, `gpa`, `completedHours`, `academicStanding`, `advisingReasons`, `advisor`, `groupNumber`, `workflowStatus` (server/src/models/Student.js)
- Proposed fix: No change needed to Key fields (they match), but note that `major` is optional in code.

### RevokedToken - Matches
- Doc says: `jti` (the token's unique id, unique), `user`, `expiresAt`
- Code says: `jti`, `user`, `expiresAt` (server/src/models/RevokedToken.js)
- Proposed fix: No change needed.

### Course - Field mismatch
- Doc says: `code` (unique...), `name`, `creditHours`, `lectureHours`, `tutorialHours`, `labHours`, `type` (core/elective/huma), `majors[]`, `recommendedSemesters[]` (`{ major, semester 1-10 }`), `offeringSeasons[]`, `prerequisites[]` (course codes)
- Code says: `code`, `name`, `creditHours`, `lectureHours`, `tutorialHours`, `labHours`, `type`, `majors`, `recommendedSemesters` (sub-doc: `major`, `semester`), `offeringSeasons`, `prerequisites` (server/src/models/Course.js)
- Proposed fix: No change needed.

### Notification - Field mismatch
- Doc says: `user`, `type` (general/account/advising/schedule), `title`, `message`, `ref` (optional `kind` + `id` of the related record), `isRead`, `readAt`
- Code says: `user`, `type`, `title`, `message`, `ref` (sub-doc: `kind`, `id`), `isRead`, `readAt` (server/src/models/Notification.js)
- Proposed fix: No change needed.

### Term - Matches
- Doc says: `academicYear`, `season` (Winter/Spring/Summer), `termStart`, `termEnd`, `teachingStart`, `teachingEnd`, `advisingDeadline`, `swapDeadline`
- Code says: `academicYear`, `season`, `termStart`, `termEnd`, `teachingStart`, `teachingEnd`, `advisingDeadline`, `swapDeadline` (server/src/models/Term.js)
- Proposed fix: No change needed.

### Offering - Field mismatch
- Doc says: `course` (-> Course), `term` (-> Term), `instructors[]` (names), `eligibleGroups[]`, `isPublished`, `slots[]`
- Code says: `course`, `term`, `instructors`, `eligibleGroups` (sub-doc: `major`, `semester`), `isPublished`, `slots` (sub-doc: `type`, `groupNumber`, `day`, `startTime`, `endTime`, `room`, `maxCapacity`, `assignedCount`) (server/src/models/Offering.js)
- Proposed fix: No change needed.

### ScheduleTemplate - Field mismatch
- Doc says: `term`, `major`, `semester`, `groupNumber`, `status` (`draft`/`published`), `courses[]` (`offering` + `slots[]` of `slotId` and nullable `week` `A`/`B` for an every-other-week session, `null` = weekly; `slotIds[]` is still stored and kept in sync automatically, and data sent with only `slotIds[]` is saved as all weekly), `createdBy` (-> User, optional)
- Code says: `term`, `major`, `semester`, `groupNumber`, `status`, `courses` (sub-doc: `offering`, `slots` {`slotId`, `week`}, `slotIds`), `createdBy` (server/src/models/ScheduleTemplate.js)
- Proposed fix: No change needed.

### Schedule - Field mismatch
- Doc says: `student`, `term`, `kind` (`standard`/`advising`), `status`, `groupNumber`, `template`, `entries[]` (`offering`, `courseCode`, `slotType`, `slotId`)
- Code says: `student`, `term`, `status`, `groupNumber`, `template` (server/src/models/Schedule.js)
- Proposed fix: `student`, `term`, `status`, `groupNumber`, `template`. Remove `kind` and `entries[]` as they are not in the model (sessions are derived from template).
