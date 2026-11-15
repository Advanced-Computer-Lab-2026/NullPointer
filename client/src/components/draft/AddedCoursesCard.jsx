import { useEffect, useMemo, useState } from 'react';
import { Autocomplete, Button, Stack, TextField, Tooltip, Typography } from '@mui/material';
import { addDraftCourse, getDraftCourses, removeDraftCourse } from '../../api/advisingCourses';
import { getErrorMessage } from '../../api/http';
import {
  ConfirmDialog,
  DataTable,
  ErrorState,
  InlineAlert,
  LoadingState,
  SectionCard,
  StatusChip,
  useNotify,
} from '../../ui';

const keyOf = (code) => String(code).trim().toLowerCase();
const optionLabel = (course) => `${course.courseCode} - ${course.courseName} (${course.creditHours} h)`;

// REQ-071 (add an eligible non-mandatory course to the draft) and REQ-072 (remove one from it).
// A course is added first and its slots are picked next, in "Courses this term" of the editor (REQ-075/076). Removing a course
// also removes its slots, so it is confirmed in a ConfirmDialog and the editor shows the draft the server answers with. The
// server decides what may be added: eligible, not mandatory, mandatory courses chosen first, the allowed hours (REQ-063) and
// the bachelor term (REQ-060); its message is shown when it refuses.
//   <AddedCoursesCard studentId termId editable dirty entries={picks} offerings refreshKey onLoaded onDraftChanged />
// `refreshKey`: change it to load again (the mandatory courses or the draft were saved, so the list or "choose the mandatory
// courses first" may have changed).
export default function AddedCoursesCard({
  studentId,
  termId,
  editable = true,
  dirty = false,
  entries = [],
  offerings = [],
  refreshKey = 0,
  onLoaded,
  onDraftChanged,
  onAdded, // called after a course is added, so the editor offers its slots (REQ-075)
}) {
  const notify = useNotify();
  const [load, setLoad] = useState({ loading: true, data: null, error: '' });
  const [selected, setSelected] = useState(null); // the eligible course chosen to add
  const [busy, setBusy] = useState(null); // 'add' or the code being removed
  const [confirming, setConfirming] = useState(null); // the course whose removal waits for confirmation
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    // Promise.resolve().then(): a failure while starting the request is shown as an error, not thrown into the page
    Promise.resolve()
      .then(() => getDraftCourses(studentId, { termId }))
      .then((data) => {
        if (active) setLoad({ loading: false, data, error: '' });
      })
      .catch((err) => {
        if (active) setLoad({ loading: false, data: null, error: getErrorMessage(err) });
      });
    return () => {
      active = false;
    };
  }, [studentId, termId, reloadKey, refreshKey]);

  const { data } = load;
  // tells the hours summary which courses are in the draft, so it counts them before their slots are picked (REQ-073)
  useEffect(() => {
    if (onLoaded) onLoaded(data ? data.courses : []);
  }, [data, onLoaded]);

  // the slots picked right now in the editor, saved or not, per course
  const pickedByCourse = useMemo(() => {
    const codeOfOffering = new Map(offerings.map((offering) => [offering.id, offering.code]));
    const counts = new Map();
    for (const entry of entries) {
      const code = codeOfOffering.get(entry.offeringId);
      if (code) counts.set(keyOf(code), (counts.get(keyOf(code)) ?? 0) + 1);
    }
    return counts;
  }, [entries, offerings]);

  if (load.loading && !data) return <LoadingState variant="list" rows={2} />;
  if (load.error && !data) {
    return (
      <ErrorState
        title="Could not load the other courses"
        message={load.error}
        onRetry={() => setReloadKey((key) => key + 1)}
      />
    );
  }

  const canEdit = editable && data.isEditable;

  async function handleAdd() {
    setBusy('add');
    try {
      const result = await addDraftCourse(studentId, { termId, courseCode: selected.courseCode });
      setLoad({ loading: false, data: result, error: '' });
      notify.success(`${selected.courseCode} added. Pick its slots in Courses this term.`);
      setSelected(null);
      if (onAdded) onAdded();
    } catch (err) {
      notify.error(getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function handleRemove() {
    const code = confirming.courseCode;
    setBusy(code);
    try {
      const { draft, ...courses } = await removeDraftCourse(studentId, code, { termId });
      setLoad({ loading: false, data: courses, error: '' });
      setConfirming(null);
      if (onDraftChanged) onDraftChanged(draft);
      notify.success(`${code} removed from the draft.`);
    } catch (err) {
      setConfirming(null);
      notify.error(getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const columns = [
    { key: 'courseCode', header: 'Code' },
    { key: 'courseName', header: 'Course', render: (course) => course.courseName ?? '-' },
    { key: 'creditHours', header: 'Hours', align: 'right' },
    {
      key: 'slots',
      header: 'Slots',
      render: (course) => {
        if (!course.offered) return <StatusChip status="rejected" label="Not offered" />;
        const picked = pickedByCourse.get(keyOf(course.courseCode)) ?? 0;
        return picked > 0 ? `${picked} picked` : <StatusChip status="pending" label="No slots yet" />;
      },
    },
    {
      key: 'actions',
      header: '',
      render: (course) => (
        <Tooltip title={canEdit && dirty ? 'Save the draft first' : ''}>
          <span>
            <Button
              size="small"
              color="error"
              disabled={!canEdit || dirty || Boolean(busy)}
              onClick={() => setConfirming(course)}
            >
              Remove
            </Button>
          </span>
        </Tooltip>
      ),
    },
  ];

  const confirmingSlots = confirming ? (pickedByCourse.get(keyOf(confirming.courseCode)) ?? 0) : 0;

  return (
    <SectionCard
      title="Other courses"
      description="Eligible courses added to this draft. After adding a course, pick its slots in Courses this term below."
    >
      <Stack spacing={2}>
        {!canEdit && (
          <InlineAlert severity="info">Courses can only be added or removed while the schedule is an open draft.</InlineAlert>
        )}
        {data.bachelorTerm && (
          <InlineAlert severity="info">
            This is the student&apos;s bachelor term: only the bachelor project&apos;s approved courses can be added
            {data.bachelorTerm.courseCodes?.length ? ` (${data.bachelorTerm.courseCodes.join(', ')})` : ''}.
          </InlineAlert>
        )}
        {canEdit && data.addBlockedReason && <InlineAlert severity="warning">{data.addBlockedReason}</InlineAlert>}
        {canEdit && (
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { sm: 'flex-start' } }}>
            <Autocomplete
              sx={{ flex: 1, minWidth: 260 }}
              options={data.eligible}
              value={selected}
              onChange={(_event, value) => setSelected(value)}
              getOptionLabel={optionLabel}
              isOptionEqualToValue={(option, value) => option.courseCode === value.courseCode}
              disabled={Boolean(data.addBlockedReason) || busy === 'add'}
              noOptionsText="No eligible course left to add"
              renderInput={(params) => <TextField {...params} label="Add an eligible course" />}
            />
            <Button
              variant="contained"
              sx={{ minHeight: 56 }}
              onClick={handleAdd}
              loading={busy === 'add'}
              disabled={!selected || Boolean(data.addBlockedReason)}
            >
              Add course
            </Button>
          </Stack>
        )}
        {canEdit && dirty && data.courses.length > 0 && (
          <Typography variant="caption" color="text.secondary">
            Save the draft before removing a course.
          </Typography>
        )}
        <DataTable
          dense
          columns={columns}
          rows={data.courses}
          getRowId={(course) => course.courseCode}
          emptyTitle="No other courses yet"
          emptyDescription="Add an eligible course above, then pick its slots."
        />
      </Stack>
      <ConfirmDialog
        open={Boolean(confirming)}
        title={confirming ? `Remove ${confirming.courseCode} from the draft?` : ''}
        description={
          confirming
            ? `${confirming.courseCode}${confirming.courseName ? ` ${confirming.courseName}` : ''} leaves this draft` +
              (confirmingSlots > 0
                ? `, with its ${confirmingSlots} picked ${confirmingSlots === 1 ? 'slot' : 'slots'}.`
                : '.') +
              ' You can add it again later if it is still eligible.'
            : ''
        }
        confirmLabel="Remove course"
        tone="error"
        loading={Boolean(confirming) && busy === confirming.courseCode}
        onConfirm={handleRemove}
        onClose={() => setConfirming(null)}
      />
    </SectionCard>
  );
}
