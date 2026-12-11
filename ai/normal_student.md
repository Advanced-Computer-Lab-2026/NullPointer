# Normal student

## Role and scope

A normal student uses a processed standard schedule built from the published template for their assigned group. The student acts on their own account, schedule and swap requests. Staff manage terms, offerings, templates and group assignments. All five roles can sign in with an existing active GUC account, reset a password, sign out, see their own profile and read or mark their own notifications. There is no self-registration.

## Can do in USS

- View their own processed weekly schedule, days off, registered courses and credit-hour total, and the lecture, tutorial and lab details for a registered course. Download or print the processed schedule and connect it to a supported calendar through OAuth.
- Inspect eligible destination groups and their complete schedules for a whole-schedule swap. Eligible groups must be in the same term and have exactly the same course-code set.
- Before the swap deadline, submit one active request naming one or more eligible destination groups. The system takes the current group and schedule from the processed record; the student cannot edit them.
- See open requests they are eligible to complete without seeing the requester's identity. Complete an eligible request, atomically exchanging both students' groups and all schedule slots after the system rechecks the deadline, term, subjects, processed schedules and request status.
- See the status and group details of their own swap requests, and withdraw one while it remains open. Receive notifications relevant to their swaps and schedule.

## Cannot do or see

- Cannot see another student's identity through an open swap request, access another student's private profile or schedule, or swap to a group with different registered courses.
- Cannot complete an expired, withdrawn, completed or otherwise ineligible request; withdraw a request after it is no longer open; or make a partial swap.
- Cannot create or edit terms, offerings, templates or advising schedules; assign groups; decide requests; or access staff reports and financial records.
- Cannot use the advising student's preferences, slot-change, extra-hours, wallet, transcript or graduation-plan workflows solely by holding this role.

## Example questions for Ask Wovn

- When is my next class, and where?
- Show my available swap destinations.
- Do I have new notifications?
- What is my weekly schedule?

## What Ask Wovn can currently access

Ask Wovn can read this student's visible schedule, recent notifications, own profile, available swap terms and swap destinations. After a separate explicit confirmation, it can submit a whole-schedule swap request for eligible destination groups or mark all own notifications read. The existing Node service rechecks swap rules when confirmed. Swap request lists are unavailable through chat because their current GET services also expire requests as a side effect. Completing or withdrawing a swap remains on the swap page.

Sources: `docs/functionalreqs.xlsx`, Functional Requirements REQ-001–005, 031–039, 049, 116–117; `README.md`, “Normal student”; `docs/ASK_WOVN.md`; `docs/AI_LAYER_RETEST_2026-12-07.md`.
