# UI guide (Sprint 2)

UI and UX are graded by a Product Manager looking at the running app. 100 marks: UX 60, UI 20 and 20 for a smooth flow
(1 mark lost for every earlier requirement that no longer works). This guide turns the rubric into rules you can follow
page by page. Rules for AI tools are in `AGENTS.md`; this file has the details and the recipes.

## 1. The rubric, and what guarantees each line

| Rubric line | Marks | What gets the marks | Who provides it |
| --- | --- | --- | --- |
| Information architecture | 20 | Sidebar grouped into sections (Scheduling, Students, Academics, Requests, Catalogue, Finance, Administration), 3 to 9 links per role: sibling pages share one link as tabs (`tabGroup`), lookup pages live in the student hub; every page is header + flat sections, no loose buttons, no big empty areas (`PageContainer` width, `SectionCard` blocks); a home page made for each role (see 2.1). | Layout and `PageContainer`, `PageHeader`, `SectionCard` |
| Feedback and responsiveness | 5 | Success and error messages for every action (`useNotify`), button spinners (`loading`), skeleton loaders, inline field errors. | `useNotify`, `LoadingState`, `DataTable` |
| Navigation is reversible | 5 | Breadcrumbs on every page that is not a sidebar link (there is no separate Back button: the breadcrumb is the way back); tabs and filters change the URL; Cancel in every form and dialog; filters and page numbers kept in the URL. 1 mark per page without it, so this is automatic in the layout. | `AppLayout`, `FormActions`, `useUrlListState` |
| Learnability | 5 | Same layout and recipes everywhere, a one-line description under every title, helper text on non-obvious fields, empty states that say what to do. | `PageHeader`, `EmptyState` |
| Visibility | 5 | Status chips everywhere, a stepper on every request or schedule flow, the "blocking step" visible, the unread bell, the user and role always shown. | `StatusChip`, `WorkflowStepper` |
| Efficiency | 5 | Ctrl+K page search (also finds tabs and hub pages), search and filters on every list, sensible defaults, row click opens details, a home page that shows what needs the user today. | `CommandPalette`, `FilterBar` |
| Design for errors | 10 | Confirm before destructive actions with consequences stated; validation before sending; plain-language errors with a way forward; retry on failed loads; expired session returns to login with a message; 404 page. | `ConfirmDialog`, `ErrorState`, `InlineAlert` |
| Satisfaction | 5 | Polished theme, consistent spacing, dark mode, smooth states, no dead ends. | `theme.js` |
| UI elements | 10 | Menus, buttons, tables, dialogs look and behave the same on every page. | the kit, enforced by `npm run check:ui` |
| UI looks professional | 10 | One palette (Wovn ink and thread), one type system, flat sections, aligned grids, no raw MUI defaults. | `theme.js` |
| Smooth app flow | 20 | Nothing from Sprint 1 breaks: the smoke checklist (section 7) is run before every merge to `main`. | everyone |

## 2. Design language: Wovn (already in `theme.js`)

The app is called **Wovn**, tagline *Your semester, woven together.* The look is "Ink and Thread": an ink sidebar on warm
paper, and one orange **thread** colour that marks what is happening now (the active link, today, the current step, the
next deadline). Everything below comes from the theme and the kit; pages never restyle it.

- Fonts: Bricolage Grotesque for headings (page titles, section titles, big numbers), Inter for text, JetBrains Mono for
  times, IDs and codes (`sx={(t) => ({ fontFamily: t.typography.fontFamilyMono })}`). Only the theme loads fonts.
- Palette: `primary` is ink (light) and thread orange (dark); `secondary` is the thread; `thread.main` / `thread.ink` /
  `thread.soft`, `seam` (the dashed line colour), `sidebar.*`, and `slot.lecture|tutorial|lab` for timetables. Success,
  warning, error and info chips are soft tints. Light and dark mode are both defined.
- Flat sections: a page is a header and `SectionCard`s, and a `SectionCard` is a **heading over a dashed seam**
  with the content straight on the page background. The heading starts with an icon, vertically centred on the title
  and description, that says what the section shows (`icon={ReceiptLongOutlinedIcon}`: outlined `@mui/icons-material`,
  in a small thread-tinted square). Only pages whose sections are steps done in order (the create forms for terms,
  offerings and schedule templates) number them instead with `step` (01, 02 ...). `npm run check:ui` fails on a titled
  `SectionCard` with neither. No box around it. Boxes are only for things that need one: stat
  tiles (`StatCard`, a stitched tile), dialogs, alerts and menus.
- Shape: 10px radius (8px buttons, 14px dialogs). Spacing is the 8px grid: `sx={{ p: 2 }}`, `gap: 2`, never pixel values.
- Buttons: one `variant="contained"` per area (the main action). Secondary actions are `outlined` or text. Destructive ones use `color="error"`.
- Icons: `@mui/icons-material`, outlined style, with a text label (icon-only buttons need `aria-label` and a tooltip).
- Breadcrumbs: only on pages that are not themselves a sidebar link (or a tab of one). The layout shows
  `<sidebar page> › <this page>` automatically (for example `Advising students › Details`). There is no Back button
  (PM feedback: it repeated the breadcrumb). Do not build your own.
- Schedules: every weekly schedule is drawn by `Timetable` (through `WeeklyCalendar` or `WeeklySchedule`): GUC days as
  rows on the left, the five GUC slots as columns across the top, lecture / tutorial / lab colours from the theme.
  Pass `onSessionClick` to make the classes buttons (My schedule opens the course details). Never draw a timetable by hand.

### 2.1 UI revamp rules (PM feedback week, November 2026)

The PM's summary: "the theme is good but the structure isn't". Think through the eyes of the role on every page: what
does this person need to decide or do in the next ten seconds? That goes at the top (a status, a number, a deadline or
one main button); everything else moves lower, into a dialog or a tab.

- Home: "About you" (the profile, REQ-004, one compact row) with up to three stat tiles beside it (`AboutYou stats`:
  only numbers the role really checks; a tile links only where its page helps), then the role's main list beside
  "Needs your attention" (`AttentionList`: one sentence per thing to act on, each opening its page already filtered;
  items with nothing to do are left out) in a `SectionGrid`. No page index on Home.
- Side by side sections go in a `SectionGrid`, so their dashed seams line up.
- List pages: `FilterBar` shows a wide search and two filters; the rest go in its "Filters" panel. Mark the two a role
  checks first with `primary: true`.
- Pages that do one job together share one sidebar link as tabs (`tabGroup`, `tabLabel`, `tabOrder` on the nav item;
  groups in `TAB_GROUPS`, `navItems.js`). Each tab keeps its own route.
- A page reached only from another page (for example a lookup by student ID) gets `hidden: true`: it leaves the
  sidebar, stays in the page search, and gets a breadcrumb.
- Student details pages are the student hub (`StudentHub`): header with status, standing, what the workflow waits on
  and one main button; tabs Overview, Schedule, Advising summary, Academic history.
- Request details pages: status and the decision buttons in the header, the facts the decision rests on next
  (for example the slot comparison), history last.
- Notifications open from the bell (`NotificationsPanel`); there is no notifications page or sidebar link.
- A page with ONE section shows its content right under the `PageHeader`, without a `SectionCard` title.
  Section headings (icon and title) are only for pages with two or more sections.
- List counts ("24 students") go in `PageHeader count` (use `recordCount({ loading, meta, rows, noun })`): the far
  right of the title's line. A list page's `DataTable` gets `fill`, so the table takes the rest of the window and
  scrolls inside.
- Tables must fit at 1440 px without sideways scrolling: combine related fields in one cell with `TwoLines` (main value
  over a smaller secondary one) from `components/StudentCells.jsx`, rather than dropping a required field.
- Loading: describe what is loading, so nothing jumps when the data arrives:
  `<LoadingState header={{ meta: 1, actions: 2, tabs: 4 }} sections={['details', 'table']} />`. Section kinds:
  `details`, `table`, `form`, `stats`, `timetable`, `list`, `text`, `alert`, `split` (or `{ kind, rows, columns,
  fields, count, title }`). Presets: `page`, `sections`, `list`, `cards`.
- A view that needs its own address (details, edit) gets a route, so the breadcrumb works; never add a Back button.
- Lookups by student ID live in Search by ID (`pages/searchById/searchTabs.js`): a new page that starts from a
  student ID adds a tab there (`key`, `label`, `roles`, `button`, `help`, `resolve(code, role)` returning the path)
  and accepts the ID in its URL.

## 3. The kit (`src/ui`, shown live at `/ui-kit`)

| Component | Use it for |
| --- | --- |
| `PageContainer` | Wraps every page. Every page has the same width (1500 px); `maxWidth` is ignored. A form that should stay narrow limits its own fields. A `LoadingState` or `ErrorState` returned as the whole page wraps itself in one, so `if (loading) return <LoadingState />` keeps the width and tabs. |
| `PageHeader` | `title`, `description`, `meta` (status chips beside the title), `actions` (buttons on the right), `count` (the record count at the far right of the title's line; actions then sit under it). |
| `PageTabs` | The tab strip of a tab group, sticky under the top bar. Drawn by `PageContainer` automatically on a tab page; you do not place it. |
| `SectionGrid` | Two `SectionCard`s side by side (wide + narrow, or `ratio="even"`), with aligned header seams. |
| `SectionCard` | A flat titled block (heading over a dashed seam, no box): `title`, `description`, `icon` (what the section shows, required with a title), `step` (a number instead, for ordered steps), `actions`, `flush` (content tight under the seam, for a table). |
| `DetailsList` | Read-only label and value pairs: `items=[{ label, value }]`, `columns`. |
| `StatCard` | A number on a dashboard (a stitched tile): `label`, `value`, `hint`, `icon`, `tone`, `to`. |
| `Timetable` | The ONE weekly grid (it shrinks to its container; only phones scroll): `days=[{ day, isDayOff, sessions: [{ key, code, detail, type, week, startTime, endTime, hasClash, tooltip }] }]`, `highlightToday`, `onSessionClick`. Days are rows, slots are columns. Usually through `WeeklyCalendar` (a student's week) or `WeeklySchedule` (previews). |
| `BrandLockup`, `WovnLogo` | The Wovn logo and name (`tone="dark"` on ink, `"light"` on paper). Use `APP_NAME` / `APP_TAGLINE` for the name in text. |
| `WorkflowStepper` | Where a request is: `steps`, `activeStep`, `failed`. |
| `DataTable` | The only table: `columns`, `rows`, `loading`, `error`, `onRetry`, `meta`, `onPageChange`, `onRowClick`, `emptyTitle`, `emptyDescription`, `emptyAction`, `dense`, `fill` (list pages: grows to the bottom of the window and scrolls inside; every list page uses it), `flow` (not used by any page yet: the page scrolls and the header row pins under the top bar from 1200 px). |
| `FilterBar` | A wide search (waits while you type), two visible filters and a "Filters" panel for the rest: `search`, `filters` (`primary: true` picks the visible ones; default the first two), `showReset`, `onReset`, `actions`, `extra` (custom controls in the panel), `extraActive`. The panel opens by itself when a filter in it is set. `visibleCount` (how many filters sit beside the search; with three or fewer filters there is no Filters button), `count` (the result count at the right of the row), `dateRange={{ from: { label, value, onChange }, to: {...}, error }}` (a full-width from/to row). |
| `useUrlListState` | Search, filters and page in the URL: `{ values, page, setValue, setPage, reset, hasFilters }`. |
| `StatusChip` | Every status. Unknown statuses get a neutral chip; add new ones to `src/ui/statusTone.js` (Scrum Master). |
| `useNotify` | `notify.success('...')`, `notify.error('...')`, `notify.info`, `notify.warning`. |
| `ConfirmDialog` | `open`, `title`, `description`, `confirmLabel`, `cancelLabel`, `tone`, `loading`, `onConfirm`, `onClose`, `hideConfirm` (only the cancel button, when the action is impossible). |
| `FormDialog` | A dialog with a form: `open`, `title`, `onSubmit`, `onClose`, `submitLabel`, `cancelLabel`, `startAction` (one extra button at the far left), `loading`, `error`. |
| `FormActions` | Cancel and Save buttons, same place everywhere. |
| `InlineAlert` | A message that stays on the page (`severity`, `title`). |
| `EmptyState`, `ErrorState`, `LoadingState` | The three states of any data view. `LoadingState`: `header` (`{ meta, subtitle, actions, tabs, stepper }` or `false`) and `sections` (kinds `details`, `table`, `form`, `stats`, `timetable`, `list`, `text`, `alert`, `split`) draw the shape of the page; presets `variant="page" | "sections" | "list" | "cards"`. |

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
import { DataTable, FilterBar, PageContainer, PageHeader, SectionCard, StatusChip, useUrlListState } from '../../ui';

const STATUSES = ['Draft', 'Pending Approval', 'Processed'];

// RECIPE: list page. Search + filters in the URL, one DataTable, loading/empty/error handled by the table.
export default function ThingsPage() {
  const navigate = useNavigate();
  const { values, page, setValue, setPage, reset, hasFilters } = useUrlListState({ q: '', status: '' });
  const [state, setState] = useState({ items: [], meta: null, loading: true, error: '' });

  const load = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    listThings({ q: values.q, status: values.status, page })
      .then(({ items, meta }) => setState({ items, meta, loading: false, error: '' }))
      .catch((err) => setState({ items: [], meta: null, loading: false, error: getErrorMessage(err) }));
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
        actions={<Button variant="contained" startIcon={<AddIcon />} onClick={() => navigate('/things/new')}>New thing</Button>}
      />
      <SectionCard>
        <Stack spacing={2}>
        <FilterBar
          search={{ value: values.q, onChange: (v) => setValue('q', v), placeholder: 'Search by name' }}
          filters={[{ name: 'status', label: 'Status', value: values.status, onChange: (v) => setValue('status', v), options: STATUSES }]}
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
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import { getErrorMessage } from '../../api/http';
import { getThing, deleteThing } from '../../api/things';
import { ConfirmDialog, DetailsList, ErrorState, LoadingState, PageContainer, PageHeader, SectionCard, StatusChip, useNotify } from '../../ui';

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
    getThing(id).then(setThing).catch((err) => setError(getErrorMessage(err)));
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
        actions={<Button color="error" variant="outlined" onClick={() => setConfirmOpen(true)}>Delete</Button>}
      />
      <SectionCard icon={InfoOutlinedIcon} title="Details">
        <DetailsList items={[{ label: 'Term', value: thing.term }, { label: 'Created', value: thing.createdAt }]} />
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
import { FormActions, InlineAlert, PageContainer, PageHeader, SectionCard, useNotify } from '../../ui';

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
            <FormActions onCancel={() => navigate('/things')} submitLabel="Create" loading={saving} />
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
import AssignmentOutlinedIcon from '@mui/icons-material/AssignmentOutlined';
import TimelineOutlinedIcon from '@mui/icons-material/TimelineOutlined';
import { getErrorMessage } from '../../api/http';
import { decideRequest } from '../../api/things';
import { ConfirmDialog, DetailsList, FormDialog, PageContainer, PageHeader, SectionCard, StatusChip, WorkflowStepper, useNotify } from '../../ui';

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
              <Button color="error" variant="outlined" onClick={() => setRejectOpen(true)}>Reject</Button>
              <Button variant="contained" onClick={() => setApproveOpen(true)}>Approve</Button>
            </>
          )
        }
      />
      <SectionCard icon={TimelineOutlinedIcon} title="Progress">
        <WorkflowStepper steps={STEPS} activeStep={activeStep} failed={request.status === 'rejected'} />
      </SectionCard>
      <SectionCard icon={AssignmentOutlinedIcon} title="Request">
        <DetailsList items={[{ label: 'Student', value: request.studentName }, { label: 'Reason', value: request.reason }]} />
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
          <TextField label="Reason" required multiline minRows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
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

export const homeWidgets = [{ key: 'pending-work', roles: [ROLES.COORDINATOR, ROLES.ADVISOR], component: PendingWorkWidget }];
```

### 4.6 Registering your pages

```jsx
// src/areas/swapRequests.jsx
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import { ROLES } from '../utils/constants';
import SwapRequestsPage from '../pages/swapRequests/SwapRequestsPage';

export const routes = [{ path: '/swap-requests', element: <SwapRequestsPage />, roles: [ROLES.NORMAL_STUDENT] }];
export const navItems = [
  { label: 'Swap requests', path: '/swap-requests', roles: [ROLES.NORMAL_STUDENT], group: 'Scheduling', icon: SwapHorizIcon },
];
```

Groups: `Scheduling`, `Students`, `Academics`, `Requests`, `Catalogue`, `Finance`, `Administration`. A sub-page such as
`/swap-requests/:id` needs no nav item; the layout builds its breadcrumb from the URL.

A list that belongs with sibling pages joins their tab group instead of adding a sidebar link:

```jsx
{ label: 'Slot-change requests', path: '/slot-change-reviews', roles: [ROLES.ADVISOR, ROLES.COORDINATOR],
  group: 'Requests', icon: FactCheckOutlinedIcon, tabGroup: 'requests', tabLabel: 'Slot changes', tabOrder: 1 },
```

A page opened only from another page (a lookup by student ID, the full pending-work breakdown) gets `hidden: true`.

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
- [ ] Breadcrumb visible on pages that are not sidebar links or tabs; Cancel on every form and dialog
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
