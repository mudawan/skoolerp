// Guard: hardcoded late-fine / rounding-multiple fallbacks. The late fine default lives in ONE place (AppContext: useState<number>(0)). A late-fine value must never be
// replaced by a hardcoded non-zero number through `||` (0 is falsy, so "no late fine" would silently become that number).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const roots = ['src', 'server', 'server.ts'];
const offenders = [];
const walk = (p) => {
  const st = statSync(p);
  if (st.isDirectory()) return readdirSync(p).forEach((f) => walk(join(p, f)));
  if (!/\.(ts|tsx)$/.test(p)) return;
  readFileSync(p, 'utf8').split('\n').forEach((line, i) => {
    if (/^\s*(\/\/|\*)/.test(line)) return;
    if (/late[ _-]?(fee|fine)|carryFine|lateFine/i.test(line) && /\|\|\s*[1-9]\d*\b/.test(line))
      offenders.push(`${p}:${i + 1}: ${line.trim()}`);
    // Voucher rounding multiple: vouchers store their own; the school setting is the only fallback. (Transport's own setting is separate.)
    if (/rounding[ _-]?multiple/i.test(line) && !/transport/i.test(line) && (/(\?\?|\|\|)\s*[1-9]\d*\b/.test(line) || /(Multiple|multiple)\s*(:\s*number)?\s*=\s*[1-9]\d*\b(?!\s*\))/.test(line)))
      offenders.push(`${p}:${i + 1}: ${line.trim()}`);
  });
};
roots.forEach(walk);
if (offenders.length) {
  console.error('Hardcoded late-fine fallback found (use ?? and the single default in AppContext):\n' + offenders.join('\n'));
  process.exit(1);
}
console.log('ok: no hardcoded late-fine fallbacks (0 stays a valid "no late fine")');
