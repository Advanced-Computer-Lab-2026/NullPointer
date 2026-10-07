### README.md - Quick start command
- Where: line 12: `npm run install:all`
- Problem: The command `npm run install:all` is listed in README.md and exists in the root `package.json`, but the description in `docs/PROJECT_STRUCTURE.md` (line 18) only says "Root scripts only: `npm run install:all`...". This is correct, but I should verify if it's used consistently. Actually, the problem is that `npm run seed:reset` is mentioned in line 20 of README.md but is NOT listed as a root script in `package.json` (it is only in `server/package.json`).
- Proposed fix: Change " `npm run seed:reset` (in `server/`)" to " `npm --prefix server run seed:reset`" or similar to be consistent with other root-level shortcuts, or explicitly state it must be run from the server directory.

### README.md - Command existence
- Where: line 22: `npm run format`
- Problem: `npm run format` is listed in README.md and exists in root `package.json`. Correct.
- Proposed fix: None.

### README.md - Seeded accounts
- Where: line 18-19: `admin@guc.edu.eg`, `coordinator@guc.edu.eg`, `advisor1@guc.edu.eg` or `ahmed.hassan@student.guc.edu.eg`.
- Problem: In `server/seeds/01-users.seed.js`, the emails are `admin@guc.edu.eg`, `coordinator@guc.edu.eg`, `advisor1@guc.edu.eg`... and the student email is generated as `ahmed.hassan@student.guc.edu.eg`. Correct.
- Proposed fix: None.

### README.md - Node version
- Where: line 7: "Node.js 20 or newer"
- Problem: `server/package.json` (line 8) and `client/package.json` (line 7) both specify `"node": ">=20"`. Correct.
- Proposed fix: None.

### README.md - Shared Atlas cluster wording
- Where: line 7: "a MongoDB Atlas database"
- Problem: No wording suggests a shared cluster. Correct.
- Proposed fix: None.

### CONTRIBUTING.md - Path existence
- Where: line 42: `npm run format`
- Problem: `npm run format` exists in root `package.json`. Correct.
- Proposed fix: None.

### CONTRIBUTING.md - Doc reference
- Where: line 37: `docs/PROJECT_STRUCTURE.md`
- Problem: File exists. Correct.
- Proposed fix: None.

### docs/PROJECT_STRUCTURE.md - Root scripts
- Where: line 18: `npm run install:all`, `npm run dev`, `npm run seed`, `npm test`, `npm run build`, `npm run format`.
- Problem: All these exist in root `package.json`. Correct.
- Proposed fix: None.

### docs/PROJECT_STRUCTURE.md - server/src/routes
- Where: line 39: `health.routes.js`, `auth.routes.js`, `advising-students.routes.js`, `profile.routes.js`, `notifications.routes.js`, `users.routes.js`.
- Problem: `server/src/routes/` also contains `courses.routes.js`, `terms.routes.js`, `advisor.routes.js`, `offerings.routes.js`, `schedule-assignments.routes.js`, `schedule-templates.routes.js`. These are missing from the list.
- Proposed fix: Add `courses.routes.js`, `terms.routes.js`, `advisor.routes.js`, `offerings.routes.js`, `schedule-assignments.routes.js`, and `schedule-templates.routes.js` to the list.

### docs/PROJECT_STRUCTURE.md - server/src/controllers
- Where: line 40: `auth.controller.js`, `advisingStudents.controller.js`, `profile.controller.js`, `notifications.controller.js`, `users.controller.js`.
- Problem: `server/src/controllers/` also contains `course.controller.js`, `term.controller.js`, `advisor.controller.js`, `offering.controller.js`, `scheduleAssignment.controller.js`, `scheduleTemplate.controller.js`. These are missing.
- Proposed fix: Add `course.controller.js`, `term.controller.js`, `advisor.controller.js`, `offering.controller.js`, `scheduleAssignment.controller.js`, and `scheduleTemplate.controller.js` to the list.

### docs/PROJECT_STRUCTURE.md - server/src/services
- Where: line 41: `auth.service.js`, `advisingStudents.service.js`, `profile.service.js`, `notification.service.js`, `users.service.js`.
- Problem: `server/src/services/` also contains `emailOTP.service.js`, `course.service.js`, `term.service.js`, `offering.service.js`, `scheduleAssignment.service.js`, `scheduleSessions.service.js`, `scheduleTemplate.service.js`. These are missing.
- Proposed fix: Add `emailOTP.service.js`, `course.service.js`, `term.service.js`, `offering.service.js`, `scheduleAssignment.service.js`, `scheduleSessions.service.js`, and `scheduleTemplate.service.js` to the list.

### docs/PROJECT_STRUCTURE.md - server/src/models
- Where: line 42: `User.js`, `Student.js`, `RevokedToken.js`, `Notification.js`.
- Problem: `server/src/models/` also contains `Term.js`, `Course.js`, `Offering.js`, `Schedule.js`, `ScheduleTemplate.js`. These are missing.
- Proposed fix: Add `Term.js`, `Course.js`, `Offering.js`, `Schedule.js`, and `ScheduleTemplate.js` to the list.

### docs/PROJECT_STRUCTURE.md - server/seeds
- Where: line 45: `01-users.seed.js`, `02-notifications.seed.js`, `05-advising-reasons.seed.js`.
- Problem: `server/seeds/` also contains `index.js`, `02-schedule-template-demo.seed.js`, `03-courses.seed.js`, `04-terms.seed.js`, `05-normal-students-demo.seed.js`. These are missing.
- Proposed fix: Add `index.js`, `02-schedule-template-demo.seed.js`, `03-courses.seed.js`, `04-terms.seed.js`, and `05-normal-students-demo.seed.js` to the list.

### docs/PROJECT_STRUCTURE.md - client/src/api
- Where: line 72: `http.js`, `auth.js`, `advisingStudents.js`, `profile.js`, `notifications.js`.
- Problem: `client/src/api/` also contains `courses.js`, `terms.js`, `offerings.js`, `scheduleAssignments.js`, `scheduleTemplates.js`, `users.js`. These are missing.
- Proposed fix: Add `courses.js`, `terms.js`, `offerings.js`, `scheduleAssignments.js`, `scheduleTemplates.js`, and `users.js` to the list.

### docs/PROJECT_STRUCTURE.md - client/src/pages
- Where: line 73: `auth/LoginPage.jsx`, `HomePage.jsx`, `NotFoundPage.jsx`, `advisingStudents/AdvisingStudentsPage.jsx`, `advisingStudents/AdvisingStudentDetailsPage.jsx`, `profile/ProfilePage.jsx`, `notifications/NotificationsPage.jsx`, `users/UserAccountsPage.jsx`.
- Problem: `client/src/pages/` also contains `courses/CourseDetailsDialog.jsx`, `courses/CourseFormDialog.jsx`, `courses/CoursesPage.jsx`, `terms/TermsPage.jsx`, `OfferingsPage.jsx`, `scheduleAssignments/ScheduleAssignmentsPage.jsx`, `scheduleTemplates/CreateScheduleTemplatePage.jsx`, `scheduleTemplates/EditScheduleTemplatePage.jsx`, `scheduleTemplates/ScheduleTemplatesPage.jsx`. These are missing.
- Proposed fix: Add the missing pages to the list.

### docs/PROJECT_STRUCTURE.md - client/src/components
- Where: line 74: `ForgotPassword.jsx`, `NotificationBell.jsx`.
- Problem: `client/src/components/` also contains `AdvisorInfo.jsx`, `ScheduleTemplateEditor.jsx`, `WeeklySchedule.jsx`. These are missing.
- Proposed fix: Add `AdvisorInfo.jsx`, `ScheduleTemplateEditor.jsx`, and `WeeklySchedule.jsx` to the list.

### docs/PROJECT_STRUCTURE.md - client/src/utils
- Where: line 79: `constants.js`.
- Problem: `client/src/utils/` also contains `formErrors.js`, `terms.js`, `offerings.js`, `scheduleTemplate.js`. These are missing.
- Proposed fix: Add `formErrors.js`, `terms.js`, `offerings.js`, and `scheduleTemplate.js` to the list.

### docs/schema.md - Model status
- Where: "Built" table.
- Problem: `Term` is marked as "built" (line 30), which is correct. `Offering` is "built" (line 31), which is correct. `ScheduleTemplate` is "built" (line 32), which is correct. `Schedule` is "built" (line 33), which is correct. `Course` is "built" (line 28), which is correct. `Notification` is "built" (line 29), which is correct.
- Proposed fix: None.

### docs/schema.md - Model fields
- Where: `User` model key fields (line 25).
- Problem: Lists `email`, `passwordHash`, `fullName`, `role`, `isActive`, `statusChangedAt`, `statusChangedBy`. Matches the logic in `server/seeds/01-users.seed.js` and general Mongoose patterns.
- Proposed fix: None.

Files with NO problems:
- .github/pull_request_template.md
