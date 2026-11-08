import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import Student from '../models/Student.js';
import User from '../models/User.js';
import { BLOCKING_STEPS, WORKFLOW_STATUS_VALUES } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';

// Student.workflowStatus and blockingStep are DERIVED (decision 17 in docs/schema.md). Nobody writes them by hand:
// after an action that can change them, call   await recomputeWorkflowState(studentId);
//
// Each area adds ONE rule file in services/workflowRules/<area>.rule.js (loaded automatically, like routes):
//   export default {
//     name: 'swap',                         // shown in error messages
//     priority: 50,                         // the highest priority that returns a result wins (base schedule rules are 10)
//     async evaluate({ student, role }) {   // student: the lean Student document, role: the user's role
//       const open = await SwapRequest.exists({ student: student._id, status: SWAP_REQUEST_STATUS.OPEN });
//       if (!open) return null;             // null = this rule does not apply
//       return { workflowStatus: NORMAL_WORKFLOW_STATUSES.SWAP_REQUEST_OPEN, blockingStep: 'Swap request awaiting review' };
//     },
//   };
// workflowStatus must be one of WORKFLOW_STATUS_VALUES and blockingStep one of BLOCKING_STEPS (or null for "nothing").
// If no rule applies, the student keeps the status they have.
const RULES_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'workflowRules');
let rulesPromise;

export function loadRules() {
  rulesPromise ??= (async () => {
    const files = fs
      .readdirSync(RULES_DIR)
      .filter((file) => file.endsWith('.rule.js'))
      .sort();
    const rules = [];
    for (const file of files) {
      const { default: rule } = await import(pathToFileURL(path.join(RULES_DIR, file)).href);
      if (!rule || typeof rule.evaluate !== 'function')
        throw new Error(`Workflow rule ${file} must export default { name, priority, evaluate }`);
      rules.push({
        name: rule.name ?? file,
        priority: rule.priority ?? 0,
        evaluate: rule.evaluate,
      });
    }
    // Highest priority first; the file name order breaks ties, so the result never depends on luck.
    return rules.sort((a, b) => b.priority - a.priority);
  })();
  return rulesPromise;
}

function check(rule, result) {
  if (!WORKFLOW_STATUS_VALUES.includes(result.workflowStatus)) {
    throw new Error(
      `Workflow rule "${rule.name}" returned an unknown workflowStatus: ${result.workflowStatus}`,
    );
  }
  if (result.blockingStep != null && !BLOCKING_STEPS.includes(result.blockingStep)) {
    throw new Error(
      `Workflow rule "${rule.name}" returned an unknown blockingStep: ${result.blockingStep}`,
    );
  }
}

// Works out the student's workflowStatus and blockingStep and saves them if they changed.
// Returns { workflowStatus, blockingStep, changed, rule }.
export async function recomputeWorkflowState(studentId, { rules } = {}) {
  const student = await Student.findById(studentId).lean();
  if (!student) throw ApiError.notFound('Student not found');
  const user = await User.findById(student.user).select('role').lean();
  const context = { student, role: user?.role };

  for (const rule of rules ?? (await loadRules())) {
    const result = await rule.evaluate(context);
    if (!result) continue;
    check(rule, result);

    const blockingStep = result.blockingStep ?? null;
    const changed =
      student.workflowStatus !== result.workflowStatus ||
      (student.blockingStep ?? null) !== blockingStep;
    if (changed) {
      await Student.updateOne(
        { _id: student._id },
        blockingStep
          ? { $set: { workflowStatus: result.workflowStatus, blockingStep } }
          : { $set: { workflowStatus: result.workflowStatus }, $unset: { blockingStep: '' } },
      );
    }
    return { workflowStatus: result.workflowStatus, blockingStep, changed, rule: rule.name };
  }
  return {
    workflowStatus: student.workflowStatus,
    blockingStep: student.blockingStep ?? null,
    changed: false,
    rule: null,
  };
}
