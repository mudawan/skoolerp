import QRCode from 'qrcode';

/**
 * The QR code printed on every voucher holds the voucher number and nothing else (it is unique per school).
 * Scan & Collect reads it back with `readScannedVoucherNo`.
 */
const cache = new Map<string, boolean[][]>();

/** QR modules (true = dark) for a text, error correction H (30% recovery). */
export function qrModules(text: string): boolean[][] {
  const hit = cache.get(text);
  if (hit) return hit;
  const qr = QRCode.create(text, { errorCorrectionLevel: 'H' });
  const n = qr.modules.size;
  const rows: boolean[][] = [];
  for (let r = 0; r < n; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < n; c++) row.push(!!qr.modules.get(r, c));
    rows.push(row);
  }
  if (cache.size > 200) cache.clear();
  cache.set(text, rows);
  return rows;
}

/** Dark horizontal runs per row, so a QR is drawn with a few hundred rectangles instead of a thousand. */
export function qrRuns(text: string): { row: number; col: number; len: number }[] {
  const rows = qrModules(text);
  const runs: { row: number; col: number; len: number }[] = [];
  rows.forEach((cells, row) => {
    let start = -1;
    for (let c = 0; c <= cells.length; c++) {
      const dark = c < cells.length && cells[c];
      if (dark && start < 0) start = c;
      if (!dark && start >= 0) {
        runs.push({ row, col: start, len: c - start });
        start = -1;
      }
    }
  });
  return runs;
}

/** What a scanner or camera returned, reduced to a voucher number: no control characters, no spaces around it. */
export function readScannedVoucherNo(raw: string): string {
  return (raw || '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
}
