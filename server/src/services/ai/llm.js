import { ChatGoogleGenerativeAI } from '@langchain/google-genai';
import { env, isGeminiConfigured } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';

// The one place that creates Gemini chat models (LangChain), so every AI feature shares the key, the models, the
// fallbacks and the time limit. Tiers: 'main' answers people (GEMINI_MODEL), 'fast' writes short summaries
// (GEMINI_FAST_MODEL). When a model is busy or unavailable, GEMINI_FALLBACK_MODELS are tried in order.
// Thinking is kept LOW: the answers rely on tool results, and low thinking cuts the waiting time.
// Gemini counts its thinking tokens in maxOutputTokens, so the limits leave room for thinking plus the answer.

const OUTPUT_TOKENS = { main: 4096, fast: 2048 };

// For tests: replace the model factory (a fake chat model) without calling Google.
let factoryOverride = null;
export function setChatModelFactory(factory) {
  factoryOverride = factory;
}

function createModel(model, tier) {
  return new ChatGoogleGenerativeAI({
    apiKey: env.gemini.apiKey,
    model,
    temperature: 0,
    maxRetries: 1,
    maxOutputTokens: OUTPUT_TOKENS[tier] ?? 1024,
    thinkingConfig: { thinkingLevel: 'LOW' },
  });
}

// The model names for a tier: the chosen one first, then the fallbacks (each once).
export function modelNames(tier = 'main') {
  const first = tier === 'fast' ? env.gemini.fastModel : env.gemini.model;
  return [...new Set([first, ...env.gemini.fallbackModels])];
}

/**
 * A chat model for the tier, with `tools` bound when given, and the fallbacks attached.
 * Throws 503 when no Gemini key is set, so the feature says it is not set up instead of failing.
 */
export function getChatModel(tier = 'main', { tools } = {}) {
  if (factoryOverride) return factoryOverride(tier, { tools });
  if (!isGeminiConfigured()) {
    throw new ApiError(
      503,
      'The schedule agent is not set up: a Gemini API key is missing on the server',
    );
  }
  const [first, ...rest] = modelNames(tier).map((name) => {
    const model = createModel(name, tier);
    return tools?.length ? model.bindTools(tools) : model;
  });
  return rest.length ? first.withFallbacks({ fallbacks: rest }) : first;
}

// The time limit of one AI call, as an AbortSignal for LangChain's `signal` option.
export const timeoutSignal = (ms = env.gemini.timeoutMs) => AbortSignal.timeout(ms);

// The text of a model reply (Gemini may return a list of parts instead of one string).
export function textOf(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === 'string' ? part : part?.type === 'text' ? part.text : ''))
      .join('');
  }
  return '';
}

// True when the model stopped because it reached the token limit (the text is cut off).
export const wasCutOff = (reply) =>
  ['MAX_TOKENS', 'max_tokens', 'length'].includes(
    reply?.response_metadata?.finishReason ?? reply?.response_metadata?.finish_reason,
  );
