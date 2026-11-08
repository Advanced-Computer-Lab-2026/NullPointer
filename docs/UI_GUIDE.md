# UI guide (Sprint 2)

UI and UX are graded by a Product Manager looking at the running app. 100 marks: UX 60, UI 20 and 20 for a smooth flow
(1 mark lost for every earlier requirement that no longer works). This guide turns the rubric into rules you can follow
page by page. Rules for AI tools are in `AGENTS.md`; this file has the details and the recipes.

## 1. The rubric, and what guarantees each line

| Rubric line                 | Marks | What gets the marks                                                                                                                                                                                                                                | Who provides it                                         |
| --------------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Information architecture    | 20    | Sidebar grouped into sections (Scheduling, Students, Catalogue, Finance, Administration, Account); every page is header + cards, no loose buttons, no big empty areas (`PageContainer` width, `SectionCard` blocks); a home page with quick links. | Layout and `PageContainer`, `PageHeader`, `SectionCard` |
| Feedback and responsiveness | 5     | Success and error messages for every action (`useNotify`), button spinners (`loading`), skeleton loaders, inline field errors.                                                                                                                     | `useNotify`, `LoadingState`, `DataTable`                |
| Navigation is reversible    | 5     | Breadcrumbs and an on-screen Back button on every page; Cancel in every form and dialog; filters and page numbers kept in the URL. 1 mark per page without it, so this is automatic in the layout.                                                 | `AppLayout`, `FormActions`, `useUrlListState`           |
| Learnability                | 5     | Same layout and recipes everywhere, a one-line description under every title, helper text on non-obvious fields, empty states that say what to do.                                                                                                 | `PageHeader`, `EmptyState`                              |
| Visibility                  | 5     | Status chips everywhere, a stepper on every request or schedule flow, the "blocking step" visible, the unread bell, the user and role always shown.                                                                                                | `StatusChip`, `WorkflowStepper`                         |
| Efficiency                  | 5     | Ctrl+K page search, search and filters on every list, sensible defaults, row click opens details, quick-link home page.                                                                                                                            | `CommandPalette`, `FilterBar`                           |
| Design for errors           | 10    | Confirm before destructive actions with consequences stated; validation before sending; plain-language errors with a way forward; retry on failed loads; expired session returns to login with a message; 404 page.                                | `ConfirmDialog`, `ErrorState`, `InlineAlert`            |
| Satisfaction                | 5     | Polished theme, consistent spacing, dark mode, smooth states, no dead ends.                                                                                                                                                                        | `theme.js`                                              |
| UI elements                 | 10    | Menus, buttons, tables, dialogs look and behave the same on every page.                                                                                                                                                                            | the kit, enforced by `npm run check:ui`                 |
| UI looks professional       | 10    | One palette, one font (Inter), rounded cards, aligned grids, no raw MUI defaults.                                                                                                                                                                  | `theme.js`                                              |
| Smooth app flow             | 20    | Nothing from Sprint 1 breaks: the smoke checklist (section 7) is run before every merge to `main`.                                                                                                                                                 | everyone                                                |

## 2. Design language (already in `theme.js`)

- Font: Inter. Page title 34px bold, card title 20px, body 16px, captions 12px. Only the theme sets these.
- Palette: primary indigo-blue, secondary teal, semantic success, warning, error and info. A dark navy sidebar. Light and dark mode.
- Shape: 12px radius on cards, 10px on buttons, 16px on dialogs. Spacing is the 8px grid: use `sx={{ p: 2 }}`, `gap: 2`, never pixel values.
- Buttons: one `variant="contained"` per area (the main action). Secondary actions are `outlined` or text. Destructive ones use `color="error"`.
- Icons: `@mui/icons-material`, outlined style, with a text label (icon-only buttons need `aria-label` and a tooltip).

## 3. The kit (`src/ui`, shown live at `/ui-kit`)

| Component                                  | Use it for                                                                                                                                               |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PageContainer`                            | Wraps every page. `maxWidth`: `md` forms, `lg` default, `xl` wide tables or calendars.                                                                   |
| `PageHeader`                               | `title`, `description`, `meta` (status chips beside the title), `actions` (buttons on the right).                                                        |
| `SectionCard`                              | A titled block: `title`, `description`, `actions`, `flush` (no padding, for a table that touches the edges).                                             |
| `DetailsList`                              | Read-only label and value pairs: `items=[{ label, value }]`, `columns`.                                                                                  |
| `StatCard`                                 | A number on a dashboard: `label`, `value`, `hint`, `icon`, `tone`, `to`.                                                                                 |
| `WorkflowStepper`                          | Where a request is: `steps`, `activeStep`, `failed`.                                                                                                     |
| `DataTable`                                | The only table: `columns`, `rows`, `loading`, `error`, `onRetry`, `meta`, `onPageChange`, `onRowClick`, `emptyTitle`, `emptyDescription`, `emptyAction`. |
| `FilterBar`                                | Search (waits while you type) and select filters: `search`, `filters`, `showReset`, `onReset`, `actions`.                                                |
| `useUrlListState`                          | Search, filters and page in the URL: `{ values, page, setValue, setPage, reset, hasFilters }`.                                                           |
| `StatusChip`                               | Every status. Unknown statuses get a neutral chip; add new ones to `src/ui/statusTone.js` (Scrum Master).                                                |
| `useNotify`                                | `notify.success('...')`, `notify.error('...')`, `notify.info`, `notify.warning`.                                                                         |
| `ConfirmDialog`                            | `open`, `title`, `description`, `confirmLabel`, `tone`, `loading`, `onConfirm`, `onClose`.                                                               |
| `FormDialog`                               | A dialog with a form: `open`, `title`, `onSubmit`, `onClose`, `submitLabel`, `loading`, `error`.                                                         |
| `FormActions`                              | Cancel and Save buttons, same place everywhere.                                                                                                          |
| `InlineAlert`                              | A message that stays on the page (`severity`, `title`).                                                                                                  |
| `EmptyState`, `ErrorState`, `LoadingState` | The three states of any data view.                                                                                                                       |

Page-level text fields, selects and date pickers are plain MUI (`TextField`, `MenuItem`); the theme sets their size and radius.

## 4. Page recipes

Copy the structure. Rename things, change the fields; do not change the skeleton.

### 4.1 List page (search, filters, table)

```jsx
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Stack } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import { getErrorMessage } from '../../api/http';
import { listThings } from '../../api/things';
import {
  DataTable,
  FilterBar,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  useUrlListState,
} from '../../ui';

const STATUSES = ['Draft', 'Pending Approval', 'Processed'];

// RECIPE: list page. Search + filters in the URL, one DataTable, loading/empty/error handled by the table.
export default function ThingsPage() {
  const navigate = useNavigate();
  const { values, page, setValue, setPage, reset, hasFilters } = useUrlListState({
    q: '',
    status: '',
  });
  const [state, setState] = useState({ items: [], meta: null, loading: true, error: '' });

  const load = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    listThings({ q: values.q, status: values.status, page })
      .then(({ items, meta }) => setState({ items, meta, loading: false, error: '' }))
      .catch((err) =>
        setState({ items: [], meta: null, loading: false, error: getErrorMessage(err) }),
      );
  }, [values.q, values.status, page]);

  useEffect(() => {
    load();
  }, [load]);

  const columns = [
    { key: 'name', header: 'Name' },
    { key: 'status', header: 'Status', render: (row) => <StatusChip status={row.status} /> },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Things"
        description="One sentence that says what this page is for."
        actions={
          <Button
            variant="contained"
            startIcon={<AddIcon />}
            onClick={() => navigate('/things/new')}
          >
            New thing
          </Button>
        }
      />
      <SectionCard>
        <Stack spacing={2}>
          <FilterBar
            search={{
              value: values.q,
              onChange: (v) => setValue('q', v),
              placeholder: 'Search by name',
            }}
            filters={[
              {
                name: 'status',
                label: 'Status',
                value: values.status,
                onChange: (v) => setValue('status', v),
                options: STATUSES,
              },
            ]}
            showReset={hasFilters}
            onReset={reset}
          />
          <DataTable
            columns={columns}
            rows={state.items}
            loading={state.loading}
            error={state.error}
            onRetry={load}
            meta={state.meta}
            onPageChange={setPage}
            onRowClick={(row) => navigate(`/things/${row._id}`)}
            emptyTitle="No things yet"
            emptyDescription="Create the first one to see it here."
          />
        </Stack>
      </SectionCard>
    </PageContainer>
  );
}
```

### 4.2 Details page

```jsx
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button } from '@mui/material';
import { getErrorMessage } from '../../api/http';
import { getThing, deleteThing } from '../../api/things';
import {
  ConfirmDialog,
  DetailsList,
  ErrorState,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  useNotify,
} from '../../ui';

// RECIPE: details page. Loading skeleton, error with retry, then header + SectionCards. Destructive actions confirm.
export default function ThingDetailsPage() {
  const { id } = useParams();
  const notify = useNotify();
  const [thing, setThing] = useState(null);
  const [error, setError] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setError('');
    getThing(id)
      .then(setThing)
      .catch((err) => setError(getErrorMessage(err)));
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const remove = async () => {
    setBusy(true);
    try {
      await deleteThing(id);
      notify.success('Thing deleted');
      setConfirmOpen(false);
    } catch (err) {
      notify.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!thing) return <LoadingState />;

  return (
    <PageContainer>
      <PageHeader
        title={thing.name}
        description="What this record is."
        meta={<StatusChip status={thing.status} />}
        actions={
          <Button color="error" variant="outlined" onClick={() => setConfirmOpen(true)}>
            Delete
          </Button>
        }
      />
      <SectionCard title="Details">
        <DetailsList
          items={[
            { label: 'Term', value: thing.term },
            { label: 'Created', value: thing.createdAt },
          ]}
        />
      </SectionCard>
      <ConfirmDialog
        open={confirmOpen}
        title="Delete this thing?"
        description="It is removed for everyone and cannot be restored."
        confirmLabel="Delete"
        tone="error"
        loading={busy}
        onClose={() => setConfirmOpen(false)}
        onConfirm={remove}
      />
    </PageContainer>
  );
}
```

### 4.3 Form page

```jsx
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Stack, TextField } from '@mui/material';
import { getErrorMessage } from '../../api/http';
import { getFieldErrors } from '../../utils/formErrors';
import { createThing } from '../../api/things';
import {
  FormActions,
  InlineAlert,
  PageContainer,
  PageHeader,
  SectionCard,
  useNotify,
} from '../../ui';

// RECIPE: form page. Field errors under each field (from the server's details), a general error on top,
// Save/Cancel via FormActions, a success message, then go to the list. Cancel never loses the user.
export default function NewThingPage() {
  const navigate = useNavigate();
  const notify = useNotify();
  const [name, setName] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    if (!name.trim()) {
      setFieldErrors({ name: 'Name is required' });
      return;
    }
    setSaving(true);
    setFormError('');
    setFieldErrors({});
    try {
      await createThing({ name });
      notify.success('Thing created');
      navigate('/things');
    } catch (err) {
      const errors = getFieldErrors(err);
      setFieldErrors(errors);
      setFormError(errors._general ?? (Object.keys(errors).length ? '' : getErrorMessage(err)));
    } finally {
      setSaving(false);
    }
  };

  return (
    <PageContainer maxWidth="md">
      <PageHeader title="New thing" description="What this form creates." />
      <SectionCard>
        <form onSubmit={submit} noValidate>
          <Stack spacing={2.5}>
            {formError && <InlineAlert severity="error">{formError}</InlineAlert>}
            <TextField
              label="Name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              error={!!fieldErrors.name}
              helperText={fieldErrors.name ?? 'Shown in lists.'}
            />
            <FormActions
              onCancel={() => navigate('/things')}
              submitLabel="Create"
              loading={saving}
            />
          </Stack>
        </form>
      </SectionCard>
    </PageContainer>
  );
}
```

### 4.4 Request and decision page

```jsx
import { useState } from 'react';
import { Button, Stack, TextField } from '@mui/material';
import { getErrorMessage } from '../../api/http';
import { decideRequest } from '../../api/things';
import {
  ConfirmDialog,
  DetailsList,
  FormDialog,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  WorkflowStepper,
  useNotify,
} from '../../ui';

const STEPS = ['Submitted', 'Under review', 'Decided'];

// RECIPE: request and decision. The stepper shows where the request is; the decision buttons exist only while it is
// pending; reject asks for a reason; approve confirms. Every outcome ends in a message and a refreshed view.
export default function RequestDecisionPage({ request, onChanged }) {
  const notify = useNotify();
  const [approveOpen, setApproveOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = request.status === 'pending';
  const activeStep = pending ? 1 : 3;

  const decide = async (decision, body = {}) => {
    setBusy(true);
    try {
      await decideRequest(request._id, { decision, ...body });
      notify.success(decision === 'approve' ? 'Request approved' : 'Request rejected');
      setApproveOpen(false);
      setRejectOpen(false);
      onChanged();
    } catch (err) {
      notify.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageContainer>
      <PageHeader
        title="Slot change request"
        meta={<StatusChip status={request.status} />}
        actions={
          pending && (
            <>
              <Button color="error" variant="outlined" onClick={() => setRejectOpen(true)}>
                Reject
              </Button>
              <Button variant="contained" onClick={() => setApproveOpen(true)}>
                Approve
              </Button>
            </>
          )
        }
      />
      <SectionCard title="Progress">
        <WorkflowStepper
          steps={STEPS}
          activeStep={activeStep}
          failed={request.status === 'rejected'}
        />
      </SectionCard>
      <SectionCard title="Request">
        <DetailsList
          items={[
            { label: 'Student', value: request.studentName },
            { label: 'Reason', value: request.reason },
          ]}
        />
      </SectionCard>
      <ConfirmDialog
        open={approveOpen}
        title="Approve this request?"
        description="The student's schedule is updated and they are notified."
        confirmLabel="Approve"
        loading={busy}
        onClose={() => setApproveOpen(false)}
        onConfirm={() => decide('approve')}
      />
      <FormDialog
        open={rejectOpen}
        title="Reject this request"
        submitLabel="Reject"
        loading={busy}
        onClose={() => setRejectOpen(false)}
        onSubmit={() => decide('reject', { reason })}
      >
        <Stack>
          <TextField
            label="Reason"
            required
            multiline
            minRows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Stack>
      </FormDialog>
    </PageContainer>
  );
}
```

### 4.5 Dashboard widget

A widget is a `SectionCard` with `StatCard`s or a short `DataTable`. Register it in your area file so it shows on the home page:

```jsx
// src/areas/pendingWork.jsx
import { ROLES } from '../utils/constants';
import PendingWorkWidget from '../pages/dashboard/PendingWorkWidget';

export const homeWidgets = [
  { key: 'pending-work', roles: [ROLES.COORDINATOR, ROLES.ADVISOR], component: PendingWorkWidget },
];
```

### 4.6 Registering your pages

```jsx
// src/areas/swapRequests.jsx
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import { ROLES } from '../utils/constants';
import SwapRequestsPage from '../pages/swapRequests/SwapRequestsPage';

export const routes = [
  { path: '/swap-requests', element: <SwapRequestsPage />, roles: [ROLES.NORMAL_STUDENT] },
];
export const navItems = [
  {
    label: 'Swap requests',
    path: '/swap-requests',
    roles: [ROLES.NORMAL_STUDENT],
    group: 'Scheduling',
    icon: SwapHorizIcon,
  },
];
```

Groups: `Scheduling`, `Students`, `Catalogue`, `Finance`, `Administration`, `Account`. A sub-page such as `/swap-requests/new` needs no
nav item; the layout builds its breadcrumb and Back button from the URL.

## 5. Copy and microcopy

- Titles are nouns ("Swap requests"). Buttons are verbs ("Submit request", not "OK").
- Success: what happened ("Swap request submitted"). Error: what went wrong and what to do ("Could not submit. The deadline has passed.").
- Empty states say what the area is for and give the next action. Confirm dialogs say what will change and who is notified.
- Dates: `D MMM YYYY` (6 Nov 2026) with dayjs; times `HH:mm`. Money: `EGP 1,250.00`.

## 6. Page checklist (copy into the PR)

- [ ] Built from a recipe: `PageContainer` > `PageHeader` > `SectionCard`
- [ ] Imports only from `src/ui`; no hex colours, no `style`, no own tables or dialogs
- [ ] Loading, empty and error states each seen on screen
- [ ] Every action shows a success or error message and a button spinner
- [ ] Destructive actions use `ConfirmDialog`
- [ ] Every status is a `StatusChip`; requests show a `WorkflowStepper`
- [ ] Search and filters work and survive a refresh (list pages)
- [ ] Field-level validation messages; server errors in plain words
- [ ] Back and breadcrumb visible; Cancel on every form and dialog
- [ ] Looks right in light and dark mode, and at phone width
- [ ] Screenshot attached to the PR

## 7. Smoke checklist (the 20 "smooth flow" marks)

Before every merge to `main`, one person logs in with each seeded role and walks the flows of Sprint 1 and 2 on the evaluation
database (`npm run seed:eval`). One broken earlier requirement costs one mark. The list of flows lives in `docs/SMOKE_CHECKLIST.md`
(the Scrum Master fills it from the workbook in the revamp week).

## 8. The revamp week

By then the kit exists, so the week is a migration and a polish, not a rewrite:

1. Move the 17 files on the `check:ui` baseline onto the kit (`scripts/check-ui-baseline.json`). The list shrinks to zero; then `npm run check:ui -- --strict` must pass.
2. Rebuild the login page (split layout with branding), then every Sprint 1 page onto its recipe.
3. Move Sprint 1 pages into area files and delete their lines from `App.jsx` and `navItems.js`.
4. Walk the app as each role with the rubric open, fix what looks off, then run the smoke checklist.
