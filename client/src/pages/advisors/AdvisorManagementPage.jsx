import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, MenuItem, Stack, TextField } from '@mui/material';
import PersonAddAlt1OutlinedIcon from '@mui/icons-material/PersonAddAlt1Outlined';
import PersonRemoveOutlinedIcon from '@mui/icons-material/PersonRemoveOutlined';
import SaveOutlinedIcon from '@mui/icons-material/SaveOutlined';
import {
  addAdvisorSystem,
  assignAdvisor,
  getAdvisorDropdownData,
  lookupAdvisor,
  removeAdvisor,
  removeAdvisorSystem,
} from '../../api/advisor';
import { getErrorMessage } from '../../api/http';
import {
  ConfirmDialog,
  DataTable,
  ErrorState,
  InlineAlert,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  useNotify,
} from '../../ui';
import AssignmentIndOutlinedIcon from '@mui/icons-material/AssignmentIndOutlined';
import PersonAddAltOutlinedIcon from '@mui/icons-material/PersonAddAltOutlined';
import SwapHorizOutlinedIcon from '@mui/icons-material/SwapHorizOutlined';

const STAFF_DOMAIN = '@guc.edu.eg';
const advisorLabel = (advisor) => `${advisor.fullName} (${advisor.email})`;
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

// Checks an advisor email before it is sent, so the field says what is wrong.
function emailProblem(value) {
  const email = value.trim().toLowerCase();
  if (!email) return 'Enter the advisor GUC email.';
  if (!email.endsWith(STAFF_DOMAIN)) return `Advisor emails end in ${STAFF_DOMAIN}.`;
  return '';
}

// REQ-011, 012 (add and remove an advisor) and the Coordinator's advisor assignments. REQ-119: assigning a student
// notifies the advisor (the server does it). Unassigning and removing an advisor ask for confirmation first.
export default function AdvisorManagementPage() {
  const notify = useNotify();
  const [data, setData] = useState({ students: [], advisors: [] });
  const [state, setState] = useState({ loading: true, error: '' });
  const [busy, setBusy] = useState(''); // the running action: 'add' | 'lookup' | 'assign' | 'remove' | 'unassign'

  const [studentEmail, setStudentEmail] = useState('');
  const [advisorEmail, setAdvisorEmail] = useState('');
  const [assignErrors, setAssignErrors] = useState({});

  const [addEmail, setAddEmail] = useState('');
  const [addError, setAddError] = useState('');
  const [preview, setPreview] = useState(null);

  const [removeEmail, setRemoveEmail] = useState('');
  const [removeError, setRemoveError] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [unassignTarget, setUnassignTarget] = useState(null);

  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    getAdvisorDropdownData()
      .then((result) => {
        if (!active) return;
        setData({ students: result?.students ?? [], advisors: result?.advisors ?? [] });
        setState({ loading: false, error: '' });
      })
      .catch((error) => active && setState({ loading: false, error: getErrorMessage(error) }));
    return () => {
      active = false;
    };
  }, [reloadKey]);

  // Loads the lists again; `quiet` keeps the page on screen (after an action) instead of the loading state.
  const load = useCallback((quiet = false) => {
    if (!quiet) setState({ loading: true, error: '' });
    setReloadKey((key) => key + 1);
  }, []);
  const retry = () => load();

  const advisorsById = useMemo(
    () => new Map(data.advisors.map((advisor) => [String(advisor._id), advisor])),
    [data.advisors],
  );
  const advisorOf = (student) =>
    student.advisor ? advisorsById.get(String(student.advisor)) : null;

  // Runs one action: the button shows its loading state, and the action ends with a success or error message.
  const run = async (name, action, onDone) => {
    setBusy(name);
    try {
      const result = await action();
      notify.success(result?.message ?? 'Saved');
      onDone?.();
      load(true);
      return true;
    } catch (error) {
      notify.error(getErrorMessage(error));
      return false;
    } finally {
      setBusy('');
    }
  };

  const assign = (event) => {
    event.preventDefault();
    const errors = {};
    if (!studentEmail) errors.studentEmail = 'Choose an advising student.';
    if (!advisorEmail) errors.advisorEmail = 'Choose an active advisor.';
    setAssignErrors(errors);
    if (Object.keys(errors).length) return;
    run(
      'assign',
      () => assignAdvisor(studentEmail, advisorEmail),
      () => {
        setStudentEmail('');
        setAdvisorEmail('');
      },
    );
  };

  const unassign = async () => {
    const ok = await run('unassign', () => removeAdvisor(unassignTarget.email));
    if (ok) setUnassignTarget(null);
  };

  const lookup = async () => {
    setPreview(null);
    const problem = emailProblem(addEmail);
    if (problem) return; // checked again on submit; do not complain while the user is still typing
    setBusy('lookup');
    try {
      setPreview(await lookupAdvisor(addEmail.trim()));
      setAddError('');
    } catch (error) {
      setAddError(getErrorMessage(error));
    } finally {
      setBusy('');
    }
  };

  const add = (event) => {
    event.preventDefault();
    const problem = emailProblem(addEmail);
    setAddError(problem);
    if (problem) return;
    run(
      'add',
      () => addAdvisorSystem(addEmail.trim()),
      () => {
        setAddEmail('');
        setPreview(null);
      },
    );
  };

  const askRemove = (event) => {
    event.preventDefault();
    const problem = removeEmail ? '' : 'Choose an advisor to remove.';
    setRemoveError(problem);
    if (!problem) setConfirmRemove(true);
  };

  const remove = async () => {
    const ok = await run(
      'remove',
      () => removeAdvisorSystem(removeEmail.trim()),
      () => setRemoveEmail(''),
    );
    if (ok) setConfirmRemove(false);
  };

  if (state.error) return <ErrorState message={state.error} onRetry={retry} />;
  if (state.loading)
    return (
      <LoadingState
        sections={[{ kind: 'form', fields: 2 }, 'table', { kind: 'form', fields: 1, columns: 1 }]}
      />
    );

  const removing = data.advisors.find(
    (a) => a.email.toLowerCase() === removeEmail.trim().toLowerCase(),
  );
  const removingCount = removing
    ? data.students.filter((s) => String(s.advisor) === String(removing._id)).length
    : 0;
  const assignedCount = data.students.filter((s) => advisorOf(s)).length;

  const columns = [
    { key: 'fullName', header: 'Student', render: (s) => s.fullName },
    { key: 'email', header: 'GUC email', render: (s) => s.email },
    {
      key: 'advisor',
      header: 'Assigned advisor',
      render: (s) => {
        const advisor = advisorOf(s);
        return advisor ? (
          advisorLabel(advisor)
        ) : (
          <StatusChip status="unassigned" label="Unassigned" />
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (s) =>
        advisorOf(s) && (
          <Button
            size="small"
            color="error"
            disabled={Boolean(busy)}
            onClick={() => setUnassignTarget(s)}
            aria-label={`Unassign ${s.fullName}`}
          >
            Unassign
          </Button>
        ),
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Advisor management"
        description="Assign advisors to advising students, and add or remove advisors. Assignment history is always kept."
        meta={
          <StatusChip
            status="active"
            label={plural(data.advisors.length, 'active advisor', 'active advisors')}
          />
        }
      />

      <SectionCard icon={SwapHorizOutlinedIcon}
        title="Assign or reassign a student"
        description="Reassigning changes the current advisor only; the schedule and earlier assignments are kept. The advisor is notified."
      >
        <Stack
          component="form"
          noValidate
          onSubmit={assign}
          direction={{ xs: 'column', md: 'row' }}
          spacing={2}
        >
          <TextField
            select
            label="Advising student"
            value={studentEmail}
            onChange={(event) => {
              setStudentEmail(event.target.value);
              setAssignErrors((errors) => ({ ...errors, studentEmail: '' }));
            }}
            error={Boolean(assignErrors.studentEmail)}
            helperText={
              assignErrors.studentEmail ||
              'Students already assigned can be moved to another advisor.'
            }
            fullWidth
          >
            {data.students.map((student) => (
              <MenuItem key={student._id} value={student.email}>
                {student.fullName} ({student.email})
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label="Active advisor"
            value={advisorEmail}
            onChange={(event) => {
              setAdvisorEmail(event.target.value);
              setAssignErrors((errors) => ({ ...errors, advisorEmail: '' }));
            }}
            error={Boolean(assignErrors.advisorEmail)}
            helperText={
              assignErrors.advisorEmail || 'Only advisors in the advising system are listed.'
            }
            fullWidth
          >
            {data.advisors.map((advisor) => (
              <MenuItem key={advisor._id} value={advisor.email}>
                {advisorLabel(advisor)}
              </MenuItem>
            ))}
          </TextField>
          <Stack
            direction="row"
            spacing={1}
            sx={{ alignItems: 'flex-start', flexShrink: 0, pt: 1 }}
          >
            <Button
              onClick={() => {
                setStudentEmail('');
                setAdvisorEmail('');
                setAssignErrors({});
              }}
              disabled={busy === 'assign'}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="contained"
              startIcon={<SaveOutlinedIcon />}
              loading={busy === 'assign'}
              disabled={Boolean(busy) && busy !== 'assign'}
            >
              Save assignment
            </Button>
          </Stack>
        </Stack>
      </SectionCard>

      <SectionCard icon={AssignmentIndOutlinedIcon}
        title="Current assignments"
        description={`${plural(assignedCount, 'student has', 'students have')} an advisor out of ${data.students.length}.`}
        flush
      >
        <DataTable
          columns={columns}
          rows={data.students}
          getRowId={(s) => s._id}
          emptyTitle="No advising students"
          emptyDescription="Advising students appear here once their accounts exist."
        />
      </SectionCard>

      <SectionCard icon={PersonAddAltOutlinedIcon}
        title="Add an advisor"
        description="Enter the advisor's GUC email. Their name is shown before you add them, and they get an email."
      >
        <Stack component="form" noValidate onSubmit={add} spacing={2} sx={{ maxWidth: 560 }}>
          <TextField
            label="Advisor GUC email"
            type="email"
            placeholder={`name${STAFF_DOMAIN}`}
            value={addEmail}
            onChange={(event) => {
              setAddEmail(event.target.value);
              setPreview(null);
              setAddError('');
            }}
            onBlur={lookup}
            error={Boolean(addError)}
            helperText={addError || 'The account must already exist with the advisor role.'}
            fullWidth
          />
          {preview && (
            <InlineAlert severity="info" title="Advisor found">
              {advisorLabel(preview)}
            </InlineAlert>
          )}
          <Stack direction="row" spacing={1}>
            <Button
              type="submit"
              variant="contained"
              startIcon={<PersonAddAlt1OutlinedIcon />}
              loading={busy === 'add'}
              disabled={Boolean(busy) && busy !== 'add'}
            >
              Add advisor
            </Button>
          </Stack>
        </Stack>
      </SectionCard>

      <SectionCard icon={PersonRemoveOutlinedIcon}
        title="Remove an advisor"
        description="The advisor leaves the advising system and their students become unassigned. Earlier assignments stay in the history."
      >
        <Stack component="form" noValidate onSubmit={askRemove} spacing={2} sx={{ maxWidth: 560 }}>
          <TextField
            select
            label="Advisor to remove"
            value={removing ? removing.email : ''}
            onChange={(event) => {
              setRemoveEmail(event.target.value);
              setRemoveError('');
            }}
            error={Boolean(removeError)}
            helperText={removeError || 'Choose an advisor who is in the advising system.'}
            fullWidth
          >
            {data.advisors.map((advisor) => (
              <MenuItem key={advisor._id} value={advisor.email}>
                {advisorLabel(advisor)}
              </MenuItem>
            ))}
          </TextField>
          <Stack direction="row" spacing={1}>
            <Button
              type="submit"
              color="error"
              variant="outlined"
              startIcon={<PersonRemoveOutlinedIcon />}
              disabled={Boolean(busy)}
            >
              Remove advisor
            </Button>
          </Stack>
        </Stack>
      </SectionCard>

      <ConfirmDialog
        open={Boolean(unassignTarget)}
        title={unassignTarget ? `Unassign ${unassignTarget.fullName}?` : ''}
        description={
          unassignTarget
            ? `${unassignTarget.fullName} will have no advisor until you assign one again. ${advisorOf(unassignTarget)?.fullName ?? 'The advisor'} keeps this assignment in the history.`
            : ''
        }
        confirmLabel="Unassign"
        tone="error"
        loading={busy === 'unassign'}
        onClose={() => setUnassignTarget(null)}
        onConfirm={unassign}
      />
      <ConfirmDialog
        open={confirmRemove}
        title={removing ? `Remove ${removing.fullName}?` : 'Remove this advisor?'}
        description={`${removing ? removing.fullName : removeEmail.trim()} leaves the advising system and gets an email. ${plural(removingCount, 'assigned student becomes', 'assigned students become')} unassigned. Earlier assignments stay in the history.`}
        confirmLabel="Remove advisor"
        tone="error"
        loading={busy === 'remove'}
        onClose={() => setConfirmRemove(false)}
        onConfirm={remove}
      />
    </PageContainer>
  );
}
