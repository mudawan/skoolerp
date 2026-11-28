/**
 * Institution-wide backup and restore.
 *
 * The backup is a logical, pg_dump-style copy of everything one institution owns: every table
 * that carries an `institution_id`, plus the child tables that hang off them, with every column
 * and exact stored values (timestamps, version counters, bank statement files, user accounts,
 * numbering counters). Tables are DISCOVERED from the database rather than listed by hand, so a
 * table added later is included automatically; tests/backup/backup.test.ts fails if a table is
 * neither covered nor knowingly excluded here.
 *
 * Restore replaces the institution's data in ONE transaction (all or nothing).
 */
import type pg from 'pg';

export const BACKUP_FORMAT = 'skooler-backup';
export const BACKUP_VERSION = 2;

/** Tables that are deliberately NOT part of an institution backup, with the reason. */
export const EXCLUDED_TABLES: Record<string, string> = {
  institutions: 'the school row itself: saved separately as `institution` (identity and platform status are never overwritten)',
  user_sessions: 'temporary sign-ins; everyone signs in again after a restore',
  rate_limit_counters: 'temporary request counters',
  platform_admins: 'platform-level, not owned by one school',
  platform_sessions: 'platform-level, not owned by one school',
  platform_api_metrics: 'platform-level monitoring',
  platform_audit_logs: 'platform-level, not owned by one school',
  platform_db_samples: 'platform-level monitoring',
  platform_db_snapshots: 'platform-level monitoring',
  platform_error_events: 'platform-level monitoring',
};

/** Tables with no institution_id of their own: saved through their parent. */
export const CHILD_TABLES: Record<string, { parent: string; fk: string }> = {
  voucher_particulars: { parent: 'vouchers', fk: 'voucher_id' },
};

/** School columns a restore may overwrite (never code, status or suspension: the platform owns those). */
const INSTITUTION_RESTORE_COLUMNS = ['name', 'registration_no', 'address', 'phone', 'email', 'website', 'currency', 'logo_url', 'settings'];

const IDENT = /^[a-z_][a-z0-9_]*$/;
const q = (name: string) => {
  if (!IDENT.test(name)) throw new Error(`Unsafe identifier: ${name}`);
  return `"${name}"`;
};

export interface BackupPlan {
  /** Tables to back up, parents before children (the order a restore inserts in). */
  tables: string[];
  /** Tables found in the database that are neither covered nor excluded (a completeness gap). */
  unclassified: string[];
  columns: Record<string, string[]>;
}

type Queryable = Pick<pg.PoolClient, 'query'>;

/** Works out what to back up from the live database schema. */
export async function planBackup(db: Queryable): Promise<BackupPlan> {
  const cols = await db.query(
    `SELECT c.table_name, c.column_name, c.ordinal_position
     FROM information_schema.columns c
     JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
     WHERE c.table_schema = current_schema() AND t.table_type = 'BASE TABLE'
     ORDER BY c.table_name, c.ordinal_position`
  );
  const columns: Record<string, string[]> = {};
  for (const r of cols.rows) (columns[r.table_name] ||= []).push(r.column_name);

  const included: string[] = [];
  const unclassified: string[] = [];
  for (const table of Object.keys(columns).sort()) {
    if (EXCLUDED_TABLES[table]) continue;
    if (CHILD_TABLES[table] || columns[table].includes('institution_id')) included.push(table);
    else unclassified.push(table);
  }

  // Parents before children, from the foreign keys among the included tables.
  const fks = await db.query(
    `SELECT cl.relname AS child, pl.relname AS parent
     FROM pg_constraint k
     JOIN pg_class cl ON cl.oid = k.conrelid
     JOIN pg_class pl ON pl.oid = k.confrelid
     WHERE k.contype = 'f' AND cl.relnamespace = current_schema()::regnamespace`
  );
  const deps = new Map<string, Set<string>>(included.map((t) => [t, new Set<string>()]));
  for (const { child, parent } of fks.rows) {
    if (child !== parent && deps.has(child) && deps.has(parent)) deps.get(child)!.add(parent);
  }
  const ordered: string[] = [];
  const done = new Set<string>();
  const visiting = new Set<string>();
  const visit = (t: string) => {
    if (done.has(t)) return;
    if (visiting.has(t)) throw new Error(`Backup cannot be ordered: circular foreign keys around ${t}.`);
    visiting.add(t);
    for (const p of [...deps.get(t)!].sort()) visit(p);
    visiting.delete(t);
    done.add(t);
    ordered.push(t);
  };
  for (const t of included) visit(t);
  return { tables: ordered, unclassified, columns };
}

function scopeSql(table: string): string {
  const child = CHILD_TABLES[table];
  if (child) return `${q(child.fk)} IN (SELECT id FROM ${q(child.parent)} WHERE institution_id = $1)`;
  return 'institution_id = $1';
}

export interface InstitutionBackup {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  institutionId: string;
  institution: Record<string, any> | null;
  tables: Record<string, Record<string, any>[]>;
  counts: Record<string, number>;
  /** Tables present in the database but not saved (empty on a healthy install). */
  notBackedUp: string[];
}

/** One consistent snapshot of everything the institution owns. */
export async function exportBackup(pool: pg.Pool, institutionId: string): Promise<InstitutionBackup> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const plan = await planBackup(client);
    const inst = await client.query(`SELECT row_to_json(i) AS r FROM institutions i WHERE id = $1`, [institutionId]);
    const tables: Record<string, Record<string, any>[]> = {};
    const counts: Record<string, number> = {};
    for (const table of plan.tables) {
      const hasId = plan.columns[table].includes('id');
      const res = await client.query(
        `SELECT row_to_json(t) AS r FROM ${q(table)} t WHERE ${scopeSql(table)}${hasId ? ' ORDER BY t.id' : ''}`,
        [institutionId]
      );
      tables[table] = res.rows.map((x) => x.r);
      counts[table] = res.rows.length;
    }
    await client.query('COMMIT');
    return {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      institutionId,
      institution: inst.rows[0]?.r ?? null,
      tables,
      counts,
      notBackedUp: plan.unclassified,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export function isInstitutionBackup(b: any): b is InstitutionBackup {
  return !!b && typeof b === 'object' && b.format === BACKUP_FORMAT && b.tables && typeof b.tables === 'object';
}

const CHUNK = 500;

/**
 * Replaces the institution's data with the backup, all or nothing. Rows are re-stamped with
 * this institution's id, so a backup can also be loaded into another copy of the school.
 * Columns the backup does not have take their defaults; columns it has that no longer exist are ignored.
 */
export async function restoreBackup(
  pool: pg.Pool,
  institutionId: string,
  backup: InstitutionBackup
): Promise<{ restored: Record<string, number>; ignoredTables: string[] }> {
  if (backup.version > BACKUP_VERSION) {
    throw new Error(`This backup was made by a newer version of the system (format ${backup.version}); it cannot be restored here.`);
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const plan = await planBackup(client);
    const known = new Set(plan.tables);
    const ignoredTables = Object.keys(backup.tables).filter((t) => !known.has(t));

    // Wipe, children first. Users are kept (and updated in place) when the backup has them, so the
    // person running the restore stays signed in; users the backup does not have are removed.
    const backupUserIds = (backup.tables.users || []).map((u) => String(u.id));
    for (const table of [...plan.tables].reverse()) {
      if (table === 'users') {
        await client.query(`DELETE FROM users WHERE institution_id = $1 AND NOT (id = ANY($2::varchar[]))`, [institutionId, backupUserIds]);
      } else {
        await client.query(`DELETE FROM ${q(table)} WHERE ${scopeSql(table)}`, [institutionId]);
      }
    }

    // School settings (not identity, status or suspension).
    if (backup.institution) {
      const sets: string[] = [];
      const vals: any[] = [institutionId];
      for (const col of INSTITUTION_RESTORE_COLUMNS) {
        if (Object.prototype.hasOwnProperty.call(backup.institution, col)) {
          vals.push(col === 'settings' && backup.institution[col] !== null ? JSON.stringify(backup.institution[col]) : backup.institution[col]);
          sets.push(`${q(col)} = $${vals.length}${col === 'settings' ? '::jsonb' : ''}`);
        }
      }
      if (sets.length > 0) await client.query(`UPDATE institutions SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $1`, vals);
    }

    const restored: Record<string, number> = {};
    for (const table of plan.tables) {
      const rows = backup.tables[table];
      if (!Array.isArray(rows) || rows.length === 0) {
        restored[table] = 0;
        continue;
      }
      const tableCols = new Set(plan.columns[table]);
      const present = Object.keys(rows[0]).filter((c) => tableCols.has(c));
      if (present.length === 0) throw new Error(`Backup rows for ${table} have no recognisable columns.`);
      const hasInstitution = present.includes('institution_id');
      const select = present.map((c) => (c === 'institution_id' ? '$2::varchar' : `r.${q(c)}`)).join(', ');
      const colList = present.map(q).join(', ');
      const upsert =
        table === 'users'
          ? ` ON CONFLICT (id) DO UPDATE SET ${present.filter((c) => c !== 'id').map((c) => `${q(c)} = EXCLUDED.${q(c)}`).join(', ')}`
          : '';
      for (let i = 0; i < rows.length; i += CHUNK) {
        const chunk = rows.slice(i, i + CHUNK);
        await client.query(
          `INSERT INTO ${q(table)} (${colList})
           SELECT ${select} FROM jsonb_populate_recordset(NULL::${q(table)}, $1::jsonb) r${upsert}`,
          hasInstitution ? [JSON.stringify(chunk), institutionId] : [JSON.stringify(chunk)]
        );
      }
      restored[table] = rows.length;
    }
    await client.query('COMMIT');
    return { restored, ignoredTables };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
