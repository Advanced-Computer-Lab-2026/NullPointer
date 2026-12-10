import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';

// Schedule agent: the pop-up after an automatic draft is a success only when there is a proposal to save.

const notify = { success: vi.fn(), info: vi.fn(), error: vi.fn() };
vi.mock('../src/ui', async (importOriginal) => ({
  ...(await importOriginal()),
  useNotify: () => notify,
}));
vi.mock('../src/api/scheduleAgent', () => ({
  askAgent: vi.fn(),
  autoBuildDraft: vi.fn(),
  clearConversation: vi.fn(),
  decideAgentAction: vi.fn(),
  getConversation: vi.fn(),
}));

const { autoBuildDraft, getConversation } = await import('../src/api/scheduleAgent');
const { default: useScheduleAgent, autoBuildNotice } =
  await import('../src/components/scheduleAgent/useScheduleAgent');

const conversationWith = (status, pendingAction) => ({
  messages: [
    { id: 'm1', role: 'advisor', kind: 'notice', text: 'Asked for an automatic draft' },
    { id: 'm2', role: 'agent', kind: 'proposal', text: 'x', data: { proposal: { status } } },
  ],
  pendingAction,
});
const pending = { id: 'a1', type: 'apply_proposal', summary: 'Apply the proposed draft' };

beforeEach(() => vi.clearAllMocks());

describe('auto-build pop-up', () => {
  it('is a success when there is a proposal to save', () => {
    expect(autoBuildNotice(conversationWith('complete', pending))).toEqual({
      kind: 'success',
      text: 'Proposal ready. Review it, then save it to the draft.',
    });
  });

  it('is neutral when no legal schedule exists', () => {
    expect(autoBuildNotice(conversationWith('impossible', null))).toEqual({
      kind: 'info',
      text: 'No legal schedule. See what needs your action.',
    });
    expect(autoBuildNotice(conversationWith('impossible', pending)).kind).toBe('info');
  });

  it('is neutral when the proposal changes nothing', () => {
    expect(autoBuildNotice(conversationWith('complete', null)).kind).toBe('info');
  });

  it('the hook raises the neutral message, never the success, for an impossible proposal', async () => {
    autoBuildDraft.mockResolvedValue(conversationWith('impossible', null));
    const { result } = renderHook(() => useScheduleAgent('64-10001'));
    await act(async () => {
      await result.current.autoBuild();
    });
    expect(notify.success).not.toHaveBeenCalled();
    expect(notify.info).toHaveBeenCalledWith('No legal schedule. See what needs your action.');
  });

  it('reloads the conversation after a failed automatic draft, even when one is already shown', async () => {
    const shown = conversationWith('complete', null);
    getConversation.mockResolvedValue(shown);
    autoBuildDraft.mockRejectedValue(new Error('Network down'));
    const { result } = renderHook(() => useScheduleAgent('64-10001'));
    await act(async () => {
      result.current.openPanel();
    });
    expect(result.current.conversation).toEqual(shown);
    expect(getConversation).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.autoBuild();
    });
    expect(notify.error).toHaveBeenCalledTimes(1);
    expect(getConversation).toHaveBeenCalledTimes(2);
    expect(result.current.conversation).toEqual(shown);
    expect(result.current.busy).toBe('');
  });
});
