import { useCallback, useState } from 'react';
import { getErrorMessage } from '../../api/http';
import {
  askAgent,
  autoBuildDraft,
  clearConversation,
  decideAgentAction,
  getConversation,
} from '../../api/scheduleAgent';
import { useNotify } from '../../ui';

/**
 * The pop-up after an automatic draft, from the conversation the server returned: { kind, text }.
 * A success only when there is a proposal to save; a proposal with no legal schedule, or one that changes nothing,
 * gets a neutral message instead.
 */
export function autoBuildNotice(conversation) {
  const proposalMessage = [...(conversation?.messages ?? [])]
    .reverse()
    .find((m) => m.kind === 'proposal');
  const status = proposalMessage?.data?.proposal?.status;
  if (status === 'impossible') {
    return { kind: 'info', text: 'No legal schedule. See what needs your action.' };
  }
  if (!conversation?.pendingAction) {
    return { kind: 'info', text: 'Proposal ready. It changes nothing in the draft.' };
  }
  return { kind: 'success', text: 'Proposal ready. Review it, then save it to the draft.' };
}

// Schedule agent: the state of the agent window for one student, and every action on it. The actions are called
// from buttons (never from effects). `onDraftChanged` runs after a change is saved, so the editor reloads the draft.
export default function useScheduleAgent(studentId, { onDraftChanged } = {}) {
  const notify = useNotify();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState({ loading: false, error: '', conversation: null });
  const [busy, setBusy] = useState(''); // '' | 'build' | 'ask' | 'decide' | 'clear'

  // Shows a conversation the server returned.
  const show = (conversation) => setView({ loading: false, error: '', conversation });

  // Loads the saved conversation (the server creates it the first time the window opens).
  const load = useCallback(async () => {
    setView((v) => ({ ...v, loading: !v.conversation, error: '' }));
    try {
      show(await getConversation(studentId));
    } catch (err) {
      setView((v) => ({ ...v, loading: false, error: getErrorMessage(err) }));
    }
  }, [studentId]);

  // Opens the window and loads the conversation.
  const openPanel = () => {
    setOpen(true);
    load();
  };

  // The one-click automatic draft: opens the window and shows the proposal (nothing is saved yet).
  const autoBuild = async () => {
    setOpen(true);
    setBusy('build');
    try {
      const conversation = await autoBuildDraft(studentId);
      show(conversation);
      const notice = autoBuildNotice(conversation);
      notify[notice.kind](notice.text);
    } catch (err) {
      notify.error(getErrorMessage(err));
      // Always reload: `view` in this closure is from before the build started, so it cannot tell what is shown now.
      load();
    } finally {
      setBusy('');
    }
  };

  // Sends a question. The advisor's message shows at once; the agent's answer replaces the conversation.
  const ask = async (text) => {
    const question = text.trim();
    if (!question) return false;
    setBusy('ask');
    setView((v) =>
      v.conversation
        ? {
            ...v,
            conversation: {
              ...v.conversation,
              messages: [
                ...v.conversation.messages,
                { id: `sending-${Date.now()}`, role: 'advisor', kind: 'text', text: question },
              ],
            },
          }
        : v,
    );
    try {
      show(await askAgent(studentId, question));
      return true;
    } catch (err) {
      notify.error(getErrorMessage(err));
      load();
      return false;
    } finally {
      setBusy('');
    }
  };

  // Confirms (saves to the draft) or cancels the change the agent prepared.
  const decide = async (decision) => {
    const action = view.conversation?.pendingAction;
    if (!action) return;
    setBusy(decision === 'cancel' ? 'cancel' : 'decide');
    try {
      const result = await decideAgentAction(studentId, action.id, decision);
      show(result);
      if (result.applied) {
        notify.success('Saved to the draft.');
        onDraftChanged?.();
      } else {
        notify.info('Change cancelled. Nothing was saved.');
      }
    } catch (err) {
      notify.error(getErrorMessage(err));
      load();
      // a change that stopped half way may have saved part of it: the draft is reloaded either way
      if (decision === 'confirm') onDraftChanged?.();
    } finally {
      setBusy('');
    }
  };

  // Clears the conversation's messages.
  const clear = async () => {
    setBusy('clear');
    try {
      show(await clearConversation(studentId));
      notify.success('Conversation cleared.');
    } catch (err) {
      notify.error(getErrorMessage(err));
    } finally {
      setBusy('');
    }
  };

  return {
    open,
    close: () => setOpen(false),
    openPanel,
    reload: load,
    ...view,
    busy,
    autoBuild,
    ask,
    decide,
    clear,
  };
}
