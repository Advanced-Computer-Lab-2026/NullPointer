# REQ-22 / USS-35: Create a course offering

An administrator can deliver an existing catalogue course in an existing academic
term, record instructor names and eligible major/semester groups, choose publication
status, and create lecture, tutorial or lab groups with timetable and capacity fields.
An offering needs at least one teaching group; lab-only and tutorial-only offerings
are supported. Creation writes one `offerings` document with embedded slots and does
not create or update catalogue courses or academic terms.

## Prerequisites

1. Follow [ATLAS_SETUP.md](ATLAS_SETUP.md) and the [README quick start](../README.md)
   to install dependencies and configure `server/.env` for your own test database.
   Keep credentials and bearer tokens out of documentation and source control.
2. Start `npm run dev` from the repository root, or start `npm run dev:server` and
   `npm run dev:client` in separate terminals. Defaults are API port 5000 and client 5173.
3. Sign in as an administrator using a configured account. Obtain a Course `_id` from
   authenticated `GET /api/courses` in Postman or the browser Network response, or from
   Compass. The **Courses** screen does not display the ID. Use **Copy term ID** on the
   **Academic terms** screen or the term list endpoint for the Term `_id`. Create missing
   dependencies through their existing features.
   There is no hardcoded Course ID in the offering form; both reference fields start blank.
4. Choose a Course/Term pair that does not already have an offering. Ensure the database
   has Offering's unique `{ course: 1, term: 1 }` index so duplicate creation is protected.

Administrator dependency endpoints:

| Endpoint | Response / use |
| --- | --- |
| `GET /api/courses?page=1&limit=20` | `{ success: true, data: [course, ...], meta }`; use a returned course `_id`. Follow `meta.pages` to read further pages. |
| `GET /api/courses/:id` | `{ success: true, data: course }`; confirms a selected catalogue record. |
| `GET /api/terms?page=1&limit=20` | `{ success: true, data: [term, ...], meta }`; use a returned term `_id`. Follow `meta.pages` to read further pages. |

Academic year and season remain on the selected Term. Catalogue majors use `CSEN`/
`DMET` and recommended semesters 1-10; offering eligibility uses `CS`/`DMET` and semesters
1-12. No automatic curriculum-hour, season or eligibility inference is performed.

## Creation API

Send `POST /api/offerings` with `Authorization: Bearer <administrator-token>` and
`Content-Type: application/json`. Replace both placeholder IDs with actual values
returned by your database-backed dependency endpoints; the placeholders themselves
are intentionally not valid request IDs.

```json
{
  "course": "<existing-course-id>",
  "term": "<existing-term-id>",
  "instructors": ["Example Instructor"],
  "eligibleGroups": [{ "major": "CS", "semester": 7 }],
  "isPublished": true,
  "slots": [
    {
      "type": "lecture",
      "groupNumber": 1,
      "day": "Saturday",
      "startTime": "08:30",
      "endTime": "10:00",
      "room": "C1.101",
      "maxCapacity": 30
    },
    {
      "type": "tutorial",
      "groupNumber": 1,
      "day": "Sunday",
      "startTime": "10:00",
      "endTime": "11:30",
      "room": "C1.102",
      "maxCapacity": 20
    },
    {
      "type": "lab",
      "groupNumber": 1,
      "day": "Monday",
      "startTime": "12:00",
      "endTime": "13:30",
      "room": "Lab 1",
      "maxCapacity": 20
    }
  ]
}
```

Both IDs must be 24-character hexadecimal strings pointing to existing records.
Instructors are nonempty trimmed names, not User IDs. All six top-level fields are
required, with nonempty instructor, eligibility and slot arrays. Publication must be
a JSON Boolean. Eligibility major is `CS` or `DMET`, with an integer semester 1-12.

Slots require `lecture`/`tutorial`/`lab`, a positive whole group number, Saturday through
Thursday, valid zero-padded 24-hour `HH:mm` times with end strictly after start on the
same day, a nonempty room and positive whole maximum capacity. Group number and capacity
must be safe integers. Do not send `assignedCount` or `remainingCapacity`: the API rejects
them. The service initializes assignments to zero and the response computes remaining
capacity from maximum minus assignments. See [schema.md](schema.md) for persistence rules.

Success is HTTP 201:

```json
{
  "success": true,
  "data": {
    "offering": {
      "_id": "<generated-offering-id>",
      "course": "<selected-course-id>",
      "term": "<selected-term-id>",
      "instructors": ["Example Instructor"],
      "eligibleGroups": [{ "major": "CS", "semester": 7 }],
      "isPublished": true,
      "slots": [
        {
          "_id": "<generated-slot-id>",
          "type": "lecture",
          "groupNumber": 1,
          "day": "Saturday",
          "startTime": "08:30",
          "endTime": "10:00",
          "room": "C1.101",
          "maxCapacity": 30,
          "assignedCount": 0,
          "remainingCapacity": 30,
          "createdAt": "<UTC timestamp>",
          "updatedAt": "<UTC timestamp>"
        }
      ],
      "createdAt": "<UTC timestamp>",
      "updatedAt": "<UTC timestamp>"
    }
  }
}
```

The response above is an abbreviated shape showing one slot, not a complete captured
record. The three-slot request returns three slot objects with their writable fields,
generated identifiers and timestamps. Remaining capacity is serialized but is not a
stored database field. Mongoose also serializes `id` virtuals on the offering and slots,
and timestamps on eligible groups; these are omitted from this example.

| Status | Cause |
| --- | --- |
| `400` | Missing/invalid fields, invalid ID format, invalid times, or supplied server-owned counts. Validation errors include paths such as `slots.0.endTime`. |
| `401` | Missing, invalid, expired or revoked authentication. |
| `403` | Authenticated non-administrator. |
| `404` | `Academic term not found` or `Catalogue course not found`. |
| `409` | Duplicate Course/Term pair, enforced by the compound unique index. |

Errors use `{ success: false, message }`, with `details: [{ path, message }]` when supplied
by validation. Unknown fields are stripped by the shared validation middleware.

## Manual feature checks

1. Open **Create course offering** (`/offerings`) as an administrator. Confirm that Course
   and Term IDs are empty. Enter IDs from your current catalogue/term records; enter an
   instructor name, an eligible group and the sample teaching groups above. Enable
   **Publish offering** and submit. Confirm the success message and server result: selected
   references, instructor, eligibility, publication, offering ID and all three slots.
   Assigned counts must be zero; remaining counts must equal maximum capacities.
2. Verify database persistence using Compass on the configured test database. Open
   `offerings` and filter by the returned offering ID, or run this read-only query with
   that ID in mongosh:

   ```javascript
   db.offerings.findOne({ _id: ObjectId('<returned-offering-id>') })
   ```

   Confirm Course/Term references, embedded slot IDs, timetable values, capacities,
   `assignedCount: 0`, publication and timestamps. `remainingCapacity` should not appear
   in the stored document. Inspect referenced `courses`/`terms` records to confirm
   creation left them unchanged. Retain all test records; no reset or deletion is needed.
3. With a different unused Course/Term pair, create one lab group only, leave publication
   disabled and submit. Remove the initial lecture row after adding the lab row. Confirm
   lab-only creation succeeds and the result says **Unpublished**. Optionally repeat with
   tutorial-only or other nonempty combinations, using fresh pairs.
4. Submit the blank form or leave the room/capacity of a later slot missing. Confirm each
   invalid control is highlighted with its own inline message, and the first invalid
   control in visible form order receives focus and scrolls into view. Enter an end time
   equal to/before its start; confirm the end-time field is identified. Correct errors and
   verify untouched values remain.
5. Enter a malformed Course/Term ID. Confirm precise local field errors. To check a server
   reference error, use a well-formed ID verified absent from your test database, keeping
   all other values valid. Confirm 404 maps to the corresponding Course/Term field, scrolls
   there and preserves the form for correction/retry.
6. Reuse an already-created Course/Term pair with valid values. Confirm 409, highlights on
   the reference fields and no extra stored offering. API clients should also check that
   sending slot `assignedCount` or `remainingCapacity` returns 400 without creating a row.
7. Sign in as another role. Confirm the creation link is hidden and direct `/offerings`
   access redirects home. Call POST as that role and without a token: expect 403 and 401,
   respectively. Client visibility is supplementary to server authorization.
8. At a narrow mobile viewport, repeat field-error and result-table checks. Confirm the
   first invalid field remains reachable, controls work and the table scrolls within its
   container rather than widening the whole page.

There is no offering list/detail/update/delete API in this feature. Use the returned
record and database readback for persistence verification; refreshing the creation page
does not retrieve prior offerings. The internal `getPublishedOfferingForTerm` guard rejects
wrong-term/missing offerings with 404 and unpublished offerings with 403. It is covered by
backend tests; no scheduling endpoint or student assignment workflow is implemented here.

## Automated checks and recorded evidence

```bash
npm --prefix server test
npm --prefix client test
npm --prefix client run lint -- src
npm run build
```

The last post-merge run on 5 October 2026 passed 345 backend and 55 client tests, build,
lint and syntax checks. These automated suites use mocked/in-memory dependencies rather
than establishing a fresh live database/browser run. Earlier REQ-022 QA verified actual
Atlas persistence, browser creation/error/access behavior and independent database
readback before the final merge. Live checks were not rerun after that merge. Documentation
updates do not claim a new application test execution or full-application coverage.
