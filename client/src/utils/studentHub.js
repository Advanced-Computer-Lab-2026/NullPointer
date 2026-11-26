// UI revamp (student hub): the one main button for an advising student's draft schedule (REQ-062, REQ-074), chosen by
// where the student's workflow stands. Returns { label, to, crumb } or null.
//   Not Started            -> "Create draft"   opens Advising schedules with the student looked up (?studentId=)
//   Draft                  -> "Continue draft" opens the draft editor
//   Ready for review, ...  -> "Open draft"     opens the draft editor
export function draftAction(workflowStatus, studentCode) {
  if (!studentCode) return null;
  const code = encodeURIComponent(studentCode);
  if (!workflowStatus || workflowStatus === 'Not Started') {
    return { label: 'Create draft', to: `/advising-schedules?studentId=${code}`, crumb: 'Create draft' };
  }
  if (workflowStatus === 'Draft') {
    return { label: 'Continue draft', to: `/advising-schedules/${code}/draft`, crumb: 'Draft' };
  }
  return { label: 'Open draft', to: `/advising-schedules/${code}/draft`, crumb: 'Draft' };
}
