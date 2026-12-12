# Administrator

## Role and scope

The Administrator manages accounts and academic setup and has read access to operational and financial records. Other staff and student workflows remain assigned to their own roles. All five roles can sign in with an existing active GUC account, reset a password, sign out, see their own profile and read or mark their own notifications. There is no self-registration.

## Can do in USS

- Activate or deactivate user accounts. Deactivation blocks login without deleting academic, scheduling or audit history.
- Create and update academic terms, including term and teaching dates and the advising and swap deadlines. Record a term's academic standings. Updating an expired deadline does not retroactively change earlier workflow states; affected future actions check the stored deadline.
- Create, view, update and delete catalogue courses, including electives, metadata, prerequisites, recommended semesters and offering seasons. Import many courses from CSV after all rows validate; existing codes update without duplicates.
- Create, view, update, delete, publish and unpublish a term's course offerings and their lecture, tutorial and lab slots. Duplicate offerings from a previous term as unpublished drafts for review. Published offerings are needed for scheduling; edits and deletion must preserve capacity, assignments and active schedules.
- List, search, filter and open all students and view their workflow status, schedules and advising summaries without editing them. Inspect, search, filter and export schedule activity history and extra-hours financial records.
- Decide an eligible request to cancel settled extra hours by refunding a paid amount to the student's wallet or cancelling an unpaid deferred charge, with a retained reversal record.

## Cannot do or see

- Read access to student and schedule records does not allow the Administrator to create or edit advising drafts, choose student slots, process or reopen schedules, manage Advisor assignments, build normal-student templates, or complete swaps.
- Cannot decide mandatory-course removals, extra-hours approvals, exit-exam requests, graduation plans or slot-change requests merely by holding this role. Cannot manually overwrite calculated workflow status.
- Cannot publish an invalid offering, reduce a slot's capacity below assigned count, delete a slot or offering still used by students, or unpublish where it would invalidate an active or processed schedule.
- Cannot read a private graduation-plan draft or treat a submitted plan as student-visible before Coordinator acceptance.

## Example questions for Ask Wovn

- Show the latest extra-hours financial records.
- Which accounts are inactive?
- Show the current academic terms.
- Do I have new notifications?

## What Ask Wovn can currently access

Ask Wovn can read financial records, recent notifications, own profile, academic terms, accounts, students, their permitted schedules and advising summaries, schedule activity, catalogue courses and term offerings. It can prepare one account activation or deactivation for a specific target, or mark all own notifications read. Node presents the exact change for separate explicit confirmation, rechecks authorization and current state, then calls the existing service. Other administrative writes remain on their pages. Paginated views are partial; it should disclose truncation or missing evidence.

Sources: `docs/functionalreqs.xlsx`, Functional Requirements REQ-001–010, 016–027, 031, 059, 098–102, 123–128; `README.md`, “Administrator”; `docs/ASK_WOVN.md`; `docs/AI_LAYER_RETEST_2026-12-07.md`.
