import { useCallback, useState } from 'react';
import { Stack } from '@mui/material';
import AddedCoursesCard from './AddedCoursesCard';
import MandatoryCoursesPanel from './MandatoryCoursesPanel';

// The courses of a draft in the editor: the credit-hours summary and the mandatory courses (REQ-063/064/073), then the other
// courses the advisor adds and removes (REQ-071/072). The two panels load their own data; this one only tells the summary
// which other courses are in the draft, so their hours count before their slots are picked.
//   <DraftCoursesPanel studentId termId editable dirty entries={picks} offerings draftVersion onDraftChanged />
// `draftVersion`: the saved draft's version. When it changes (the draft was saved) the other courses load again, so a course
// whose slots were just picked and saved shows in the list and leaves the "add" choices.
// `onDraftChanged(draft)` is called with the draft (as getDraft answers) when removing a course changed its slots and version.
// `onCoursesChanged()` is called after the mandatory courses are saved or a course is added: the editor then lists the
// draft's courses again, because only those get slots (REQ-071/075).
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
}) {
  const [addedCourses, setAddedCourses] = useState([]);
  // saving the mandatory courses changes what the other courses card may offer (REQ-063): it loads again
  const [refreshKey, setRefreshKey] = useState(0);
  const handleMandatorySaved = useCallback(() => {
    setRefreshKey((key) => key + 1);
    if (onCoursesChanged) onCoursesChanged();
  }, [onCoursesChanged]);
  return (
    <Stack spacing={3}>
      <MandatoryCoursesPanel
        studentId={studentId}
        termId={termId}
        editable={editable}
        entries={entries}
        offerings={offerings}
        extraCourses={addedCourses}
        onSaved={handleMandatorySaved}
      />
      <AddedCoursesCard
        studentId={studentId}
        termId={termId}
        editable={editable}
        dirty={dirty}
        entries={entries}
        offerings={offerings}
        refreshKey={`${refreshKey}:${draftVersion ?? ''}`}
        onLoaded={setAddedCourses}
        onDraftChanged={onDraftChanged}
        onAdded={onCoursesChanged}
      />
    </Stack>
  );
}
