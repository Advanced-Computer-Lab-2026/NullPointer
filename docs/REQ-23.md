# REQ-023: View Course Offerings for an Academic Term

An authenticated administrator can open **View course offerings**, choose a stored academic
term from the `academicYear — season` dropdown, then select an offering to inspect it. The
page never asks the administrator to type a database identifier.

## Read API

`GET /api/offerings?term=<termId>&page=1&limit=10` requires an administrator bearer token.
The term ID must be a 24-character hexadecimal ObjectId. The response includes every
publication state for that term and uses the standard paginated envelope:

```json
{
  "success": true,
  "data": ["offering records"],
  "meta": { "page": 1, "limit": 10, "total": 1, "pages": 1 }
}
```

`GET /api/offerings/:offeringId` also requires an administrator bearer token and returns
`{ "success": true, "data": { "offering": {} } }`. Both reads return `400` for malformed
IDs, `401` without valid authentication, `403` for non-administrators and `404` for a
missing selected term or offering.

## Displayed information

The selected-offering detail view shows the populated catalogue course, academic year and
season, assigned instructors, eligible major/semester groups and publication status. It
lists every lecture, tutorial and lab group with type, group number, day, start/end time,
room, maximum capacity, assigned-student count and server-calculated remaining capacity.

Published and unpublished offerings are both visible to an administrator. The view clearly
marks an unpublished offering as unavailable for scheduling. Schedule template selection
only includes published offerings in the selected term, and assignment atomically verifies
publication before taking a seat.

## UI behavior

The page handles loading, an empty term, request errors and retries for the term list,
offering list and detail view. It clears obsolete details when the term or page changes and
ignores late responses from an earlier selection. The list is paginated with previous and
next controls.

## Verification

Run the focused UI checks with:

```sh
npm --prefix client test -- tests/offerings-view-api.test.js tests/offerings-view.test.jsx
```

Run backend endpoint and coupling checks with:

```sh
npm --prefix server test -- tests/offerings-features.test.js tests/terms-features.test.js
```

The read-only database harness `server/tests/req23-readonly.qa.js` verifies existing test
records without creating, changing or deleting them. The latest results are recorded in
`codex-agent-notes/test-logs/feature_req_023_test_07_10_2026.md`.
