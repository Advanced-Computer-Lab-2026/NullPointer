import { useState } from 'react';
import { Button, Stack, Typography } from '@mui/material';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import { recordTermStandings } from '../../api/terms';
import { getErrorMessage } from '../../api/http';
import { standingsBlockedReason } from '../../utils/probation';
import { ConfirmDialog, DetailsList, InlineAlert, SectionCard, useNotify } from '../../ui';
import LeaderboardOutlinedIcon from '@mui/icons-material/LeaderboardOutlined';

const termName = (term) => `${term.season} ${term.academicYear}`;
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const studentList = (entries) => entries.map((entry) => `${entry.studentId} (${entry.email})`).join(', ');

// REQ-118: on a term's details, the Administrator records the end-of-semester standings. Each advising student's
// probation counter goes up (on probation) or back to 0 (good standing), and students on probation for a second
// semester in a row get the warning email. Recording twice changes nothing and sends nothing twice.
export default function TermStandingsSection({ term }) {
  const notify = useNotify();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const blocked = standingsBlockedReason(term);

  const record = async () => {
    setBusy(true);
    try {
      const outcome = await recordTermStandings(term._id);
      setResult(outcome);
      setConfirmOpen(false);
      const emails = plural(outcome.warned.length, 'warning email', 'warning emails');
      if (outcome.failed.length) {
        notify.error(
          `Standings recorded, but ${plural(outcome.failed.length, 'email', 'emails')} could not be sent. Record again to retry.`,
        );
      } else {
        notify.success(`${plural(outcome.recorded, 'standing', 'standings')} recorded. ${emails} sent.`);
      }
    } catch (error) {
      notify.error(getErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SectionCard icon={LeaderboardOutlinedIcon}
      title="End-of-semester standings"
      description="Counts each advising student's academic standing for this semester. A student on probation for a second semester in a row gets a warning email."
      actions={
        <Button
          variant="contained"
          startIcon={<FactCheckOutlinedIcon />}
          disabled={Boolean(blocked)}
          onClick={() => setConfirmOpen(true)}
        >
          Record standings
        </Button>
      }
    >
      <Stack spacing={2}>
        {blocked && <InlineAlert severity="info">{blocked}</InlineAlert>}
        {!blocked && !result && (
          <Typography color="text.secondary">
            Record the standings once the semester&apos;s grades are final. You can record again safely: a student is
            counted once per semester and never emailed twice.
          </Typography>
        )}
        {result && (
          <>
            {result.failed.length > 0 && (
              <InlineAlert severity="warning" title="Some warning emails were not sent">
                {studentList(result.failed)}. Record the standings again to retry them.
              </InlineAlert>
            )}
            <DetailsList
              items={[
                { label: 'Students counted now', value: result.recorded },
                { label: 'On probation this semester', value: result.onProbation },
                { label: 'Back to good standing', value: result.reset },
                { label: 'Already counted before', value: result.alreadyRecorded },
                {
                  label: 'Warning emails sent',
                  value: result.warned.length ? studentList(result.warned) : 'None',
                },
              ]}
            />
          </>
        )}
      </Stack>
      <ConfirmDialog
        open={confirmOpen}
        title={`Record the standings of ${termName(term)}?`}
        description={`This counts each advising student's current academic standing for ${termName(term)}. Students on probation for a second semester in a row are emailed a warning that they may be exposed to termination. Emails cannot be unsent.`}
        confirmLabel="Record and send"
        loading={busy}
        onClose={() => setConfirmOpen(false)}
        onConfirm={record}
      />
    </SectionCard>
  );
}
