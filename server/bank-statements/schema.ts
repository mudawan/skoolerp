// Tables owned by the Bank Statement Collections Loader. Idempotent: safe on every start.

export const BANK_STATEMENT_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS bank_statement_files (
  id VARCHAR(64) PRIMARY KEY,
  institution_id VARCHAR(64) NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  file_hash CHAR(64) NOT NULL,
  filename VARCHAR(255) NOT NULL,
  mime_type VARCHAR(128),
  size_bytes INTEGER NOT NULL,
  content BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_bank_statement_files_hash ON bank_statement_files (institution_id, file_hash);

CREATE TABLE IF NOT EXISTS bank_statement_uploads (
  id VARCHAR(64) PRIMARY KEY,
  institution_id VARCHAR(64) NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  fee_month VARCHAR(7) NOT NULL,
  filename VARCHAR(255) NOT NULL,
  file_hash CHAR(64) NOT NULL,
  file_id VARCHAR(64) REFERENCES bank_statement_files(id),
  adapter_id VARCHAR(64),
  adapter_version VARCHAR(32),
  bank_name VARCHAR(128),
  account_number VARCHAR(64),
  period_from VARCHAR(10),
  period_to VARCHAR(10),
  parse_status VARCHAR(16) NOT NULL CHECK (parse_status IN ('parsed','failed')),
  parse_error TEXT,
  warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_credits INTEGER NOT NULL DEFAULT 0,
  new_count INTEGER NOT NULL DEFAULT 0,
  duplicate_count INTEGER NOT NULL DEFAULT 0,
  uploaded_by VARCHAR(64),
  uploaded_by_name VARCHAR(255),
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- The same file cannot be loaded twice (created by ensureBankStatementSchema after old duplicate records are removed).
CREATE INDEX IF NOT EXISTS idx_bank_statement_uploads_inst ON bank_statement_uploads (institution_id, uploaded_at DESC);
CREATE INDEX IF NOT EXISTS idx_bank_statement_uploads_month ON bank_statement_uploads (institution_id, fee_month);

CREATE TABLE IF NOT EXISTS bank_statement_transactions (
  id VARCHAR(64) PRIMARY KEY,
  institution_id VARCHAR(64) NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  upload_id VARCHAR(64) NOT NULL REFERENCES bank_statement_uploads(id) ON DELETE CASCADE,
  row_index INTEGER NOT NULL DEFAULT 0,
  fingerprint CHAR(64) NOT NULL,
  txn_date VARCHAR(10) NOT NULL,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  description TEXT NOT NULL DEFAULT '',
  reference VARCHAR(255),
  balance NUMERIC(16,2),
  raw JSONB NOT NULL DEFAULT '{}'::jsonb,
  status VARCHAR(16) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','assigned','applied','ignored','duplicate','deposit')),
  duplicate_of VARCHAR(64),
  student_id VARCHAR(64),
  assigned_by VARCHAR(64),
  assigned_by_name VARCHAR(255),
  assigned_at TIMESTAMPTZ,
  ignore_reason TEXT,
  ignored_by VARCHAR(64),
  ignored_at TIMESTAMPTZ,
  collection_id VARCHAR(64),
  payment_txn_id VARCHAR(64),
  voucher_id VARCHAR(64),
  dues_amount NUMERIC(14,2),
  fine_amount NUMERIC(14,2),
  payment_mode VARCHAR(16) CHECK (payment_mode IN ('BankDeposit','OnlineTransfer','SchoolCashier')),
  applied_by VARCHAR(64),
  applied_by_name VARCHAR(255),
  applied_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_bst_assigned_has_student CHECK (status <> 'assigned' OR student_id IS NOT NULL),
  CONSTRAINT chk_bst_applied_has_links CHECK (status <> 'applied' OR (student_id IS NOT NULL AND collection_id IS NOT NULL))
);
-- One live row per bank transaction, system-wide for the institution. 'duplicate' rows only record that a
-- later upload contained the same transaction again, so they are outside the uniqueness rule.
CREATE UNIQUE INDEX IF NOT EXISTS uq_bank_statement_txn_fingerprint
  ON bank_statement_transactions (institution_id, fingerprint) WHERE status <> 'duplicate';
CREATE INDEX IF NOT EXISTS idx_bank_statement_txn_upload ON bank_statement_transactions (upload_id, status);
CREATE INDEX IF NOT EXISTS idx_bank_statement_txn_student ON bank_statement_transactions (institution_id, student_id);
CREATE INDEX IF NOT EXISTS idx_bank_statement_txn_collection ON bank_statement_transactions (institution_id, collection_id);

CREATE TABLE IF NOT EXISTS bank_statement_fragments (
  id BIGSERIAL PRIMARY KEY,
  institution_id VARCHAR(64) NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  student_id VARCHAR(64) NOT NULL,
  fragment VARCHAR(60) NOT NULL,
  kind VARCHAR(8) NOT NULL CHECK (kind IN ('word','phrase','number','masked')),
  hits INTEGER NOT NULL DEFAULT 1,
  source_txn_id VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_bank_statement_fragment ON bank_statement_fragments (institution_id, student_id, fragment);
CREATE INDEX IF NOT EXISTS idx_bank_statement_fragment_lookup ON bank_statement_fragments (institution_id, fragment);
CREATE INDEX IF NOT EXISTS idx_bank_statement_fragment_trgm ON bank_statement_fragments USING GIN (fragment gin_trgm_ops);

-- A bank credit that is one deposit of the school cashier's cash: it covers the SchoolCashier payments of one collection date.
-- A payment can be part of one deposit only. Nothing is posted by this link: the payments already exist.
CREATE TABLE IF NOT EXISTS bank_statement_deposit_links (
  institution_id VARCHAR(64) NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  bank_txn_id VARCHAR(64) NOT NULL REFERENCES bank_statement_transactions(id) ON DELETE CASCADE,
  payment_txn_id VARCHAR(64) NOT NULL,
  linked_by VARCHAR(64),
  linked_by_name VARCHAR(255),
  linked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (institution_id, payment_txn_id)
);
CREATE INDEX IF NOT EXISTS idx_bs_deposit_links_bank ON bank_statement_deposit_links (institution_id, bank_txn_id);

-- Append-only history of every assignment decision.
CREATE TABLE IF NOT EXISTS bank_statement_events (
  id BIGSERIAL PRIMARY KEY,
  institution_id VARCHAR(64) NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  upload_id VARCHAR(64),
  txn_id VARCHAR(64),
  action VARCHAR(24) NOT NULL,
  from_student_id VARCHAR(64),
  to_student_id VARCHAR(64),
  user_id VARCHAR(64),
  user_name VARCHAR(255),
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_bank_statement_events_txn ON bank_statement_events (institution_id, txn_id);
CREATE INDEX IF NOT EXISTS idx_bank_statement_events_upload ON bank_statement_events (institution_id, upload_id, at DESC);
`;

export interface SchemaRunner {
  query(text: string): Promise<unknown>;
}

let ready = false;

/** Receipts posted from a statement carry source = 'bank' (shown as "Bank Statement"). Tags the ones posted before that existed. Safe to repeat. */
export async function backfillCollectionSource(db: SchemaRunner): Promise<void> {
  await db.query(`
    ALTER TABLE collections ADD COLUMN IF NOT EXISTS source VARCHAR(16);
    CREATE INDEX IF NOT EXISTS idx_bst_collection ON bank_statement_transactions (collection_id) WHERE collection_id IS NOT NULL;
    UPDATE collections SET source = 'bank'
     WHERE source IS NULL AND id IN (SELECT collection_id FROM bank_statement_transactions WHERE collection_id IS NOT NULL);
  `);
}

/**
 * Upload policy columns, and a one-time move of older rows onto the new transaction identity (account + date + amount + balance).
 * Safe to repeat: rows already on version 2 are left alone, and a row whose new identity would collide with another is kept as it was.
 * Keep the hashed text in step with fingerprintBase() in fingerprint.ts.
 */
export async function upgradeUploadPolicy(db: SchemaRunner): Promise<void> {
  await db.query(`
    ALTER TABLE bank_statement_uploads ADD COLUMN IF NOT EXISTS bank_account_id VARCHAR(64);
    ALTER TABLE bank_statement_uploads ADD COLUMN IF NOT EXISTS opening_balance NUMERIC(16,2);
    ALTER TABLE bank_statement_uploads ADD COLUMN IF NOT EXISTS closing_balance NUMERIC(16,2);
    ALTER TABLE bank_statement_uploads ADD COLUMN IF NOT EXISTS first_balance NUMERIC(16,2);
    ALTER TABLE bank_statement_uploads ADD COLUMN IF NOT EXISTS debit_total NUMERIC(16,2);
    ALTER TABLE bank_statement_uploads ADD COLUMN IF NOT EXISTS credit_total NUMERIC(16,2);
    ALTER TABLE bank_statement_uploads ADD COLUMN IF NOT EXISTS row_count INTEGER;
    ALTER TABLE bank_statement_uploads ADD COLUMN IF NOT EXISTS chain_status VARCHAR(16);
    ALTER TABLE bank_statement_uploads ADD COLUMN IF NOT EXISTS file_format VARCHAR(8);
    ALTER TABLE bank_statement_transactions ADD COLUMN IF NOT EXISTS fp_version SMALLINT NOT NULL DEFAULT 1;
    CREATE INDEX IF NOT EXISTS idx_bank_statement_uploads_account ON bank_statement_uploads (institution_id, bank_account_id);
  `);
  // Older uploads carry no account: when the school has exactly one active bank account they belong to it.
  await db.query(`
    UPDATE bank_statement_uploads u
       SET bank_account_id = (SELECT b.id FROM bank_accounts b WHERE b.institution_id = u.institution_id AND b.active = TRUE LIMIT 1)
     WHERE u.bank_account_id IS NULL AND u.opening_balance IS NULL
       AND (SELECT COUNT(*) FROM bank_accounts b WHERE b.institution_id = u.institution_id AND b.active = TRUE) = 1;
  `);
  await db.query(`
    WITH calc AS (
      SELECT t.id, t.institution_id,
             encode(sha256(convert_to('v2|' || COALESCE(u.bank_account_id, '') || '|' || t.txn_date || '|' ||
                    round(t.amount * 100)::bigint || '|' || round(t.balance * 100)::bigint || '|1', 'UTF8')), 'hex') AS fp
        FROM bank_statement_transactions t
        JOIN bank_statement_uploads u ON u.id = t.upload_id
       WHERE t.fp_version = 1 AND t.balance IS NOT NULL AND t.status <> 'duplicate'
    ), uniq AS (
      SELECT institution_id, fp FROM calc GROUP BY institution_id, fp HAVING COUNT(*) = 1
    )
    UPDATE bank_statement_transactions t
       SET fingerprint = c.fp, fp_version = 2
      FROM calc c
     WHERE c.id = t.id
       AND EXISTS (SELECT 1 FROM uniq q WHERE q.institution_id = c.institution_id AND q.fp = c.fp)
       AND NOT EXISTS (SELECT 1 FROM bank_statement_transactions x
                        WHERE x.institution_id = t.institution_id AND x.fingerprint = c.fp AND x.status <> 'duplicate');
  `);
}

export async function ensureBankStatementSchema(db: SchemaRunner): Promise<void> {
  if (ready) return;
  // pg_trgm is created by the main schema; repeating it is harmless and lets this run standalone.
  await db.query(`CREATE EXTENSION IF NOT EXISTS pg_trgm;`);
  // Upgrade from earlier versions, in this order: drop duplicate-file upload records (they only held 'duplicate' rows),
  // drop the retired column, clear files nothing points to, then enforce one parsed upload per file.
  await db.query(`
    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'bank_statement_uploads' AND column_name = 'exact_duplicate_of') THEN
        DELETE FROM bank_statement_events WHERE upload_id IN (SELECT id FROM bank_statement_uploads WHERE exact_duplicate_of IS NOT NULL);
        DELETE FROM bank_statement_uploads WHERE exact_duplicate_of IS NOT NULL;
        ALTER TABLE bank_statement_uploads DROP COLUMN exact_duplicate_of;
      END IF;
    END $$;
  `);
  // Databases created before the 'deposit' status: widen the status check once.
  await db.query(`
    DO $$ DECLARE c text; BEGIN
      IF to_regclass('bank_statement_transactions') IS NOT NULL THEN
        SELECT conname INTO c FROM pg_constraint
         WHERE conrelid = 'bank_statement_transactions'::regclass AND contype = 'c'
           AND pg_get_constraintdef(oid) LIKE '%''ignored''%' AND pg_get_constraintdef(oid) NOT LIKE '%''deposit''%';
        IF c IS NOT NULL THEN
          EXECUTE format('ALTER TABLE bank_statement_transactions DROP CONSTRAINT %I', c);
          ALTER TABLE bank_statement_transactions ADD CONSTRAINT bank_statement_transactions_status_check
            CHECK (status IN ('pending','assigned','applied','ignored','duplicate','deposit'));
        END IF;
      END IF;
    END $$;
  `);
  await db.query(BANK_STATEMENT_SCHEMA_SQL);
  await db.query(`
    DELETE FROM bank_statement_files f WHERE NOT EXISTS (SELECT 1 FROM bank_statement_uploads u WHERE u.file_id = f.id);
    CREATE UNIQUE INDEX IF NOT EXISTS uq_bank_statement_upload_hash ON bank_statement_uploads (institution_id, file_hash) WHERE parse_status = 'parsed';
    CREATE INDEX IF NOT EXISTS idx_bank_statement_fragment_source ON bank_statement_fragments (source_txn_id);
  `);
  await backfillCollectionSource(db);
  await upgradeUploadPolicy(db);
  await db.query(`
    ALTER TABLE bank_statement_transactions ADD COLUMN IF NOT EXISTS dues_amount NUMERIC(14,2);
    ALTER TABLE bank_statement_transactions ADD COLUMN IF NOT EXISTS fine_amount NUMERIC(14,2);
    ALTER TABLE bank_statement_transactions ADD COLUMN IF NOT EXISTS payment_mode VARCHAR(16) CHECK (payment_mode IN ('BankDeposit','OnlineTransfer','SchoolCashier'));
    ALTER TABLE bank_statement_transactions ADD COLUMN IF NOT EXISTS matched_via VARCHAR(8);
    ALTER TABLE bank_statement_transactions ADD COLUMN IF NOT EXISTS matched_voucher_no VARCHAR(64);
  `);
  ready = true;
}

/** Test helper: forget that the schema was created (a new test database needs it again). */
export function resetSchemaFlagForTests(): void {
  ready = false;
}
