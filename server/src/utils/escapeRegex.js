// Escapes regex special characters so user text is matched literally (same helper as users.service.js).
export const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
