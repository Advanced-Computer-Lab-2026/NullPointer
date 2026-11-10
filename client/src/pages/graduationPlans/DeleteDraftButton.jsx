import { useState } from 'react';
import { Button } from '@mui/material';
import { friendlyError } from '../../utils/friendlyError';
import { deleteGraduationPlan } from '../../api/graduationPlanDelete';
import { ConfirmDialog, useNotify } from '../../ui';

// REQ-105: the "Delete draft" button of the graduation plan page. It is shown only while a saved draft is open.
// `onDeleted` runs after the server deleted the plan, so the page can go back to new-plan mode.
export default function DeleteDraftButton({ planId, onDeleted }) {
  const notify = useNotify();
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const confirmDelete = async () => {
    setDeleting(true);
    try {
      await deleteGraduationPlan(planId);
      notify.success('Draft plan deleted');
      setOpen(false);
      onDeleted();
    } catch (error) {
      notify.error(friendlyError(error));
      setOpen(false);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <Button color="error" variant="outlined" onClick={() => setOpen(true)}>
        Delete draft
      </Button>
      <ConfirmDialog
        open={open}
        title="Delete this draft plan?"
        description="The draft plan will be deleted for good and you will start a new plan. The student's courses are not changed. This cannot be undone."
        confirmLabel="Delete draft"
        tone="error"
        loading={deleting}
        onConfirm={confirmDelete}
        onClose={() => setOpen(false)}
      />
    </>
  );
}
