import { compareRegNo } from '../src/utils/feeMath';

/**
 * Voucher numbers are handed out in the order vouchers are passed to the number block, so that order
 * decides the numbering. This returns a copy of `items` ordered by billing month and then by the
 * student's registration number (the same natural-number order as the table and the PDF export),
 * so numbers follow registration order within a generation run. Registration numbers are read in the
 * caller's transaction (`client`); sorting is done here, not by Postgres, so it matches the app's
 * comparator exactly.
 */
export async function sortForNumbering<T>(
  client: { query: (sql: string, params: any[]) => Promise<{ rows: any[] }> },
  institutionId: string,
  items: T[],
  studentIdOf: (item: T) => string,
  monthOf: (item: T) => string
): Promise<T[]> {
  if (items.length <= 1) return [...items];
  const ids = Array.from(new Set(items.map(studentIdOf)));
  const res = await client.query(`SELECT id, reg_no FROM students WHERE institution_id = $1 AND id = ANY($2)`, [institutionId, ids]);
  const regNoById = new Map<string, string>(res.rows.map((r: any) => [r.id, String(r.reg_no ?? '')]));
  return [...items].sort((a, b) => {
    const m = monthOf(a).localeCompare(monthOf(b));
    return m !== 0 ? m : compareRegNo(regNoById.get(studentIdOf(a)) ?? '', regNoById.get(studentIdOf(b)) ?? '');
  });
}
