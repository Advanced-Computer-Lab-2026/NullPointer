import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Stack, Tooltip, Typography } from '@mui/material';
import {
  addDraftCourse,
  getAdvisingCourses,
  getDraftCourses,
  removeDraftCourse,
  saveMandatoryCourses,
} from '../../api/advisingCourses';
import { getErrorMessage } from '../../api/http';
import useAuth from '../../hooks/useAuth';
import { ROLES } from '../../utils/constants';
import { summarizeHours } from '../../utils/creditHours';
import {
  ConfirmDialog,
  DataTable,
  ErrorState,
  FilterBar,
  InlineAlert,
  LoadingState,
  SectionCard,
  StatusChip,
  useNotify,
} from '../../ui';
import CreditHoursSummary from './CreditHoursSummary';
import RemovalRequestForm from './RemovalRequestForm';
import LibraryBooksOutlinedIcon from '@mui/icons-material/LibraryBooksOutlined';

const keyOf = (code) => String(code ?? '').trim().toLowerCase();
const TYPE_LABELS = { core: 'Core', elective: 'Elective', huma: 'Humanities' };
const SHOW_OPTIONS = [
  { value: 'in', label: 'In this draft' },
  { value: 'out', label: 'Not in this draft' },
];

// One list of every course the draft can hold, so the advisor adds and removes them in one place:
//   - mandatory courses (failed or unattended, REQ-061): Add or Remove chooses them for the schedule (REQ-063), and an
//     advisor can request the removal of one (REQ-064);
//   - courses already in the draft that are not mandatory: Remove takes them out with their slots (REQ-072);
//   - eligible courses (REQ-070) not in the draft yet: Add puts them in (REQ-071).
// Above it, the credit-hours summary (REQ-073) follows what is picked right now. A course in the draft gets its slots with
// Pick slots (REQ-075/076). The server decides what may be added (mandatory courses first, the allowance, the bachelor
// term) and its message is shown when it refuses.
//   <DraftCoursesPanel studentId termId editable dirty entries={picks} offerings draftVersion
//                      onDraftChanged onCoursesChanged onSlotsRemoved onPickSlots />
// `onDraftChanged(draft)`: removing an added course changed the saved draft (its slots and version).
// `onCoursesChanged()`: the courses of the draft changed (a course added, or a mandatory course added or removed).
// `onSlotsRemoved(courseCode)`: a mandatory course left the draft; the editor drops its picked slots (seats go back on save).
// `onPickSlots(offeringId)`: open the slot picker of a course.
export default function DraftCoursesPanel({
  studentId,
  termId,
  editable = true,
  dirty = false,
  entries = [],
  offerings = [],
  draftVersion = null,
  onDraftChanged,
  onCoursesChanged,
  onSlotsRemoved,
  onPickSlots,
}) {
  const notify = useNotify();
  const auth = useAuth();
  const isAdvisor = auth?.user?.role === ROLES.ADVISOR;

  const [mandatory, setMandatory] = useState({ loading: true, data: null, error: '' });
  const [other, setOther] = useState({ loading: true, data: null, error: '' });
  const [mandatoryKey, setMandatoryKey] = useState(0);
  const [otherKey, setOtherKey] = useState(0);
  const [busy, setBusy] = useState(null); // the code of the course being added or removed
  const [confirming, setConfirming] = useState(null); // the row whose removal waits for confirmation
  const [requesting, setRequesting] = useState(null); // the mandatory course whose removal is being requested
  const [search, setSearch] = useState('');
  const [show, setShow] = useState('');

  // REQ-063/064: the mandatory candidates, the allowance and the removal requests
  useEffect(() => {
    let active = true;
    // Promise.resolve().then(): a failure while starting the request is shown as an error, not thrown into the page
    Promise.resolve()
      .then(() => getAdvisingCourses(studentId, { termId }))
      .then((data) => active && setMandatory({ loading: false, data, error: '' }))
      .catch((err) => active && setMandatory({ loading: false, data: null, error: getErrorMessage(err) }));
    return () => {
      active = false;
    };
  }, [studentId, termId, mandatoryKey]);

  // REQ-070/071/072: the other courses of the draft and the eligible ones that can be added. Loaded again when the
  // draft is saved (a course whose slots were just saved is then listed as in the draft).
  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(() => getDraftCourses(studentId, { termId }))
      .then((data) => active && setOther({ loading: false, data, error: '' }))
      .catch((err) => active && setOther({ loading: false, data: null, error: getErrorMessage(err) }));
    return () => {
      active = false;
    };
  }, [studentId, termId, otherKey, draftVersion]);

  const reloadMandatory = useCallback(() => setMandatoryKey((key) => key + 1), []);
  const reloadOther = useCallback(() => setOtherKey((key) => key + 1), []);

  // the slots picked right now in the editor, saved or not, per course
  const { pickedByCourse, offeringByCode } = useMemo(() => {
    const byCode = new Map(offerings.map((offering) => [keyOf(offering.code), offering]));
    const codeOfOffering = new Map(offerings.map((offering) => [offering.id, offering.code]));
    const counts = new Map();
    for (const entry of entries) {
      const code = codeOfOffering.get(entry.offeringId);
      if (code) counts.set(keyOf(code), (counts.get(keyOf(code)) ?? 0) + 1);
    }
    return { pickedByCourse: counts, offeringByCode: byCode };
  }, [entries, offerings]);

  const summary = useMemo(
    () =>
      summarizeHours({
        allowedHours: mandatory.data ? mandatory.data.allowedHours : null,
        candidates: mandatory.data?.candidates ?? [],
        offerings,
        entries,
        extraCourses: other.data?.courses ?? [],
        bachelorProject: mandatory.data?.bachelorProject ?? null, // REQ-060: the bachelor term
      }),
    [mandatory.data, other.data, offerings, entries],
  );

  const rows = useMemo(() => {
    if (!mandatory.data || !other.data) return [];
    const list = [
      ...mandatory.data.candidates.map((c) => ({
        kind: 'mandatory',
        courseCode: c.courseCode,
        courseName: c.courseName,
        creditHours: c.creditHours,
        reason: c.reason,
        removalRequest: c.removalRequest,
        inDraft: Boolean(c.selected),
      })),
      ...other.data.courses.map((c) => ({
        kind: 'other',
        courseCode: c.courseCode,
        courseName: c.courseName,
        creditHours: c.creditHours,
        offered: c.offered,
        inDraft: true,
      })),
      ...other.data.eligible.map((c) => ({
        kind: 'eligible',
        courseCode: c.courseCode,
        courseName: c.courseName,
        creditHours: c.creditHours,
        type: c.type,
        recommendedSemester: c.recommendedSemester,
        prerequisites: c.prerequisites ?? [],
        inDraft: false,
      })),
    ];
    // the draft's courses first (mandatory ones on top), then what can be added
    const rank = (row) => (row.inDraft ? 0 : 2) + (row.kind === 'mandatory' ? 0 : 1);
    return list.sort((a, b) => rank(a) - rank(b) || a.courseCode.localeCompare(b.courseCode));
  }, [mandatory.data, other.data]);

  if ((mandatory.loading && !mandatory.data) || (other.loading && !other.data)) {
    return (
      <SectionCard icon={LibraryBooksOutlinedIcon} title="Courses">
        <LoadingState variant="list" rows={4} />
      </SectionCard>
    );
  }
  if ((mandatory.error && !mandatory.data) || (other.error && !other.data)) {
    return (
      <SectionCard icon={LibraryBooksOutlinedIcon} title="Courses">
        <Stack spacing={3}>
          {/* the hours of the picked slots are still shown; only the allowance and the courses are missing */}
          <CreditHoursSummary summary={summary} allowance="unavailable" />
          <ErrorState
            title="Could not load the courses"
            message={mandatory.error || other.error}
            onRetry={() => {
              if (mandatory.error) reloadMandatory();
              if (other.error) reloadOther();
            }}
          />
        </Stack>
      </SectionCard>
    );
  }

  const canEdit = editable && mandatory.data.isEditable && other.data.isEditable;
  const blockedReason = other.data.addBlockedReason;
  const chosenMandatory = mandatory.data.candidates.filter((c) => c.selected).map((c) => c.courseCode);
  const inDraftCount = rows.filter((row) => row.inDraft).length;
  const query = search.trim().toLowerCase();
  const shown = rows.filter(
    (row) =>
      (!show || (show === 'in') === row.inDraft) &&
      (!query || `${row.courseCode} ${row.courseName ?? ''}`.toLowerCase().includes(query)),
  );

  // REQ-063: choosing a mandatory course is saved at once; the editor then lists it for its slots
  async function saveMandatory(row, include) {
    const codes = include
      ? [...chosenMandatory, row.courseCode]
      : chosenMandatory.filter((code) => keyOf(code) !== keyOf(row.courseCode));
    setBusy(row.courseCode);
    try {
      const saved = await saveMandatoryCourses(studentId, { termId, courseCodes: codes });
      setMandatory({ loading: false, data: saved, error: '' });
      reloadOther(); // "choose the mandatory courses first" may be lifted
      if (!include && onSlotsRemoved) onSlotsRemoved(row.courseCode);
      if (onCoursesChanged) onCoursesChanged();
      notify.success(
        include
          ? `${row.courseCode} added. Pick its slots.`
          : `${row.courseCode} removed from the draft.`,
      );
    } catch (err) {
      notify.error(getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  // REQ-071: add an eligible course
  async function addOther(row) {
    setBusy(row.courseCode);
    try {
      const result = await addDraftCourse(studentId, { termId, courseCode: row.courseCode });
      setOther({ loading: false, data: result, error: '' });
      if (onCoursesChanged) onCoursesChanged();
      notify.success(`${row.courseCode} added. Pick its slots.`);
    } catch (err) {
      notify.error(getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  // REQ-072: remove a course that is not mandatory, with its slots (the server gives their seats back)
  async function removeOther(row) {
    setBusy(row.courseCode);
    try {
      const { draft, ...courses } = await removeDraftCourse(studentId, row.courseCode, { termId });
      setOther({ loading: false, data: courses, error: '' });
      if (onDraftChanged) onDraftChanged(draft);
      notify.success(`${row.courseCode} removed from the draft.`);
    } catch (err) {
      notify.error(getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function handleConfirmedRemove() {
    const row = confirming;
    setConfirming(null);
    if (row.kind === 'mandatory') await saveMandatory(row, false);
    else await removeOther(row);
  }

  function kindCell(row) {
    if (row.kind === 'mandatory') {
      return <StatusChip status={row.reason} label={`Mandatory: ${row.reason}`} />;
    }
    if (row.kind === 'other') return <Typography variant="body2">Added</Typography>;
    // REQ-070: an eligible course with its type, recommended semester and (passed) prerequisites
    const details = [
      TYPE_LABELS[row.type] ?? row.type,
      row.recommendedSemester ? `semester ${row.recommendedSemester}` : null,
    ].filter(Boolean);
    return (
      <Stack>
        <Typography variant="body2">Eligible{details.length ? `: ${details.join(', ')}` : ''}</Typography>
        {row.prerequisites?.length > 0 && (
          <Typography variant="caption" color="text.secondary">
            Prerequisites passed: {row.prerequisites.join(', ')}
          </Typography>
        )}
      </Stack>
    );
  }

  function slotsCell(row) {
    // REQ-061/079: a mandatory course with no published offering this term cannot be taken now
    if (row.kind === 'mandatory' && !offeringByCode.has(keyOf(row.courseCode))) {
      return <StatusChip status="not eligible" label="Not offered this term" />;
    }
    if (!row.inDraft) return <Typography color="text.secondary">-</Typography>;
    if (row.offered === false) return <StatusChip status="rejected" label="Not offered" />;
    const picked = pickedByCourse.get(keyOf(row.courseCode)) ?? 0;
    return picked > 0 ? (
      <Typography variant="body2">
        {picked} {picked === 1 ? 'slot' : 'slots'}
      </Typography>
    ) : (
      <StatusChip status="pending" label="No slots yet" />
    );
  }

  // REQ-075: its own column, so the button stays in the same place on every row
  function pickCell(row) {
    const offering = row.inDraft ? offeringByCode.get(keyOf(row.courseCode)) : null;
    if (!offering || !onPickSlots || row.offered === false) return null;
    return (
      <Button size="small" onClick={() => onPickSlots(offering.id)}>
        {canEdit ? 'Pick slots' : 'View slots'}
      </Button>
    );
  }

  function removalCell(row) {
    if (row.kind !== 'mandatory') return null;
    const request = row.removalRequest;
    if (request?.status === 'pending') return <StatusChip status="pending" label="Removal pending" />;
    const canRequest = isAdvisor && mandatory.data.isEditable;
    return (
      <>
        {request?.status === 'rejected' && <StatusChip status="rejected" label="Removal rejected" />}
        {canRequest && (
          <Button size="small" onClick={() => setRequesting(row)}>
            {request?.status === 'rejected' ? 'Request again' : 'Request removal'}
          </Button>
        )}
      </>
    );
  }

  function actionCell(row) {
    const working = busy === row.courseCode;
    if (!row.inDraft) {
      // REQ-063: other courses wait until the mandatory courses are chosen; a mandatory course that is not offered this
      // term cannot be added (it does not block the schedule either, REQ-079 notes)
      const notOffered = row.kind === 'mandatory' && !offeringByCode.has(keyOf(row.courseCode));
      const reason = notOffered
        ? 'Not offered in this term, so it cannot be taken now'
        : row.kind === 'eligible' && blockedReason
          ? blockedReason
          : '';
      return (
        <Tooltip title={canEdit ? reason : ''}>
          <span>
            <Button
              size="small"
              variant="outlined"
              disabled={!canEdit || Boolean(reason) || Boolean(busy)}
              loading={working}
              onClick={() => (row.kind === 'mandatory' ? saveMandatory(row, true) : addOther(row))}
              aria-label={`Add ${row.courseCode}`}
            >
              Add
            </Button>
          </span>
        </Tooltip>
      );
    }
    // REQ-072: the server removes an added course with its slots, so the editor's picks must be saved first
    const needsSave = row.kind === 'other' && dirty;
    return (
      <Tooltip title={canEdit && needsSave ? 'Saving your changes first. Try again in a moment.' : ''}>
        <span>
          <Button
            size="small"
            color="error"
            disabled={!canEdit || needsSave || Boolean(busy)}
            loading={working}
            onClick={() => setConfirming(row)}
            aria-label={`Remove ${row.courseCode}`}
          >
            Remove
          </Button>
        </span>
      </Tooltip>
    );
  }

  const columns = [
    {
      key: 'courseCode',
      header: 'Course',
      render: (row) => (
        <Stack>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {row.courseCode}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {row.courseName ?? '-'}
          </Typography>
        </Stack>
      ),
    },
    { key: 'creditHours', header: 'Hours', align: 'right' },
    { key: 'kind', header: 'Why', render: kindCell },
    { key: 'slots', header: 'Slots', render: slotsCell },
    { key: 'pick', header: '', width: 120, render: pickCell },
    {
      key: 'action',
      header: '',
      align: 'right',
      render: (row) => (
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'flex-end' }}>
          {removalCell(row)}
          {actionCell(row)}
        </Stack>
      ),
    },
  ];

  const confirmSlots = confirming ? (pickedByCourse.get(keyOf(confirming.courseCode)) ?? 0) : 0;
  const confirmText = confirming
    ? `${confirming.courseCode} leaves this draft` +
      (confirmSlots
        ? ` with its ${confirmSlots} ${confirmSlots === 1 ? 'slot' : 'slots'}, and their seats are given back.`
        : '.') +
      (confirming.kind === 'mandatory'
        ? ' It is still mandatory: the schedule cannot be marked ready until it is added back or its removal is approved.'
        : ' You can add it again later if it is still eligible.')
    : '';

  return (
    <SectionCard icon={LibraryBooksOutlinedIcon}
      title="Courses"
      description={`${inDraftCount} in this draft. Add the mandatory courses first, then other eligible courses, and pick the slots of each.`}
    >
      <Stack spacing={2}>
        <CreditHoursSummary summary={summary} bachelorProject={mandatory.data.bachelorProject ?? null} />
        {!canEdit && (
          <InlineAlert severity="info">
            Courses can only be added or removed while the schedule is an open draft.
          </InlineAlert>
        )}
        {canEdit && blockedReason && <InlineAlert severity="warning">{blockedReason}</InlineAlert>}
        {other.data.bachelorTerm && (
          <InlineAlert severity="info">
            This is the student&apos;s bachelor term: only the bachelor project&apos;s approved courses can be added
            {other.data.bachelorTerm.courseCodes?.length
              ? ` (${other.data.bachelorTerm.courseCodes.join(', ')})`
              : ''}
            .
          </InlineAlert>
        )}
        {mandatory.data.removedCourses.length > 0 && (
          <InlineAlert severity="success">
            Removed from the mandatory courses of this term:{' '}
            {mandatory.data.removedCourses.map((c) => c.courseCode).join(', ')}.
          </InlineAlert>
        )}
        <FilterBar
          search={{ value: search, onChange: setSearch, placeholder: 'Search by code or name' }}
          filters={[
            { name: 'show', label: 'Show', value: show, onChange: setShow, options: SHOW_OPTIONS },
          ]}
          showReset={Boolean(search || show)}
          onReset={() => {
            setSearch('');
            setShow('');
          }}
        />
        <DataTable
          dense
          columns={columns}
          rows={shown}
          getRowId={(row) => `${row.kind}:${row.courseCode}`}
          emptyTitle={rows.length ? 'No course matches' : 'No courses'}
          emptyDescription={
            rows.length
              ? 'Change the search or the Show filter.'
              : 'The student has no mandatory course and no eligible course in this term.'
          }
        />
      </Stack>
      <ConfirmDialog
        open={Boolean(confirming)}
        title={confirming ? `Remove ${confirming.courseCode} from the draft?` : ''}
        description={confirmText}
        confirmLabel="Remove course"
        tone="error"
        onConfirm={handleConfirmedRemove}
        onClose={() => setConfirming(null)}
      />
      {requesting && (
        <RemovalRequestForm
          key={requesting.courseCode}
          course={requesting}
          studentId={studentId}
          termId={termId}
          onClose={() => setRequesting(null)}
          onSent={() => {
            setRequesting(null);
            reloadMandatory();
          }}
        />
      )}
    </SectionCard>
  );
}
