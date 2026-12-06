// The advisor sees plain explanations of the rules, never requirement numbers (REQ-xxx). Every text the agent shows or
// gives to the model passes through here, whatever service wrote it.

const REFERENCE = /\bREQ[- ]?\d+(?:\s*(?:\/|,|-|and|to|&)\s*(?:REQ[- ]?)?\d+)*/gi;

// A text without requirement references: "(REQ-081, REQ-090)" disappears, "per REQ-070," loses only the reference.
export function stripRefs(text) {
  return String(text ?? '')
    .replace(/\s*\(\s*(?:REQ[- ]?\d+[\s,;/&-]*(?:and|to)?[\s,;/&-]*)+\)/gi, '')
    .replace(REFERENCE, '')
    .replace(/\(\s*[,;/ ]*\)/g, '')
    .replace(/\s+([,.;:])/g, '$1')
    .replace(/([,;])\s*([,;.])/g, '$2')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

// The same value with every text cleaned and every `ref` field dropped (objects and lists, any depth).
export function plain(value) {
  if (typeof value === 'string') return stripRefs(value);
  if (Array.isArray(value)) return value.map(plain);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      if (key !== 'ref') out[key] = plain(item);
    }
    return out;
  }
  return value;
}

// JSON text of a value, cleaned (what the tools give back to the model).
export const plainJson = (value) => JSON.stringify(plain(value));
