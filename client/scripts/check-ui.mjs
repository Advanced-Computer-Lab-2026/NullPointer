// npm run check:ui  - fails when a page bypasses the UI kit. Runs in CI.
// Rules for everything under src/ except src/ui, src/theme.js and the tests:
//   no hex colours, no style={{ }}, no alert()/confirm(), no raw table imports from @mui/material,
//   and every titled <SectionCard> has an `icon` (or `step` on a page of ordered steps), see UI_GUIDE 2.1.
// Files that broke the rules BEFORE Sprint 2 are listed in scripts/check-ui-baseline.json and are tolerated until the
// revamp week migrates them. A file on the list that is clean again must be removed from it (the check tells you).
// `npm run check:ui -- --strict` ignores the list (used for the final check).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'src');
const baselinePath = path.join(root, 'scripts', 'check-ui-baseline.json');
const strict = process.argv.includes('--strict');
const writeBaseline = process.argv.includes('--write-baseline');

const RULES = [
  { name: 'hex colour', test: (line) => /#[0-9a-fA-F]{3,8}\b/.test(line.replace(/&#\d+;/g, '')) },
  { name: 'inline style={{ }}', test: (line) => /\bstyle=\{\{/.test(line) },
  { name: 'alert()/confirm()', test: (line) => /(^|[^\w.])(alert|confirm)\(|window\.(alert|confirm)\(/.test(line) },
];

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return /\.(jsx?|tsx?)$/.test(entry.name) ? [full] : [];
  });
}

const skip = (file) => {
  const rel = path.relative(src, file).split(path.sep).join('/');
  return rel.startsWith('ui/') || rel === 'theme.js' || rel.startsWith('layouts/') || rel === 'main.jsx';
};

const found = {};
for (const file of walk(src).filter((f) => !skip(f))) {
  const rel = path.relative(root, file).split(path.sep).join('/');
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  const text = lines.join('\n');
  const tableImport = /import\s*\{[^}]*\b(Table|TableBody|TableCell|TableContainer|TableHead|TableRow)\b[^}]*\}\s*from\s*'@mui\/material'|from\s*'@mui\/material\/Table\w*'/.exec(text);
  if (tableImport) {
    const lineNumber = text.slice(0, tableImport.index).split('\n').length;
    (found[rel] ??= []).push(`${rel}:${lineNumber}  raw MUI table import (use DataTable)`);
  }
  // A titled SectionCard needs a marker: `icon`, or `step` on a page of ordered steps. Reads the whole opening tag,
  // which can span lines and hold JSX in braces.
  for (const match of text.matchAll(/<SectionCard\b/g)) {
    let depth = 0;
    let end = match.index + match[0].length;
    for (; end < text.length; end += 1) {
      const ch = text[end];
      if (ch === '{') depth += 1;
      else if (ch === '}') depth -= 1;
      else if (ch === '>' && depth === 0) break;
    }
    const tag = text.slice(match.index, end);
    if (/\btitle=/.test(tag) && !/\s(icon=|step(?=[\s=/]|$))/.test(tag)) {
      const lineNumber = text.slice(0, match.index).split('\n').length;
      (found[rel] ??= []).push(`${rel}:${lineNumber}  titled SectionCard without icon (or step)`);
    }
  }
  lines.forEach((line, index) => {
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) return; // comments
    for (const rule of RULES) {
      if (rule.test(line)) (found[rel] ??= []).push(`${rel}:${index + 1}  ${rule.name}`);
    }
  });
}

if (writeBaseline) {
  fs.writeFileSync(baselinePath, `${JSON.stringify(Object.keys(found).sort(), null, 2)}\n`);
  console.log(`Baseline written: ${Object.keys(found).length} files.`);
  process.exit(0);
}

const baseline = new Set(strict || !fs.existsSync(baselinePath) ? [] : JSON.parse(fs.readFileSync(baselinePath, 'utf8')));
const failures = Object.entries(found).filter(([file]) => !baseline.has(file));
const cleaned = [...baseline].filter((file) => !found[file]);

if (failures.length) {
  console.error('UI kit check failed. Use the components in src/ui and the theme (see docs/UI_GUIDE.md):\n');
  for (const [, problems] of failures) problems.forEach((problem) => console.error(`  ${problem}`));
  process.exit(1);
}
if (cleaned.length) {
  console.error('These files are now clean. Remove them from scripts/check-ui-baseline.json:\n');
  cleaned.forEach((file) => console.error(`  ${file}`));
  process.exit(1);
}
console.log(`UI kit check passed${strict ? ' (strict)' : ''}. ${baseline.size} older files are still on the baseline.`);
