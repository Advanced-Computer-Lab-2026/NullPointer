import { useEffect, useMemo, useState } from 'react';
import { Button, Checkbox, Stack, Typography } from '@mui/material';
import { getAdvisingCourses, saveMandatoryCourses } from '../../api/advisingCourses';
import { getErrorMessage } from '../../api/http';
import useAuth from '../../hooks/useAuth';
import { ROLES } from '../../utils/constants';
import { summarizeHours } from '../../utils/creditHours';
import {
  DataTable,
  ErrorState,
  InlineAlert,
  LoadingState,
  SectionCard,
  StatusChip,
  useNotify,
} from '../../ui';
import CreditHoursSummary from './CreditHoursSummary';
import RemovalRequestForm from './RemovalRequestForm';

const selectedCodes = (data) => new Set(data.candidates.filter((c) => c.selected).map((c) => c.courseCode));
const codeKey = (code) => String(code).trim().toLowerCase();
const sameSet = (a, b) => a.size === b.size && [...a].every((code) => b.has(code));

// REQ-063 (choose the mandatory courses), REQ-064 (request the removal of one) and REQ-073 (the hours summary)
// for the draft editor. It loads its own data; the editor passes what is picked right now (`entries`, `offerings`),
// so the hours follow the picks before they are saved.
//   <MandatoryCoursesPanel studentId={studentId} termId={term.id} editable={editable} entries={picks} offerings={offerings} onSaved={refresh} />
export default function MandatoryCoursesPanel({
  studentId,
  termId,
  editable = true,
  entries = [],
  offerings = [],
  extraCourses = [], // REQ-071: the other courses added to the draft, [{ courseCode, creditHours }]
  onSaved, // called after the mandatory courses are saved, so the other courses card asks the server again (REQ-063)
}) {
  const notify = useNotify();
  const auth = useAuth();
  const isAdvisor = auth?.user?.role === ROLES.ADVISOR;

  const [load, setLoad] = useState({ loading: true, data: null, error: '' });
  const [chosen, setChosen] = useState(() => new Set());
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(null); // the course whose removal is being requested
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    // Promise.resolve().then(): a failure while starting the request is shown as an error, not thrown into the page
    Promise.resolve()
      .then(() => getAdvisingCourses(studentId, { termId }))
      .then((data) => {
        if (!active) return;
        setLoad({ loading: false, data, error: '' });
        setChosen(selectedCodes(data));
      })
      .catch((err) => {
        if (active) setLoad({ loading: false, data: null, error: getErrorMessage(err) });
      });
    return () => {
      active = false;
    };
  }, [studentId, termId, reloadKey]);

  // load again (after a failure or a sent removal request)
  function reload() {
    setLoad((previous) => ({ ...previous, loading: true, error: '' }));
    setReloadKey((key) => key + 1);
  }

  const { data } = load;
  const candidates = useMemo(
    () => (data ? data.candidates.map((c) => ({ ...c, selected: chosen.has(c.courseCode) })) : []),
    [data, chosen],
  );
  const summary = useMemo(
    () =>
      summarizeHours({
        allowedHours: data ? data.allowedHours : null,
        candidates,
        offerings,
        entries,
        extraCourses,
        bachelorProject: data?.bachelorProject ?? null, // REQ-060: the bachelor term
      }),
    [data, candidates, offerings, entries, extraCourses],
  );

  if (load.loading && !data) return <LoadingState variant="list" rows={3} />;
  if (load.error && !data) {
    // the hours of the picked slots are still shown; only the allowance and the mandatory courses are missing
    return (
      <Stack spacing={3}>
        <CreditHoursSummary summary={summary} allowance="unavailable" />
        <ErrorState title="Could not load the mandatory courses" message={load.error} onRetry={reload} />
      </Stack>
    );
  }

  const canEdit = editable && data.isEditable;
  // REQ-061/063: saved as not chosen, but offered this term, so the schedule still needs it (or an approved removal)
  const offeredCodes = new Set(offerings.map((o) => codeKey(o.code)));
  const leftOut = data.candidates.filter((c) => !c.selected && offeredCodes.has(codeKey(c.courseCode)));
  const dirty = !sameSet(chosen, selectedCodes(data));

  function toggle(code) {
    setChosen((previous) => {
      const next = new Set(previous);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  }

  async function handleSave() {
    setSaving(true);
    try {
      const saved = await saveMandatoryCourses(studentId, { termId, courseCodes: [...chosen] });
      setLoad({ loading: false, data: saved, error: '' });
      setChosen(selectedCodes(saved));
      notify.success('Mandatory courses saved');
      if (onSaved) onSaved(saved);
    } catch (err) {
      notify.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  function renderRemoval(course) {
    const request = course.removalRequest;
    if (request?.status === 'pending') {
      return <StatusChip status="pending" label="Removal pending" />;
    }
    const canRequest = isAdvisor && data.isEditable;
    return (
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        {request?.status === 'rejected' && <StatusChip status="rejected" label="Removal rejected" />}
        {canRequest && (
          <Button size="small" onClick={() => setRemoving(course)}>
            {request?.status === 'rejected' ? 'Request again' : 'Request removal'}
          </Button>
        )}
        {!canRequest && !request && <Typography color="text.secondary">-</Typography>}
      </Stack>
    );
  }

  const columns = [
    {
      key: 'select',
      header: 'Include',
      width: 90,
      render: (course) => (
        <Checkbox
          checked={course.selected}
          disabled={!canEdit}
          onChange={() => toggle(course.courseCode)}
          slotProps={{ input: { 'aria-label': `Include ${course.courseCode} in the schedule` } }}
        />
      ),
    },
    { key: 'courseCode', header: 'Code' },
    { key: 'courseName', header: 'Course' },
    { key: 'creditHours', header: 'Hours', align: 'right' },
    { key: 'reason', header: 'Why mandatory', render: (course) => <StatusChip status={course.reason} /> },
    { key: 'removal', header: 'Removal', render: renderRemoval },
  ];

  return (
    <Stack spacing={3}>
      <CreditHoursSummary summary={summary} bachelorProject={data.bachelorProject ?? null} />
      <SectionCard
        title="Mandatory courses"
        description="Failed and unattended courses. Choose the ones this schedule includes: they use the allowed hours first."
        actions={
          canEdit && (
            <Button variant="contained" onClick={handleSave} loading={saving} disabled={!dirty}>
              Save mandatory courses
            </Button>
          )
        }
      >
        <Stack spacing={2}>
          {canEdit && leftOut.length > 0 && (
            <InlineAlert severity="info" title="Mandatory courses come first">
              Include {leftOut.map((c) => c.courseCode).join(', ')} or request {leftOut.length === 1 ? 'its' : 'their'}{' '}
              removal. Until then no other course can be added and the schedule cannot be marked ready.
            </InlineAlert>
          )}
          {canEdit && dirty && (
            <InlineAlert severity="warning">
              Your choice of mandatory courses is not saved yet. Select Save mandatory courses: saving the draft does
              not save it.
            </InlineAlert>
          )}
          {!canEdit && (
            <InlineAlert severity="info">
              The mandatory courses can only be changed while the schedule is an open draft.
            </InlineAlert>
          )}
          {data.removedCourses.length > 0 && (
            <InlineAlert severity="success">
              Removed from the mandatory courses of this term: {data.removedCourses.map((c) => c.courseCode).join(', ')}.
            </InlineAlert>
          )}
          <DataTable
            dense
            columns={columns}
            rows={candidates}
            getRowId={(course) => course.courseCode}
            emptyTitle="No mandatory courses"
            emptyDescription="This student has no failed or unattended course to include."
          />
        </Stack>
      </SectionCard>
      {removing && (
        <RemovalRequestForm
          key={removing.courseCode}
          course={removing}
          studentId={studentId}
          termId={termId}
          onClose={() => setRemoving(null)}
          onSent={() => {
            setRemoving(null);
            reload();
          }}
        />
      )}
    </Stack>
  );
}
