import { useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, Button, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { getSwapDestinations, getSwapTerms } from '../../api/swapDestinations';
import { getErrorMessage } from '../../api/http';
import WeeklySchedule from '../../components/WeeklySchedule';
import { toScheduleSessions } from '../../utils/swapSessions';
import {
  DetailsList,
  EmptyState,
  ErrorState,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  useUrlListState,
} from '../../ui';

// Builds the error text: the server message plus any field-level details it returned.
function describeError(error) {
  const details = error?.response?.data?.details;
  const extra = Array.isArray(details) ? details.map((d) => d?.message).filter(Boolean) : [];
  return [getErrorMessage(error), ...extra].join(' ');
}

// Formats a term as "YYYY/YYYY Season".
function termLabel(term) {
  return `${term.academicYear} ${term.season}`;
}

// Course codes in the mono font the theme uses for codes, for example "CSEN 701, CSEN 702".
function CourseCodes({ codes }) {
  return (
    <Box component="span" sx={(t) => ({ fontFamily: t.typography.fontFamilyMono })}>
      {(codes ?? []).join(', ') || '-'}
    </Box>
  );
}

// One destination group: its number with its major and semester (a group of another major or semester can have the
// same courses, and group numbers repeat across cohorts), then its complete weekly schedule (flat, no box).
function DestinationGroup({ group }) {
  const headingId = `group-${group.templateId}-heading`;
  return (
    <Box component="section" aria-labelledby={headingId}>
      <Typography id={headingId} variant="h6" component="h3" gutterBottom>
        Group {group.groupNumber} ({group.major}, semester {group.semester})
      </Typography>
      <WeeklySchedule sessions={toScheduleSessions(group.sessions)} />
    </Box>
  );
}

// REQ-034: a normal student views the groups of the same term whose course-code set exactly matches theirs, each with
// its complete lecture, tutorial and lab schedule. The term is kept in the URL, so a refresh or a shared link keeps it.
export default function SwapDestinationsPage() {
  const { values, setValue } = useUrlListState({ term: '' });
  const [termsVersion, setTermsVersion] = useState(0);
  const [termsResult, setTermsResult] = useState({ version: -1, terms: [], error: '' });
  const [destVersion, setDestVersion] = useState(0);
  const [destResult, setDestResult] = useState({ key: '', data: null, error: '' });

  // Loads the student's terms; a stale response is ignored after cleanup.
  useEffect(() => {
    let active = true;
    getSwapTerms()
      .then((terms) => {
        if (active) setTermsResult({ version: termsVersion, terms: terms ?? [], error: '' });
      })
      .catch((e) => {
        if (active) setTermsResult({ version: termsVersion, terms: [], error: describeError(e) });
      });
    return () => {
      active = false;
    };
  }, [termsVersion]);

  // Loading and the selected term are derived during render (no setState in effects).
  const termsLoading = termsResult.version !== termsVersion;
  const terms = termsLoading ? [] : termsResult.terms;
  const selectedTerm = terms.find((t) => t._id === values.term)?._id ?? terms[0]?._id ?? '';
  const destKey = selectedTerm ? `${selectedTerm}|${destVersion}` : '';

  // Loads the current group and destinations for the selected term; ignores stale responses.
  useEffect(() => {
    if (!selectedTerm) return undefined;
    let active = true;
    const key = `${selectedTerm}|${destVersion}`;
    getSwapDestinations(selectedTerm)
      .then((data) => {
        if (active) setDestResult({ key, data, error: '' });
      })
      .catch((e) => {
        if (active) setDestResult({ key, data: null, error: describeError(e) });
      });
    return () => {
      active = false;
    };
  }, [selectedTerm, destVersion]);

  const destLoading = Boolean(destKey) && destResult.key !== destKey;
  const data = destLoading ? null : destResult.data;
  const destError = destLoading ? '' : destResult.error;
  const destinations = data?.destinations ?? [];
  const current = data?.currentGroup;
  const term = terms.find((t) => t._id === selectedTerm);

  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        title="Swap destinations"
        description="Groups in the same term whose courses exactly match yours, with their complete weekly schedules."
        actions={
          <Button component={RouterLink} to="/swap-requests/new" variant="contained">
            Request a swap
          </Button>
        }
      />

      {termsLoading && <LoadingState variant="page" />}

      {!termsLoading && termsResult.error && (
        <ErrorState
          title="Could not load your terms"
          message={termsResult.error}
          onRetry={() => setTermsVersion((v) => v + 1)}
        />
      )}

      {!termsLoading && !termsResult.error && terms.length === 0 && (
        <EmptyState
          title="No schedule yet"
          description="Swap destinations appear here once your Coordinator assigns you to a group."
        />
      )}

      {terms.length > 0 && (
        <SectionCard
          title="Your group"
          description="Your current group and courses. Only groups with exactly these courses are listed below."
        >
          <Stack spacing={2}>
            {/* A picker is only useful when the student has schedules in several terms (older ones). */}
            {terms.length > 1 && (
              <TextField
                select
                label="Term"
                value={selectedTerm}
                onChange={(e) => setValue('term', e.target.value)}
                sx={{ minWidth: 240, maxWidth: '100%', alignSelf: 'flex-start' }}
              >
                {terms.map((t) => (
                  <MenuItem key={t._id} value={t._id}>
                    {termLabel(t)} (Group {t.groupNumber})
                  </MenuItem>
                ))}
              </TextField>
            )}

            {destLoading && <LoadingState variant="list" rows={2} />}

            {destError && (
              <ErrorState
                title="Could not load the groups"
                message={destError}
                onRetry={() => setDestVersion((v) => v + 1)}
              />
            )}

            {current && (
              <>
                <DetailsList
                  columns={4}
                  items={[
                    { label: 'Term', value: term ? termLabel(term) : '-' },
                    { label: 'Group', value: current.groupNumber },
                    {
                      label: 'Major and semester',
                      value: `${current.major}, semester ${current.semester}`,
                    },
                    { label: 'Courses', value: <CourseCodes codes={current.courseCodes} /> },
                  ]}
                />
                <WeeklySchedule sessions={toScheduleSessions(current.sessions)} />
              </>
            )}
          </Stack>
        </SectionCard>
      )}

      {data && (
        <SectionCard
          title="Groups you could swap with"
          description="Each group has exactly your courses in this term. To move into one, request a swap."
        >
          {destinations.length === 0 ? (
            <EmptyState
              title="No matching groups"
              description="No other group in this term has exactly your courses, so there is nowhere to swap to."
            />
          ) : (
            <Stack spacing={4}>
              {destinations.map((group) => (
                <DestinationGroup key={group.templateId} group={group} />
              ))}
            </Stack>
          )}
        </SectionCard>
      )}
    </PageContainer>
  );
}
