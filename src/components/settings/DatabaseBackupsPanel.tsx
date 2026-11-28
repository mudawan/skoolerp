import React, { useState, useEffect, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import {
  subscribeDbStatus,
  checkBackendHealth,
  fetchServerState,
  apiFetchAuditSummary,
  apiPurgeAuditLogs,
  DbStatus,
} from '../../services/apiSync';
import { THEME_COLOR_PRESETS } from '../../utils/themeConfig';
import {
  Database,
  Download,
  Upload,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
} from 'lucide-react';
import { useEscapeKey } from '../../hooks/useEscapeKey';

export const DatabaseBackupsPanel: React.FC = () => {
  const {
    students,
    families,
    classes,
    buses,
    stops,
    templates,
    vouchers,
    collections,
    transactions,
    bankAccounts,
    themeConfig,
    hasPermission,
    auditRetentionMonths,
    setAuditRetentionMonths,
    showToast,
  } = useApp();

  const preset = THEME_COLOR_PRESETS[themeConfig?.color || 'teal'] || THEME_COLOR_PRESETS.teal;

  const [dbStatus, setDbStatus] = useState<DbStatus>({
    isConnected: true,
    engine: 'postgres',
    revision: 1,
    activePeers: 1,
  });

  const [isRefreshing, setIsRefreshing] = useState(false);

  // Audit log size + retention (the logs themselves live on the server)
  const [auditTotal, setAuditTotal] = useState<number | null>(null);
  const [purgeMonths, setPurgeMonths] = useState(6);
  const [purgePreview, setPurgePreview] = useState<number | null>(null);
  const [isPurging, setIsPurging] = useState(false);

  useEffect(() => {
    apiFetchAuditSummary({}).then((r) => setAuditTotal(r ? r.total : null));
  }, []);

  const previewPurge = async () => {
    const r = await apiPurgeAuditLogs(purgeMonths, true);
    if (r.success) setPurgePreview(r.count);
    else showToast(r.error || 'Could not count entries.', 'error');
  };

  const confirmPurge = async () => {
    setIsPurging(true);
    const r = await apiPurgeAuditLogs(purgeMonths, false);
    setIsPurging(false);
    setPurgePreview(null);
    if (r.success) {
      showToast(`Purged ${r.count} audit log entr${r.count === 1 ? 'y' : 'ies'}.`);
      apiFetchAuditSummary({}).then((x) => setAuditTotal(x ? x.total : null));
    } else {
      showToast(r.error || 'Purge failed.', 'error');
    }
  };

  // Restore state
  const [selectedBackupFile, setSelectedBackupFile] = useState<File | null>(null);
  const [parsedBackupData, setParsedBackupData] = useState<any | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreSuccess, setRestoreSuccess] = useState(false);
  const [showRestoreConfirm, setShowRestoreConfirm] = useState(false);
  useEscapeKey(() => setShowRestoreConfirm(false), showRestoreConfirm && !isRestoring);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void checkBackendHealth();

    const unsubscribe = subscribeDbStatus((newStatus) => {
      setDbStatus(newStatus);
    });

    return () => {
      unsubscribe();
    };
  }, []);

  const handleManualSync = async () => {
    setIsRefreshing(true);
    try {
      await checkBackendHealth();
      const res = await fetchServerState();
      if (res?.success) {
        setDbStatus((prev) => ({
          ...prev,
          revision: res.revision || prev.revision,
          isConnected: true,
        }));
      }
    } finally {
      setTimeout(() => setIsRefreshing(false), 400);
    }
  };

  // How many rows of each kind a backup file holds. New-format files carry per-table counts;
  // files made by older versions list their records under fixed names.
  const backupCount = (data: any, table: string, legacyKey?: string): number => {
    if (!data) return 0;
    if (data.counts && typeof data.counts[table] === 'number') return data.counts[table];
    const legacy = data[legacyKey || table];
    return Array.isArray(legacy) ? legacy.length : 0;
  };
  const backupTableList = (data: any): Array<[string, number]> =>
    data?.counts ? Object.entries(data.counts as Record<string, number>).filter(([, n]) => n > 0).sort((a, b) => a[0].localeCompare(b[0])) : [];

  const handleDownloadBackup = () => {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const fileName = `skooler_backup_${timestamp}.json`;

    // Download directly from the authoritative API endpoint or generate client payload
    window.location.href = '/api/backup/export';

  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    setParseError(null);
    setRestoreSuccess(false);
    const file = e.target.files?.[0];
    if (!file) return;

    setSelectedBackupFile(file);
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const json = JSON.parse(event.target?.result as string);
        if (!json || typeof json !== 'object') {
          throw new Error('Invalid JSON format');
        }
        if (json.format === 'skooler-backup' && !json.tables) throw new Error('This backup file is incomplete.');
        setParsedBackupData(json);
      } catch (err: any) {
        setParseError('Failed to parse backup file: ' + (err?.message || 'Invalid JSON'));
        setParsedBackupData(null);
      }
    };
    reader.readAsText(file);
  };

  const executeRestore = async () => {
    if (!parsedBackupData) return;
    setIsRestoring(true);
    setParseError(null);

    try {
      const res = await fetch('/api/backup/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsedBackupData),
      });

      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const result = await res.json();
      if (!result.success) throw new Error(result.error || 'Restore failed');

      setRestoreSuccess(true);
      setShowRestoreConfirm(false);
      setSelectedBackupFile(null);
      setParsedBackupData(null);

      // Trigger rehydration
      const fresh = await fetchServerState();
      if (fresh?.data) {
        window.location.reload();
      }
    } catch (err: any) {
      setParseError('Restore error: ' + (err?.message || 'Server rejected backup'));
    } finally {
      setIsRestoring(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Connection status. Server and database details belong to the platform owner, not to schools. */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            style={{ backgroundColor: `${preset.primaryColor}15`, color: preset.primaryColor }}
            className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border border-slate-200/60"
          >
            <Database className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900">Connection</h3>
            <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
              {dbStatus.isConnected ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 text-rose-500" />
              )}
              {dbStatus.isConnected ? 'Connected. Your records are saved on the server as you work.' : 'Not connected. Changes are paused until the connection returns.'}
            </p>
          </div>
        </div>
        <button
          id="btn-manual-db-sync"
          type="button"
          onClick={handleManualSync}
          disabled={isRefreshing}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200/80 bg-slate-50 text-slate-700 hover:bg-slate-100 text-xs font-semibold shadow-2xs transition cursor-pointer self-start sm:self-auto shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-teal-600' : ''}`} />
          <span>{isRefreshing ? 'Checking...' : 'Check connection'}</span>
        </button>
      </div>

      {/* 2. Backup & Disaster Recovery Operations */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Export Backup Card */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center border border-teal-100">
                <ArrowDownToLine className="w-4 h-4" />
              </div>
              <div>
                <h4 className="font-bold text-slate-900 text-sm">Download Database Backup</h4>
                <p className="text-xs text-slate-500">
                  Complete copy of everything this school owns: students, fees, collections, bank statements, user accounts, settings and history. Keep the file safe: it contains password hashes.
                </p>
              </div>
            </div>

            <div className="bg-slate-50 rounded-xl p-3 border border-slate-200/60 text-xs space-y-1.5">
              <div className="font-semibold text-slate-700 flex items-center justify-between pb-1 border-b border-slate-200/60">
                <span>Dataset Contents</span>
                <span className="text-teal-700 font-bold">Ready for Export</span>
              </div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-slate-600">
                <div>• Students: <strong className="text-slate-800">{students.length}</strong></div>
                <div>• Families: <strong className="text-slate-800">{families.length}</strong></div>
                <div>• Classes: <strong className="text-slate-800">{classes.length}</strong></div>
                <div>• Vouchers: <strong className="text-slate-800">{vouchers.length}</strong></div>
                <div>• Collections: <strong className="text-slate-800">{collections.length}</strong></div>
                <div>• Audit Logs: <strong className="text-slate-800">{auditTotal === null ? '…' : auditTotal}</strong></div>
              </div>
            </div>
          </div>

          <button
            id="btn-download-db-backup"
            type="button"
            onClick={handleDownloadBackup}
            style={{ backgroundColor: preset.primaryColor }}
            className="w-full flex items-center justify-center gap-2 text-white font-bold py-2.5 px-4 rounded-xl text-xs shadow-xs hover:opacity-95 transition cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Generate & Download Backup (.json)</span>
          </button>
        </div>

        {/* Restore Backup Card */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center border border-indigo-100">
                <ArrowUpFromLine className="w-4 h-4" />
              </div>
              <div>
                <h4 className="font-bold text-slate-900 text-sm">Restore Database from Backup</h4>
                <p className="text-xs text-slate-500">
                  Upload a previously saved `.json` snapshot to recover or migrate data.
                </p>
              </div>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              onChange={handleFileSelect}
              className="hidden"
            />

            {!selectedBackupFile ? (
              <div
                onClick={() => fileInputRef.current?.click()}
                className="border-2 border-dashed border-slate-200 hover:border-indigo-400 rounded-xl p-4 text-center cursor-pointer transition bg-slate-50/50 hover:bg-indigo-50/20"
              >
                <Upload className="w-6 h-6 text-slate-400 mx-auto mb-1.5" />
                <span className="text-xs font-semibold text-indigo-700">Click to browse backup file</span>
                <p className="text-[11px] text-slate-400 mt-0.5">Supports Skooler JSON export files</p>
              </div>
            ) : (
              <div className="bg-indigo-50/60 rounded-xl p-3 border border-indigo-200/60 text-xs space-y-2">
                <div className="flex items-center justify-between">
                  <div className="font-semibold text-indigo-900 truncate max-w-[200px]">
                    {selectedBackupFile.name}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedBackupFile(null);
                      setParsedBackupData(null);
                      setParseError(null);
                    }}
                    className="text-indigo-600 hover:text-indigo-900 text-[11px] font-bold"
                  >
                    Change
                  </button>
                </div>

                {parsedBackupData && (
                  <div className="grid grid-cols-2 gap-1 text-[11px] text-indigo-800 border-t border-indigo-200/60 pt-1.5">
                    <div>Students: <strong>{backupCount(parsedBackupData, 'students')}</strong></div>
                    <div>Vouchers: <strong>{backupCount(parsedBackupData, 'vouchers')}</strong></div>
                    <div>Collections: <strong>{backupCount(parsedBackupData, 'collections')}</strong></div>
                    <div>Users: <strong>{backupCount(parsedBackupData, 'users')}</strong></div>
                    <div>Bank statement entries: <strong>{backupCount(parsedBackupData, 'bank_statement_transactions')}</strong></div>
                    <div>Audit logs: <strong>{backupCount(parsedBackupData, 'audit_logs', 'auditLogs')}</strong></div>
                  </div>
                )}
              </div>
            )}

            {parseError && (
              <div className="flex items-center gap-2 p-2.5 rounded-lg bg-rose-50 text-rose-700 text-xs border border-rose-200">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{parseError}</span>
              </div>
            )}

            {restoreSuccess && (
              <div className="flex items-center gap-2 p-2.5 rounded-lg bg-emerald-50 text-emerald-700 text-xs border border-emerald-200">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Database restored successfully! Reloading...</span>
              </div>
            )}
          </div>

          <button
            id="btn-restore-db-backup"
            type="button"
            disabled={!parsedBackupData || isRestoring}
            onClick={() => setShowRestoreConfirm(true)}
            className="w-full flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 disabled:pointer-events-none text-white font-bold py-2.5 px-4 rounded-xl text-xs shadow-xs transition cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            <span>{isRestoring ? 'Restoring Database...' : 'Restore Selected Backup'}</span>
          </button>
        </div>
      </div>

      {/* Audit Log Retention */}
      {hasPermission('settings.manage') && (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 space-y-4">
          <div>
            <h4 className="font-bold text-slate-900 text-sm">Audit Log Retention</h4>
            <p className="text-xs text-slate-500">
              Older activity entries are removed automatically (checked at server start and daily). Security, restore and
              cleanup entries are always kept. Currently stored: <strong>{auditTotal === null ? '…' : auditTotal}</strong> entries.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label htmlFor="select-audit-retention" className="font-semibold text-slate-700">
              Keep audit logs for
            </label>
            <select
              id="select-audit-retention"
              value={auditRetentionMonths}
              onChange={async (e) => {
                const res = await setAuditRetentionMonths(Number(e.target.value));
                if (!res.success) showToast(res.error || 'Could not save the retention period. Nothing was changed.', 'error');
              }}
              className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
            >
              {[3, 6, 12, 24].map((m) => (
                <option key={m} value={m}>
                  {m} months
                </option>
              ))}
              {![0, 3, 6, 12, 24].includes(auditRetentionMonths) && (
                <option value={auditRetentionMonths}>{auditRetentionMonths} months</option>
              )}
              <option value={0}>Keep forever</option>
            </select>
          </div>
          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-3 text-xs">
            <span className="font-semibold text-slate-700">Purge now: entries older than</span>
            <select
              id="select-audit-purge-months"
              value={purgeMonths}
              onChange={(e) => {
                setPurgeMonths(Number(e.target.value));
                setPurgePreview(null);
              }}
              className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800 focus:outline-none"
            >
              {[1, 3, 6, 12, 24].map((m) => (
                <option key={m} value={m}>
                  {m} month{m === 1 ? '' : 's'}
                </option>
              ))}
            </select>
            {purgePreview === null ? (
              <button
                type="button"
                id="btn-audit-purge-preview"
                onClick={previewPurge}
                className="px-3 py-1.5 border border-rose-200 text-rose-700 hover:bg-rose-50 font-bold rounded-xl cursor-pointer"
              >
                Count entries
              </button>
            ) : (
              <>
                <span className="text-slate-600">
                  <strong>{purgePreview}</strong> entr{purgePreview === 1 ? 'y' : 'ies'} will be permanently deleted.
                </span>
                <button
                  type="button"
                  id="btn-audit-purge-confirm"
                  disabled={isPurging || purgePreview === 0}
                  onClick={confirmPurge}
                  className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-bold rounded-xl cursor-pointer"
                >
                  {isPurging ? 'Purging…' : 'Delete them'}
                </button>
                <button
                  type="button"
                  onClick={() => setPurgePreview(null)}
                  className="px-3 py-1.5 text-slate-600 hover:bg-slate-100 font-semibold rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Restore Confirmation Modal */}
      {showRestoreConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3 text-amber-600 pb-2 border-b border-slate-100">
              <div className="w-10 h-10 rounded-full bg-amber-50 flex items-center justify-center shrink-0 border border-amber-200">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-base">Confirm Database Restore</h3>
                <p className="text-xs text-slate-500">Destructive Replacement Operation</p>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Restoring will <strong>replace all existing records</strong> in the current database with the records from the uploaded backup file.
            </p>

            <div className="bg-amber-50 border border-amber-200/80 rounded-xl p-3 text-xs text-amber-800 space-y-1">
              <div className="font-bold">Backup Summary:</div>
              <div>• Students to load: {backupCount(parsedBackupData, 'students')}</div>
              <div>• Fee Vouchers to load: {backupCount(parsedBackupData, 'vouchers')}</div>
              <div>• Collections to load: {backupCount(parsedBackupData, 'collections')}</div>
              {parsedBackupData?.format === 'skooler-backup' ? (
                <>
                  <div>• Bank statement entries to load: {backupCount(parsedBackupData, 'bank_statement_transactions')}</div>
                  <div>• User accounts to load: {backupCount(parsedBackupData, 'users')}</div>
                  <div className="pt-1 text-[11px] text-amber-700">
                    Saved {parsedBackupData.exportedAt ? new Date(parsedBackupData.exportedAt).toLocaleString() : ''}. Everything the school owns is replaced, in one step: if anything cannot be restored, nothing is changed.
                  </div>
                  {backupTableList(parsedBackupData).length > 0 && (
                    <details className="text-[11px] text-amber-800 pt-0.5">
                      <summary className="cursor-pointer font-semibold">All {backupTableList(parsedBackupData).length} record types</summary>
                      <div className="grid grid-cols-2 gap-x-3 pt-1">
                        {backupTableList(parsedBackupData).map(([t, n]) => (
                          <div key={t} className="truncate">{t.replace(/_/g, ' ')}: <strong>{n}</strong></div>
                        ))}
                      </div>
                    </details>
                  )}
                </>
              ) : (
                <div className="pt-1 text-[11px] text-amber-700">
                  This file was made by an older version and does not include bank statements or user accounts. Those are left as they are.
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowRestoreConfirm(false)}
                className="px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 rounded-xl transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={executeRestore}
                disabled={isRestoring}
                className="px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl shadow-xs transition cursor-pointer"
              >
                {isRestoring ? 'Restoring...' : 'Yes, Replace & Restore'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
