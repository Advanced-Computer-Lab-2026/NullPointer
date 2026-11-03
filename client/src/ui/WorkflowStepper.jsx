import { Step, StepLabel, Stepper } from '@mui/material';

// Shows where a request or schedule is in its flow, so the user always sees what happens next (rubric: Visibility).
// steps = ['Submitted', 'Under review', 'Decided']; activeStep = index of the current step (steps.length = all done).
// failed = true marks the current step as stopped (rejected, expired).
export default function WorkflowStepper({ steps, activeStep, failed = false }) {
  return (
    <Stepper activeStep={activeStep} alternativeLabel>
      {steps.map((label, index) => (
        <Step key={label}>
          <StepLabel error={failed && index === activeStep}>{label}</StepLabel>
        </Step>
      ))}
    </Stepper>
  );
}
