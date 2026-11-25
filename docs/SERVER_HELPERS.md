# Server helpers (Wave 0)

The helpers every Sprint 2 feature uses. They are built and tested; use them, do not copy their logic. Each shows a short example
and how to test code that uses it.

## 1. `notifyEvent` (REQ-005, 117, 119, 120)

File: `server/src/services/notification.service.js`. Events: `server/src/config/notificationEvents.js`.

```js
import { notifyEvent } from './notification.service.js';

// after the change is saved (not inside runInTransaction):
await notifyEvent('slotChange.decided', {
  users: [student.user],      // user ids for events sent to named people (a Student's `user` field)
  actor: viewer._id,          // optional: never notified about their own action
  requestId: request._id,     // optional: what the notification links to
  decision: 'approved',       // details the event message uses
  courseCode: 'CSEN 601',
  note: responseNote,
});
```

- Events sent to a role (for example `graduationPlan.submitted` goes to every active Coordinator) need no `users`.
- Every event has an `audience` (the roles it is for, REQ-117). A user in `users` whose role is not in it is skipped, so
  passing the wrong person never leaks an event to another student type.
- The request stores a Student id, not a user id? Use `notifyStudent('exitExam.decided', request.student, { actor,
  requestId, decision, note })`: it looks up that student's user and notifies only them, and never throws.
- A failure is logged and never undoes your change. An unknown event key throws in tests, so a typo is caught.
- Need a new event or a different message? Ask the Scrum Master; one catalogue keeps the wording consistent.
- Test it by mocking the service: `vi.mock('../src/services/notification.service.js', () => ({ notifyEvent: vi.fn() }))`, then
  `expect(notifyEvent).toHaveBeenCalledWith('slotChange.decided', expect.objectContaining({ decision: 'approved' }))`.

Event keys: swap.requested, swap.completed, swap.expired, advising.readyForReview, slotChange.decided, schedule.processed,
schedule.reopened, extraHours.decided, payment.paid, payment.deferred, payment.refunded, payment.deferralCancelled, reversal.rejected, graduationPlan.decided, exitExam.decided,
advisor.studentAssigned, slotChange.submitted, slotChange.withdrawn, graduationPlan.submitted, exitExam.requested,
mandatoryRemoval.requested, mandatoryRemoval.decided, mandatoryRemoval.scheduleChanged, extraHours.requested, reversal.requested,
advising.deadlineReminder.

## 2. `runInTransaction`

File: `server/src/utils/transaction.js`. Use it when one action changes more than one document and a half-done result would be wrong.

```js
import { runInTransaction } from '../utils/transaction.js';

const result = await runInTransaction(async (session) => {
  const seat = await Offering.updateOne(filter, { $inc: { 'slots.$.assignedCount': 1 } }, { session });
  if (seat.modifiedCount !== 1) throw ApiError.conflict('No seats left');
  await Schedule.updateOne({ _id: schedule._id }, update, { session });
  return schedule._id;
});
```

- Pass `session` to every database call inside. Keep the atomic seat filters inside the transaction.
- It may run your function again after a temporary error: do not send notifications or emails inside it.
- In tests, make it call the function directly: `vi.mock('../src/utils/transaction.js', () => ({ runInTransaction: (fn) => fn(null) }))`.

## 3. `recomputeWorkflowState` (REQ-006)

File: `server/src/services/workflowState.service.js`. `Student.workflowStatus` and `blockingStep` are derived. After an action that can
change them, call `await recomputeWorkflowState(studentId)`. Your area adds ONE rule file, loaded automatically:

```js
// server/src/services/workflowRules/slotChange.rule.js
import SlotChangeRequest from '../../models/SlotChangeRequest.js';
import { ADVISING_WORKFLOW_STATUSES, ROLES, SLOT_CHANGE_STATUS } from '../../config/constants.js';

export default {
  name: 'slotChange',
  priority: 50,                                    // base schedule rules are 10; the highest result wins
  async evaluate({ student, role }) {
    if (role !== ROLES.ADVISING_STUDENT) return null;
    const pending = await SlotChangeRequest.exists({ student: student._id, status: SLOT_CHANGE_STATUS.PENDING });
    if (!pending) return null;                     // null = this rule does not apply
    return { workflowStatus: ADVISING_WORKFLOW_STATUSES.CHANGE_REQUEST_PENDING, blockingStep: 'Slot-change request decision' };
  },
};
```

- `workflowStatus` must be in `WORKFLOW_STATUS_VALUES` and `blockingStep` in `BLOCKING_STEPS` (or `null`). Anything else throws.
- The status table and who owns which rule file is in `docs/schema.md` ("Workflow status and blocking step for Sprint 2").
- Test your rule file on its own: import it and call `evaluate({ student, role })` with mocked models.

## 4. Pagination (`utils/pagination.js`)

```js
import { paginate, parsePage } from '../utils/pagination.js';

const { page, limit } = parsePage(req.query);                       // ?page=2&limit=20, safe defaults, limit at most 100
const { items, meta } = await paginate(SwapRequest, filter, { page, limit, sort: { createdAt: -1 }, populate: 'student' });
res.json({ success: true, data: { items, meta } });                  // meta = { page, limit, total, pages }
```

## 5. Constants

`server/src/config/constants.js` has a Sprint 2 block with every status and rule number (`SWAP_REQUEST_STATUS`, `SLOT_CHANGE_STATUS`,
`EXTRA_HOURS_RATES`, `CREDIT_HOUR_LIMITS`, ...). Import them; never type `'pending'` or `800` yourself. Do not edit the block: ask.

## 6. `bachelorTermOf` (REQ-060, the bachelor term)

File: `server/src/services/bachelorTerm.js`. Rule: `docs/schema.md`, decision 22. Call it in **every** feature that adds a course
to a student's term or counts the term's hours (draft save, add course, slots, validation, hours, extra hours). It only reads the
database and imports no other service, so any service can import it.

```js
import { bachelorAddProblem, bachelorTermIssues, bachelorTermOf, bachelorTermView } from './bachelorTerm.js';

const bachelor = await bachelorTermOf(student._id, term);    // null = a normal term
// bachelor = { projectId, projectHours, courseCodes, requestStatus, approved, allowedCodes }
// allowedCodes: the project's courses once its extra-hours request is approved, otherwise []

const problem = bachelorAddProblem(bachelor, schedule.entries, newEntries);   // before saving: null, or why not
if (problem) throw ApiError.badRequest(problem, [{ path: 'entries', message: problem }]);

issues.push(...bachelorTermIssues(bachelor, schedule.entries));             // validation: { code: 'BACHELOR_TERM', message }
return { ...data, bachelorProject: bachelorTermView(bachelor) };            // what a panel shows (null in a normal term)
```

Testing: mock it, so the test needs no `BachelorProject` model, and give a student a bachelor term only where a test needs one.

```js
vi.mock('../src/services/bachelorTerm.js', async (importOriginal) => ({
  ...(await importOriginal()),
  bachelorTermOf: vi.fn(async () => null),
}));
bachelorTermOf.mockResolvedValue({ projectId: 'p1', projectHours: 20, courseCodes: ['CSEN 701'], requestStatus: 'approved',
  approved: true, allowedCodes: ['CSEN 701'] });
```
