import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, Stack, TextField, FormControlLabel, Checkbox, Typography } from '@mui/material';
import { getErrorMessage } from '../../api/http';
import { getFieldErrors } from '../../utils/formErrors';
import { requestExtraCredit } from '../../api/advising';
import { FormActions, InlineAlert, PageContainer, PageHeader, SectionCard } from '../../ui';
import { useNotify } from '../../hooks/useNotify';

export default function ExtraCreditRequestPage() {
  const { studentId, termId } = useParams();
  const navigate = useNavigate();
  const notify = useNotify();

  const [requestedHours, setRequestedHours] = useState('');
  const [courses, setCourses] = useState([{ code: '', hours: '', isRepeated: false }]);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleAddCourse = () => {
    setCourses([...courses, { code: '', hours: '', isRepeated: false }]);
  };

  const handleCourseChange = (index, field, value) => {
    const updated = [...courses];
    updated[index][field] = value;
    setCourses(updated);
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!requestedHours || Number(requestedHours) <= 0) {
      setFieldErrors({ requestedHours: 'Requested hours must be greater than zero' });
      return;
    }

    setSaving(true);
    setFormError('');
    setFieldErrors({});

    try {
      const payload = {
        termId,
        requestedHours: Number(requestedHours),
        courses: courses.map((c) => ({
          code: c.code,
          hours: Number(c.hours),
          isRepeated: Boolean(c.isRepeated),
        })),
      };

      const result = await requestExtraCredit(studentId, payload);
      notify.success(`Extra credit requested successfully. Total Cost: EGP ${result.totalCost}`);
      navigate(`/students/${studentId}`);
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
      <PageHeader
        title="Request Extra Credit Hours"
        description="Submit additional credit hours and associate courses with pricing rules."
      />
      <SectionCard title="Request Details">
        <form onSubmit={submit} noValidate>
          <Stack spacing={2}>
            {formError && <InlineAlert severity="error">{formError}</InlineAlert>}

            <TextField
              label="Requested Extra Hours"
              type="number"
              required
              value={requestedHours}
              onChange={(e) => setRequestedHours(e.target.value)}
              error={!!fieldErrors.requestedHours}
              helperText={fieldErrors.requestedHours || 'Enter the number of extra hours needed.'}
            />

            <Typography variant="subtitle2" sx={{ mt: 1 }}>
              Associated Courses
            </Typography>

            {courses.map((course, index) => (
              <Stack key={index} direction="row" spacing={2} alignItems="center">
                <TextField
                  label="Course Code"
                  required
                  value={course.code}
                  onChange={(e) => handleCourseChange(index, 'code', e.target.value)}
                  size="small"
                />
                <TextField
                  label="Hours"
                  type="number"
                  required
                  value={course.hours}
                  onChange={(e) => handleCourseChange(index, 'hours', e.target.value)}
                  size="small"
                />
                <FormControlLabel
                  control={
                    <Checkbox
                      checked={course.isRepeated}
                      onChange={(e) => handleCourseChange(index, 'isRepeated', e.target.checked)}
                    />
                  }
                  label="Repeated Course (EGP 1,000/h)"
                />
              </Stack>
            ))}

            <Button variant="outlined" onClick={handleAddCourse} size="small" sx={{ alignSelf: 'flex-start' }}>
              + Add Another Course
            </Button>

            <FormActions
              onCancel={() => navigate(-1)}
              submitLabel="Submit Request"
              loading={saving}
            />
          </Stack>
        </form>
      </SectionCard>
    </PageContainer>
  );
}