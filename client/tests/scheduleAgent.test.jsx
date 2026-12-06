import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Button } from '@mui/material';
import { NotifyProvider } from '../src/ui';
import useScheduleAgent from '../src/components/scheduleAgent/useScheduleAgent';
import ScheduleAgentPanel from '../src/components/scheduleAgent/ScheduleAgentPanel';
import {
  askAgent,
  autoBuildDraft,
  decideAgentAction,
  getConversation,
} from '../src/api/scheduleAgent';

// Schedule agent (extra feature): the advisor's agent window on the draft editor. The API is mocked.

vi.mock('../src/api/scheduleAgent', () => ({
  getConversation: vi.fn(),
  clearConversation: vi.fn(),
  autoBuildDraft: vi.fn(),
  askAgent: vi.fn(),
  decideAgentAction: vi.fn(),
}));

const base = {
  id: 'c1',
  student: { studentId: '64-10001', fullName: 'Ahmed Hassan' },
  term: { id: 't1', label: 'Spring 2026/2027' },
  agentAvailable: true,
  model: 'gemini-3.1-flash-lite',
  messages: [],
  pendingAction: null,
};
const proposal = {
  status: 'complete',
  hours: { used: 8, cap: 30, approvedExtra: 0, allowance: 30 },
  courses: [
    {
      code: 'CSEN 301',
      name: 'Data Structures',
      creditHours: 4,
      kind: 'mandatory',
      kindLabel: 'Mandatory',
      reason: 'Mandatory: the student failed it',
      sessions: [
        {
          slotId: 's1',
          type: 'lecture',
          groupNumber: 1,
          day: 'Sunday',
          startTime: '08:30',
          endTime: '10:30',
          room: 'H1',
          text: 'Lecture group 1, Sunday 08:30-10:30, room H1',
        },
      ],
    },
  ],
  skipped: [],
  alternatives: [{ insteadOf: 'CSEN 501', use: 'CSEN 601', creditHours: 4, why: 'core course' }],
  preferences: [{ priority: 1, text: 'Thursday off', status: 'met', why: [] }],
  preferencesSubmitted: true,
  studentNote: '',
  warnings: [],
  blockers: [],
  issues: [],
  entries: [{ offeringId: 'o1', slotId: 's1', week: null }],
};

// The draft editor's use of the agent, reduced to its two buttons and the window.
function Harness({ onDraftChanged }) {
  const agent = useScheduleAgent('64-10001', { onDraftChanged });
  return (
    <>
      <Button onClick={agent.openPanel}>Ask the agent</Button>
      <Button onClick={agent.autoBuild}>Auto-build draft</Button>
      <ScheduleAgentPanel agent={agent} canBuild />
    </>
  );
}

const renderHarness = (onDraftChanged = vi.fn()) =>
  render(
    <NotifyProvider>
      <Harness onDraftChanged={onDraftChanged} />
    </NotifyProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  getConversation.mockResolvedValue(base);
});

describe('schedule agent window', () => {
  it('opens the saved conversation with the scope and suggestions', async () => {
    renderHarness();
    fireEvent.click(screen.getByRole('button', { name: 'Ask the agent' }));
    expect(await screen.findByText('Ahmed Hassan · Spring 2026/2027')).toBeTruthy();
    expect(screen.getByText(/Answers only about this student/)).toBeTruthy();
    expect(screen.getByText('Which eligible courses fit in this schedule?')).toBeTruthy();
    expect(getConversation).toHaveBeenCalledWith('64-10001');
  });

  it('asks a question and shows the structured answer with its rules', async () => {
    askAgent.mockResolvedValue({
      ...base,
      messages: [
        { id: 'm1', role: 'advisor', kind: 'text', text: 'Can I swap CSEN 501 for CSEN 701?' },
        {
          id: 'm2',
          role: 'agent',
          kind: 'answer',
          text: 'No.',
          data: {
            answer: {
              verdict: 'no',
              answer: 'CSEN 701 cannot replace CSEN 501.',
              reasons: [
                {
                  rule: 'REQ-070',
                  detail: 'CSEN 701 needs CSEN 601, which the student has not passed',
                },
              ],
              suggestion: 'Choose CSEN 601 instead.',
            },
          },
        },
      ],
    });
    renderHarness();
    fireEvent.click(screen.getByRole('button', { name: 'Ask the agent' }));
    const box = await screen.findByLabelText('Ask the agent');
    fireEvent.change(box, { target: { value: 'Can I swap CSEN 501 for CSEN 701?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send the question' }));
    expect(await screen.findByText('CSEN 701 cannot replace CSEN 501.')).toBeTruthy();
    expect(askAgent).toHaveBeenCalledWith('64-10001', 'Can I swap CSEN 501 for CSEN 701?');
    expect(screen.getByText('No')).toBeTruthy();
    expect(screen.getByText(/CSEN 701 needs CSEN 601/)).toBeTruthy();
    expect(screen.getByText('Next: Choose CSEN 601 instead.')).toBeTruthy();
  });

  it('builds a proposal, then saves it to the draft only after confirming', async () => {
    const waiting = {
      ...base,
      messages: [
        {
          id: 'p1',
          role: 'agent',
          kind: 'proposal',
          text: 'I included the mandatory course CSEN 301 first.',
          data: { proposal },
        },
      ],
      pendingAction: {
        id: 'a1',
        type: 'apply_proposal',
        summary: 'Apply the proposed draft (1 course, 8 hours)',
      },
    };
    autoBuildDraft.mockResolvedValue(waiting);
    decideAgentAction.mockResolvedValue({ ...waiting, pendingAction: null, applied: true });
    const onDraftChanged = vi.fn();
    renderHarness(onDraftChanged);

    fireEvent.click(screen.getAllByRole('button', { name: 'Auto-build draft' })[0]);
    expect(await screen.findByText('I included the mandatory course CSEN 301 first.')).toBeTruthy();
    expect(screen.getByText('Mandatory: the student failed it')).toBeTruthy();
    expect(screen.getByText(/CSEN 601 instead of CSEN 501/)).toBeTruthy();
    expect(screen.getByText(/Nothing is saved until you confirm/)).toBeTruthy();
    expect(decideAgentAction).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Save to draft' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save to draft' }));
    await waitFor(() =>
      expect(decideAgentAction).toHaveBeenCalledWith('64-10001', 'a1', 'confirm'),
    );
    await waitFor(() => expect(onDraftChanged).toHaveBeenCalled());
  });

  it('turns questions off when the AI key is missing, but keeps auto-build', async () => {
    getConversation.mockResolvedValue({ ...base, agentAvailable: false });
    renderHarness();
    fireEvent.click(screen.getByRole('button', { name: 'Ask the agent' }));
    expect(await screen.findByText(/Questions are turned off/)).toBeTruthy();
    expect(screen.getByLabelText('Ask the agent').disabled).toBe(true);
  });
});
