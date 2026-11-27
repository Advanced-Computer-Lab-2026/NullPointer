import { useEffect, useState } from 'react';
import { getErrorMessage } from '../../api/http';
import { getEligibleCourses } from '../../api/eligibleCourses';
import { DataTable, InlineAlert, SectionCard } from '../../ui';
import PlaylistAddCheckOutlinedIcon from '@mui/icons-material/PlaylistAddCheckOutlined';

const TYPE_LABELS = { core: 'Core', elective: 'Elective', huma: 'Humanities' };

const list = (values) => (values?.length ? values.join(', ') : '—');

// Every field of the catalogue course.
const COLUMNS = [
  { key: 'code', header: 'Code' },
  { key: 'name', header: 'Course' },
  { key: 'type', header: 'Type', render: (row) => TYPE_LABELS[row.type] ?? row.type ?? '—' },
  { key: 'creditHours', header: 'Credit hours', align: 'right' },
  { key: 'lectureHours', header: 'Lecture hours', align: 'right' },
  { key: 'tutorialHours', header: 'Tutorial hours', align: 'right' },
  { key: 'labHours', header: 'Lab hours', align: 'right' },
  { key: 'majors', header: 'Majors', render: (row) => list(row.majors) },
  {
    key: 'recommendedSemesters',
    header: 'Recommended semester',
    render: (row) =>
      row.recommendedSemesters?.length
        ? row.recommendedSemesters.map((s) => `${s.major} ${s.semester}`).join(', ')
        : '—',
  },
  { key: 'offeringSeasons', header: 'Offered in', render: (row) => list(row.offeringSeasons) },
  {
    key: 'prerequisites',
    header: 'Prerequisites',
    render: (row) => (row.prerequisites?.length ? row.prerequisites.join(', ') : 'None'),
  },
];

// REQ-070: the other courses an advising student can take in a term (besides the mandatory ones, REQ-061).
// Mount it in the draft editor: <EligibleCoursesPanel studentId={student.studentId} termId={term?.id} />
// `termId` is optional: without it the server uses the term open for advising.
export default function EligibleCoursesPanel({ studentId, termId }) {
  // A different student or term starts again from page 1 (the page belongs to the scope it was chosen in).
  const scope = `${studentId}|${termId ?? ''}`;
  const [pageChoice, setPageChoice] = useState({ scope, page: 1 });
  const page = pageChoice.scope === scope ? pageChoice.page : 1;
  const setPage = (next) => setPageChoice({ scope, page: next });

  const [attempt, setAttempt] = useState(0);
  // `key` says which request the result belongs to; no result for the current request yet means loading.
  const [result, setResult] = useState({
    key: '',
    items: [],
    meta: null,
    term: null,
    bachelorTerm: null,
    error: '',
  });
  const requestKey = `${scope}|${page}|${attempt}`;
  const loading = result.key !== requestKey;

  useEffect(() => {
    let ignore = false;
    getEligibleCourses(studentId, { termId, page })
      .then((data) => {
        if (!ignore) {
          setResult({
            key: requestKey,
            items: data.items,
            meta: data.meta,
            term: data.term,
            bachelorTerm: data.bachelorTerm ?? null, // REQ-060: why the list holds only the project courses
            error: '',
          });
        }
      })
      .catch((err) => {
        if (!ignore) {
          setResult({
            key: requestKey,
            items: [],
            meta: null,
            term: null,
            bachelorTerm: null,
            error: getErrorMessage(err),
          });
        }
      });
    return () => {
      ignore = true;
    };
  }, [studentId, termId, page, requestKey]);

  const { term } = result;
  const description = term
    ? `Courses offered in ${term.season} ${term.academicYear} that the student has not completed and meets the prerequisites for.`
    : 'Courses offered in the term that the student has not completed and meets the prerequisites for.';

  return (
    <SectionCard icon={PlaylistAddCheckOutlinedIcon} title="Eligible courses" description={description} flush>
      {!loading && result.bachelorTerm && (
        <InlineAlert severity="info" title="Bachelor term">
          {result.bachelorTerm.message}
        </InlineAlert>
      )}
      <DataTable
        columns={COLUMNS}
        rows={result.items}
        getRowId={(row) => row.offeringId}
        loading={loading}
        error={loading ? '' : result.error}
        onRetry={() => setAttempt((n) => n + 1)}
        meta={result.meta}
        onPageChange={setPage}
        emptyTitle="No eligible courses"
        emptyDescription="No published offering in this term fits the student's history and prerequisites."
      />
    </SectionCard>
  );
}
