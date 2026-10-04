import { useEffect, useState } from 'react';
import { Link as RouterLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  MenuItem,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import dayjs from 'dayjs';
import { getScheduleTemplates, getTemplateTerms } from '../../api/scheduleTemplates';
import { getErrorMessage } from '../../api/http';
import { TEMPLATE_STATUS_LABELS } from '../../utils/constants';

const termLabel = (t) => `${t.season} ${t.academicYear}`;
const groupName = (t) => `${t.major} semester ${t.semester} group ${t.groupNumber}`;

// REQ-028 / REQ-029: the Coordinator's standard schedule templates for normal students, per term.
export default function ScheduleTemplatesPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [terms, setTerms] = useState(null);
  const [termsError, setTermsError] = useState('');
  const [term, setTerm] = useState(location.state?.term ?? '');
  const [result, setResult] = useState({ term: null, templates: [], error: '' });
  const notice = location.state?.notice;

  useEffect(() => {
    getTemplateTerms()
      .then((list) => {
        setTerms(list);
        setTerm((current) => current || list[0]?._id || '');
      })
      .catch((e) => {
        setTerms([]);
        setTermsError(getErrorMessage(e));
      });
  }, []);

  useEffect(() => {
    if (!term) return undefined;
    let active = true;
    getScheduleTemplates({ term })
      .then((templates) => active && setResult({ term, templates, error: '' }))
      .catch((e) => active && setResult({ term, templates: [], error: getErrorMessage(e) }));
    return () => {
      active = false;
    };
  }, [term]);

  // Results belong to the term they were loaded for, so a stale answer is never shown.
  const isCurrent = result.term === term;
  const loading = terms === null || (Boolean(term) && !isCurrent);
  const templates = isCurrent ? result.templates : [];
  const error = termsError || (isCurrent ? result.error : '');

  // Drops the saved notice from the history entry so it does not come back later.
  const clearNotice = (nextTerm) =>
    navigate(location.pathname, { replace: true, state: nextTerm ? { term: nextTerm } : null });

  // Switches the term; the notice belongs to the previous term, so it is cleared.
  const changeTerm = (e) => {
    setTerm(e.target.value);
    if (notice) clearNotice(e.target.value);
  };

  return (
    <>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 2, flexWrap: 'wrap' }}>
        <Typography variant="h5" component="h1" sx={{ flexGrow: 1 }}>
          Schedule Templates
        </Typography>
        <TextField
          select
          size="small"
          label="Term"
          value={term}
          onChange={changeTerm}
          sx={{ minWidth: 200 }}
          disabled={!terms?.length}
        >
          {(terms ?? []).map((t) => (
            <MenuItem key={t._id} value={t._id}>
              {termLabel(t)}
            </MenuItem>
          ))}
        </TextField>
        <Button
          variant="contained"
          component={RouterLink}
          to="/schedule-templates/new"
          state={{ term }}
          disabled={!term}
        >
          Create template
        </Button>
      </Box>

      {notice && (
        <Alert severity="success" sx={{ mb: 2 }} onClose={() => clearNotice(term)}>
          {notice}
        </Alert>
      )}
      {error && <Alert severity="error">{error}</Alert>}
      {!error && terms?.length === 0 && (
        <Alert severity="info">
          No academic terms exist yet. The Administrator creates them first.
        </Alert>
      )}
      {loading && <CircularProgress />}
      {!loading && !error && term && templates.length === 0 && (
        <Alert severity="info">
          No templates for this term yet. Use Create template to add one.
        </Alert>
      )}

      {!loading && !error && templates.length > 0 && (
        <TableContainer component={Paper}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Major</TableCell>
                <TableCell>Semester</TableCell>
                <TableCell>Group</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Courses</TableCell>
                <TableCell>Created by</TableCell>
                <TableCell>Last update</TableCell>
                <TableCell>Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {templates.map((t) => (
                <TableRow key={t._id}>
                  <TableCell>{t.major}</TableCell>
                  <TableCell>{t.semester}</TableCell>
                  <TableCell>{t.groupNumber}</TableCell>
                  <TableCell>
                    <Chip
                      size="small"
                      label={TEMPLATE_STATUS_LABELS[t.status]}
                      color={t.status === 'published' ? 'success' : 'default'}
                    />
                  </TableCell>
                  <TableCell>{t.courseCount}</TableCell>
                  <TableCell>{t.createdBy ?? '—'}</TableCell>
                  <TableCell>{dayjs(t.updatedAt).format('YYYY-MM-DD HH:mm')}</TableCell>
                  <TableCell>
                    <Button
                      size="small"
                      variant="outlined"
                      component={RouterLink}
                      to={`/schedule-templates/${t._id}/edit`}
                      aria-label={
                        t.inUse
                          ? `View ${groupName(t)}, assigned to students`
                          : `Edit ${groupName(t)}`
                      }
                    >
                      {t.inUse ? 'View' : 'Edit'}
                    </Button>
                    {t.inUse && (
                      <Typography variant="caption" color="text.secondary" display="block">
                        Assigned to students
                      </Typography>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </>
  );
}
