import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Ban,
  Banknote,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Download,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Landmark,
  Loader2,
  Lock,
  RotateCcw,
  Search,
  QrCode,
  Tag,
  Trash2,
  Undo2,
  Upload,
  User,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { StudentAvatar } from '../../components/StudentAvatar';
import { BankScanModal } from './BankScanModal';
import { CashierDepositModal } from './CashierDepositModal';
import { ConfirmModal } from '../../components/ConfirmModal';
import { SortableTh } from '../../components/SortableTh';
import { useSortState } from '../../hooks/useTableSort';
import { THEME_COLOR_PRESETS } from '../../utils/themeConfig';
import { formatCurrency, formatMonthName } from '../../utils/feeMath';
import { bsApi, fileToBase64 } from './api';
import {
  sortStatementRows,
  type ApplyPreview,
  type CashierUndeposited,
  type DeletePlan,
  type PaymentMode,
  type StatementTxRow,
  type StatementTxSortField,
  type StatementUploadSummary,
  type Suggestion,
} from './shared';
import { NumericInput } from '../../components/NumericInput';

type Tab = 'open' | 'applied' | 'deposit' | 'ignored';

const isTyping = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
};

const CHAIN_LABEL: Record<string, string> = {
  first: 'First statement',
  continues: 'Continues previous',
  overlaps: 'Overlaps previous',
  'catch-up': 'Catch-up',
  within: 'Within loaded period',
};

export const BankStatementsView: React.FC = () => {
  const { activeMonth, isMonthLocked, showToast, refreshFromServer, themeConfig, currentUser, bankAccounts } = useApp();
  const preset = THEME_COLOR_PRESETS[themeConfig?.color || 'teal'] || THEME_COLOR_PRESETS.teal;
  const locked = isMonthLocked(activeMonth);

  const [uploads, setUploads] = useState<StatementUploadSummary[]>([]);
  const [loadingUploads, setLoadingUploads] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [uploadToDelete, setUploadToDelete] = useState<StatementUploadSummary | null>(null);
  const [deletePlan, setDeletePlan] = useState<DeletePlan | null>(null);
  const [deleteCanReverse, setDeleteCanReverse] = useState(true);
  const [deletePlanLoading, setDeletePlanLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  // Screen data is only ever replaced by what the server returns (the loaders below). One write at a time, so the
  // screen never shows a state the database has not confirmed yet.
  const writing = useRef(false);

  // Filter uploads exclusively to the active billing month from the vertical sidebar
  const displayedUploads = useMemo(() => {
    return uploads.filter((u) => !u.feeMonth || u.feeMonth === activeMonth);
  }, [uploads, activeMonth]);

  // Upload form
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<{ message: string; warnings: string[]; problems?: string[] } | null>(null);
  const [showAllProblems, setShowAllProblems] = useState(false);
  // The bank account the next statement belongs to (statements chain by balance per account).
  const activeAccounts = useMemo(() => (bankAccounts || []).filter((a) => a.active), [bankAccounts]);
  const [bankAccountId, setBankAccountId] = useState('');
  useEffect(() => {
    if (activeAccounts.length === 0) return setBankAccountId('');
    if (!activeAccounts.some((a) => a.id === bankAccountId)) setBankAccountId((activeAccounts.find((a) => a.isDefault) || activeAccounts[0]).id);
  }, [activeAccounts, bankAccountId]);
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);

  // Workspace
  const [tab, setTab] = useState<Tab>('open');
  const [rows, setRows] = useState<StatementTxRow[]>([]);
  const [suggestions, setSuggestions] = useState<Record<string, Suggestion[]>>({});
  const [loadingRows, setLoadingRows] = useState(false);
  const [focus, setFocus] = useState(0);
  const [busyTx, setBusyTx] = useState<string | null>(null);
  const [filterText, setFilterText] = useState('');
  const { sort, toggleSort } = useSortState();
  const handleHeaderSort = useCallback(
    (key: string) => {
      toggleSort(key);
      setFocus(0);
    },
    [toggleSort]
  );

  // Picker drawer
  const [pickerTx, setPickerTx] = useState<StatementTxRow | null>(null);
  const [pickerQ, setPickerQ] = useState('');
  const [pickerResults, setPickerResults] = useState<Suggestion[]>([]);
  const [scanTx, setScanTx] = useState<StatementTxRow | null>(null);
  const [pickerActive, setPickerActive] = useState(0);
  const [pickerLoading, setPickerLoading] = useState(false);
  const pickerSeq = useRef(0);

  // Ignore prompt + apply dialog
  const [depositTx, setDepositTx] = useState<StatementTxRow | null>(null);
  const [undeposited, setUndeposited] = useState<CashierUndeposited | null>(null);
  const [ignoreTx, setIgnoreTx] = useState<StatementTxRow | null>(null);
  const [ignoreReason, setIgnoreReason] = useState('');
  const [applyOpen, setApplyOpen] = useState(false);
  const [preview, setPreview] = useState<ApplyPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);

  const selected = useMemo(() => uploads.find((u) => u.id === selectedId) || null, [uploads, selectedId]);

  // Keep selectedId pointing to a valid item in displayedUploads
  useEffect(() => {
    if (displayedUploads.length > 0) {
      if (!selectedId || !displayedUploads.some((u) => u.id === selectedId)) {
        setSelectedId(displayedUploads[0].id);
      }
    } else {
      setSelectedId(null);
    }
  }, [displayedUploads, selectedId]);

  // ------------------------------------------------------------------ loading
  const loadUploads = useCallback(async () => {
    const r = await bsApi.uploads();
    if (r.success) {
      setUploads(r.uploads);
    } else {
      showToast(r.error, 'error');
    }
    setLoadingUploads(false);
  }, [showToast]);

  useEffect(() => {
    void loadUploads();
  }, [loadUploads]);

  const loadRows = useCallback(
    async (id: string, which: Tab, quiet = false) => {
      if (!quiet) setLoadingRows(true);
      const r = await bsApi.transactions(id, which);
      if (r.success) setRows(r.transactions);
      else showToast(r.error, 'error');
      if (which === 'open') {
        const s = await bsApi.suggestions(id);
        if (s.success) setSuggestions(s.suggestions);
      }
      const dep = await bsApi.undeposited();
      if (dep.success) setUndeposited(dep.undeposited);
      setLoadingRows(false);
    },
    [showToast]
  );

  useEffect(() => {
    if (selectedId) {
      setFocus(0);
      void loadRows(selectedId, tab);
    } else {
      setRows([]);
    }
  }, [selectedId, tab, loadRows]);

  const reloadAll = useCallback(async () => {
    if (!selectedId) return;
    await Promise.all([loadUploads(), loadRows(selectedId, tab, true)]);
  }, [selectedId, tab, loadUploads, loadRows]);

  /** Runs one write to completion; a second write started meanwhile is ignored (returns undefined). */
  const exclusive = async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    if (writing.current) return undefined;
    writing.current = true;
    try {
      return await fn();
    } finally {
      writing.current = false;
    }
  };

  // ------------------------------------------------------------------ upload
  const doUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploadError(null);
    setShowAllProblems(false);
    if (!/\.(xlsx|csv)$/i.test(file.name)) {
      setUploadError({
        message: `Only Excel (.xlsx) and CSV (.csv) statements are accepted. "${file.name}" was not uploaded. Export the statement from the bank portal as Excel or CSV.`,
        warnings: [],
      });
      if (fileRef.current) fileRef.current.value = '';
      return;
    }
    if (activeAccounts.length > 1 && !bankAccountId) {
      setUploadError({ message: 'Choose the bank account this statement is for.', warnings: [] });
      return;
    }
    if (isMonthLocked(activeMonth)) {
      setUploadError({
        message: `Fee books for ${formatMonthName(activeMonth)} are locked. Ingestion of new statements is disabled.`,
        warnings: [],
      });
      return;
    }
    setUploading(true);
    try {
      const r = await bsApi.upload({
        filename: file.name,
        mimeType: file.type || '',
        contentBase64: await fileToBase64(file),
        feeMonth: activeMonth,
        bankAccountId: bankAccountId || undefined,
      });
      if (!r.success) {
        // A refused file is not stored anywhere; the card says what to fix.
        setUploadError({ message: r.error, warnings: [], problems: r.problems });
        return;
      }
      await loadUploads();
      setTab('open');
      setSelectedId(r.upload.id);
      showToast(
        r.upload.newCount > 0
          ? `${r.upload.newCount} new credit${r.upload.newCount === 1 ? '' : 's'} ready to match` +
              (r.upload.duplicateCount ? ` (${r.upload.duplicateCount} duplicate${r.upload.duplicateCount === 1 ? '' : 's'} skipped)` : '')
          : 'No new credit transactions — all items in this statement were already known.',
        r.upload.newCount > 0 ? 'success' : 'info'
      );
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  // ------------------------------------------------------------------ delete upload
  // Opening the dialog asks the server what the delete would do (reversal included); nothing changes until the
  // server confirms the delete itself, and then everything on screen is reloaded from the database.
  const askDelete = async (u: StatementUploadSummary) => {
    setUploadToDelete(u);
    setDeletePlan(null);
    setDeleteError(null);
    setDeletePlanLoading(true);
    const r = await bsApi.deletePreview(u.id);
    setDeletePlanLoading(false);
    if (r.success) {
      setDeletePlan(r.plan);
      setDeleteCanReverse(r.canReverse);
    } else {
      setDeleteError(r.error || 'Could not check what deleting this statement would do.');
    }
  };

  const closeDelete = () => {
    if (deleting) return;
    setUploadToDelete(null);
    setDeletePlan(null);
    setDeleteError(null);
  };

  const confirmDeleteUpload = async () => {
    if (!uploadToDelete || deleting) return;
    const filename = uploadToDelete.filename;
    setDeleting(true);
    setDeleteError(null);
    const r = await exclusive(() => bsApi.deleteUpload(uploadToDelete.id));
    setDeleting(false);
    if (!r) return;
    if (!r.success) {
      setDeleteError(r.error || 'The server did not delete the statement. Nothing was changed.');
      return;
    }
    setUploadToDelete(null);
    setDeletePlan(null);
    const rv = r.result;
    showToast(
      rv && rv.paymentsReversed > 0
        ? `Deleted "${filename}" and reversed ${rv.paymentsReversed} posted payment(s) totalling ${formatCurrency(rv.amountReversed)}.`
        : `Deleted "${filename}".`,
      'success',
      6000
    );
    await refreshFromServer();
    await loadUploads();
  };

  // ------------------------------------------------------------------ row actions

  const hasInvalidSplit = useMemo(() => {
    return rows.some((r) => {
      if (r.status !== 'assigned') return false;
      const d = r.duesAmount !== null && r.duesAmount !== undefined ? r.duesAmount : r.amount;
      const f = r.fineAmount !== null && r.fineAmount !== undefined ? r.fineAmount : 0;
      return d + f > r.amount + 0.01;
    });
  }, [rows]);

  const assign = async (tx: StatementTxRow, studentId: string, split?: { duesAmount?: number; fineAmount?: number }, scannedVoucherNo?: string) => {
    if (locked) {
      showToast('Fee books for this month are locked. Student allocations cannot be modified.', 'error');
      return false;
    }
    const done = await exclusive(async () => {
      setBusyTx(tx.id);
      const r = await bsApi.assign(tx.id, studentId, split, scannedVoucherNo);
      if (!r.success) {
        setBusyTx(null);
        showToast(r.error, 'error');
        return false;
      }
      await reloadAll();
      setBusyTx(null);
      return true;
    });
    return done === true;
  };

  const confirmDeposit = async (tx: StatementTxRow, date: string) => {
    if (locked) {
      showToast('Fee books for this month are locked. Deposits cannot be recorded.', 'error');
      return false;
    }
    const done = await exclusive(async () => {
      setBusyTx(tx.id);
      const r = await bsApi.confirmDeposit(tx.id, date);
      if (!r.success) {
        setBusyTx(null);
        showToast(r.error, 'error');
        return false;
      }
      showToast(`Recorded as the school cashier's deposit of ${date}.`, 'success');
      await reloadAll();
      setBusyTx(null);
      return true;
    });
    return done === true;
  };

  const updateSplit = async (tx: StatementTxRow, dues: number, fine: number) => {
    if (locked) {
      showToast('Fee books for this month are locked. Amounts cannot be modified.', 'error');
      return;
    }
    await exclusive(async () => {
      setBusyTx(tx.id);
      const r = await bsApi.updateSplit(tx.id, dues, fine);
      if (!r.success) showToast(r.error, 'error');
      else await reloadAll();
      setBusyTx(null);
    });
  };

  // The operator's choice of how this credit is recorded; saved on the row, then the screen reloads from the database.
  const changeMode = async (tx: StatementTxRow, mode: PaymentMode) => {
    if (locked) {
      showToast('Fee books for this month are locked. Payment methods cannot be modified.', 'error');
      return;
    }
    await exclusive(async () => {
      setBusyTx(tx.id);
      const r = await bsApi.setPaymentMode(tx.id, mode);
      if (!r.success) showToast(r.error, 'error');
      else await reloadAll();
      setBusyTx(null);
    });
  };

  const unassign = async (tx: StatementTxRow) => {
    if (locked) {
      showToast('Fee books for this month are locked. Student allocations cannot be modified.', 'error');
      return;
    }
    await exclusive(async () => {
      setBusyTx(tx.id);
      const r = await bsApi.unassign(tx.id);
      if (!r.success) showToast(r.error, 'error');
      else await reloadAll();
      setBusyTx(null);
    });
  };

  const confirmIgnore = async () => {
    if (!ignoreTx) return;
    if (locked) {
      showToast('Fee books for this month are locked. Transactions cannot be excluded.', 'error');
      setIgnoreTx(null);
      return;
    }
    const tx = ignoreTx;
    await exclusive(async () => {
      setBusyTx(tx.id);
      const r = await bsApi.ignore(tx.id, ignoreReason);
      setIgnoreTx(null);
      setIgnoreReason('');
      if (!r.success) showToast(r.error, 'error');
      else await reloadAll();
      setBusyTx(null);
    });
  };

  const simple = async (fn: (id: string) => Promise<{ success: boolean } & { error?: string }>, tx: StatementTxRow) => {
    if (locked) {
      showToast('Fee books for this month are locked. Changes cannot be performed.', 'error');
      return;
    }
    await exclusive(async () => {
      setBusyTx(tx.id);
      const r: any = await fn(tx.id);
      if (!r.success) showToast(r.error, 'error');
      else await reloadAll();
      setBusyTx(null);
    });
  };

  // ------------------------------------------------------------------ picker
  const openPicker = (tx: StatementTxRow) => {
    if (locked) {
      showToast('Fee books for this month are locked. Student allocation is read-only.', 'info');
      return;
    }
    setPickerTx(tx);
    setPickerQ('');
    setPickerActive(0);
    setPickerResults(suggestions[tx.id] || []);
  };

  useEffect(() => {
    if (!pickerTx) return;
    const seq = ++pickerSeq.current;
    setPickerLoading(true);
    const t = setTimeout(async () => {
      const r = await bsApi.suggestionsFor(pickerTx.id, pickerQ.trim() || undefined);
      if (seq !== pickerSeq.current) return;
      setPickerLoading(false);
      if (r.success) {
        setPickerResults(r.suggestions);
        setPickerActive(0);
      } else showToast(r.error, 'error');
    }, pickerQ ? 200 : 0);
    return () => clearTimeout(t);
  }, [pickerTx, pickerQ, showToast]);

  const choose = async (s: Suggestion) => {
    if (!pickerTx || locked) return;
    const tx = pickerTx;
    if (await assign(tx, s.studentId, { duesAmount: s.suggestedDues, fineAmount: s.suggestedFine })) {
      setPickerTx(null);
      setFocus((f) => Math.min(f + 1, Math.max(0, rows.length - 1)));
    }
  };

  useEscapeKey(() => setPickerTx(null), !!pickerTx);
  useEscapeKey(() => setIgnoreTx(null), !!ignoreTx);

  // ------------------------------------------------------------------ apply
  const openApply = async () => {
    if (!selectedId || locked) return;
    if (hasInvalidSplit) {
      showToast('Some transactions have dues + fine exceeding credit amount. Please adjust the split before posting.', 'error');
      return;
    }
    setApplyOpen(true);
    setApplyError(null);
    setPreview(null);
    setPreviewLoading(true);
    const r = await bsApi.preview(selectedId);
    setPreviewLoading(false);
    if (r.success) setPreview(r.preview);
    else setApplyError(r.error);
  };

  const doApply = async () => {
    if (!selectedId || !preview || locked) return;
    setApplying(true);
    setApplyError(null);
    const readyIds = preview.rows.filter((r) => r.ready).map((r) => r.txId);
    const r = await exclusive(() => bsApi.apply(selectedId, readyIds));
    setApplying(false);
    if (!r) return;
    if (!r.success) {
      setApplyError(r.error);
      return;
    }
    setApplyOpen(false);
    showToast(
      `Posted ${r.result.appliedCount} collection(s) totalling ${formatCurrency(r.result.totalAmount)} under receipt batch ${r.result.collectionNo}.`,
      'success',
      6000
    );
    await refreshFromServer();
    await reloadAll();
  };

  useEscapeKey(() => !applying && setApplyOpen(false), applyOpen);

  // ------------------------------------------------------------------ keyboard
  const visible = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    const filtered = !q
      ? rows
      : rows.filter((r) =>
          `${r.description} ${r.reference || ''} ${r.studentName || ''} ${r.studentRegNo || ''} ${r.amount}`
            .toLowerCase()
            .includes(q)
        );
    return sortStatementRows(filtered, (sort.key as StatementTxSortField | null) ?? null, sort.dir, tab);
  }, [rows, filterText, sort.key, sort.dir, tab]);

  useEffect(() => {
    if (focus > visible.length - 1) setFocus(Math.max(0, visible.length - 1));
  }, [visible.length, focus]);

  useEffect(() => {
    document.getElementById(`bs-row-${focus}`)?.scrollIntoView({ block: 'nearest' });
  }, [focus]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!selected || pickerTx || scanTx || depositTx || applyOpen || ignoreTx || uploadToDelete) return;
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        if (!locked) void openApply();
        return;
      }
      if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      const tx = visible[focus];
      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        setFocus((f) => Math.min(f + 1, visible.length - 1));
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        setFocus((f) => Math.max(f - 1, 0));
      } else if (tab === 'open' && tx && !locked) {
        if (e.key === 'Enter' || e.key === '/') {
          e.preventDefault();
          openPicker(tx);
        } else if (e.key === 's' && tx.status === 'pending') {
          e.preventDefault();
          setScanTx(tx);
        } else if (e.key === 'c' && tx.status === 'pending') {
          e.preventDefault();
          setDepositTx(tx);
        } else if (['1', '2', '3', '4', '5'].includes(e.key)) {
          const s = suggestions[tx.id]?.[Number(e.key) - 1];
          if (s) {
            e.preventDefault();
            void assign(tx, s.studentId, { duesAmount: s.suggestedDues, fineAmount: s.suggestedFine }).then(
              (ok) => ok && setFocus((f) => Math.min(f + 1, visible.length - 1))
            );
          }
        } else if (e.key === 'u' && tx.status === 'assigned') void unassign(tx);
        else if (e.key === 'm') void changeMode(tx, tx.paymentMode === 'OnlineTransfer' ? 'BankDeposit' : 'OnlineTransfer');
        else if (e.key === 'i') {
          e.preventDefault();
          setIgnoreTx(tx);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ------------------------------------------------------------------ metrics & counts
  const assignedCount = selected?.counts.assigned || 0;
  const pendingCount = selected?.counts.pending || 0;
  const appliedCount = selected?.counts.applied || 0;
  const ignoredCount = selected?.counts.ignored || 0;
  const depositCount = selected?.counts.deposit || 0;
  const openTodoCount = pendingCount + assignedCount;

  return (
    <div className="space-y-6">
      {/* Top Header - Consistent with FamiliesView, CollectionsView, etc. */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs">
        <div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <Landmark className="w-6 h-6 text-teal-600" />
            Bank Statements
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Load bank statements, match incoming deposits to students, and post verified fee collections directly to vouchers.
          </p>
        </div>

        {locked && (
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 px-3 py-1.5 rounded-xl">
              Month Locked
            </span>
          </div>
        )}
      </div>

      {/* Month Locked Warning Banner */}
      {locked && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50/90 p-4 text-xs text-rose-900 shadow-2xs flex items-center gap-3">
          <Lock className="w-4 h-4 text-rose-600 shrink-0" />
          <div>
            <span className="font-bold">Fee books for {formatMonthName(activeMonth)} are locked.</span>{' '}
            Student allocations, postings, exclusions, and statement deletions are disabled in read-only mode until an Admin unlocks the month.
          </div>
        </div>
      )}

      {/* Top Section: Ingestion Dropzone & Compact Uploaded Statements Batches Side-by-Side */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
        {/* Statement Ingestion Card */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col">
          <div className="flex items-center justify-between mb-3 shrink-0">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
              <Upload className="w-4 h-4 text-slate-500" />
              Upload Statement File
            </div>
            {locked && <span className="text-[11px] text-rose-600 font-semibold">Locked month prevents uploads</span>}
          </div>

          {/* Drag & Drop Area (with integrated Work in progress notice) */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              if (!locked) void doUpload(e.dataTransfer.files?.[0]);
            }}
            className={`flex-1 rounded-xl p-4 sm:p-5 border-2 border-dashed transition-all duration-150 flex flex-col justify-between gap-4 ${
              dragOver
                ? 'border-teal-500 bg-teal-50/50 shadow-sm ring-4 ring-teal-500/10'
                : 'border-slate-300 hover:border-slate-400 bg-slate-50/50'
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-white border border-slate-200 flex items-center justify-center shrink-0 text-slate-600 shadow-2xs">
                  {uploading ? <Loader2 className="w-5 h-5 animate-spin text-teal-600" /> : <FileSpreadsheet className="w-5 h-5" />}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-800 truncate">
                    {uploading ? 'Parsing statement content…' : 'Drop bank statement here'}
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">Excel (.xlsx) or CSV (.csv) only</div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <input
                  ref={fileRef}
                  type="file"
                  accept=".csv,.xlsx"
                  className="hidden"
                  onChange={(e) => void doUpload(e.target.files?.[0])}
                />
                <button
                  type="button"
                  disabled={uploading || locked}
                  onClick={() => fileRef.current?.click()}
                  style={!locked ? { backgroundColor: preset.primaryColor } : undefined}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold text-white shadow-xs transition hover:opacity-90 active:scale-98 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap bg-teal-700"
                >
                  {uploading ? 'Reading...' : 'Choose File'}
                </button>
              </div>
            </div>

            {/* Bank account + the upload rules */}
            <div className="space-y-2">
              {activeAccounts.length > 1 && (
                <label className="flex items-center gap-2 text-[11px] font-semibold text-slate-700">
                  <span className="shrink-0">Bank account</span>
                  <select
                    value={bankAccountId}
                    onChange={(e) => setBankAccountId(e.target.value)}
                    disabled={uploading || locked}
                    className="flex-1 min-w-0 border border-slate-300 rounded-lg px-2 py-1.5 text-xs bg-white text-slate-800"
                  >
                    {activeAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {[a.bankName || a.title, a.accountNumber].filter(Boolean).join(' · ')}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="text-[11px] text-slate-600 leading-relaxed">
                Columns: <strong>Date, Description, Debit, Credit, Balance</strong> (Reference optional). One bank account per file.
                Each statement must continue from the previous one's balance.{' '}
                <a href={bsApi.templateUrl('xlsx')} className="font-semibold text-teal-700 hover:underline">Excel template</a>
                {' · '}
                <a href={bsApi.templateUrl('csv')} className="font-semibold text-teal-700 hover:underline">CSV template</a>
              </div>
            </div>

            {/* Caution Work In Progress Note inside Dropzone */}
            <div className="flex items-start gap-2 p-2.5 rounded-lg bg-amber-50/85 border border-amber-200/80 text-[11px] text-amber-900 leading-relaxed">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <strong>Work in progress:</strong> Bank statement auto-reconciliation is an evolving function. Always review suggested student matches and verify voucher amounts before posting collections.
              </div>
            </div>
          </div>

          {uploadError && (
            <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50/80 p-3 text-xs text-rose-900 shadow-2xs">
              <div className="font-bold flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                {uploadError.message}
              </div>
              {uploadError.problems && uploadError.problems.length > 1 && (
                <div className="mt-1.5">
                  <button
                    type="button"
                    onClick={() => setShowAllProblems((v) => !v)}
                    className="text-[11px] font-semibold text-rose-700 hover:underline cursor-pointer"
                  >
                    {showAllProblems ? 'Hide the other problems' : `Show all ${uploadError.problems.length} problems`}
                  </button>
                  {showAllProblems && (
                    <ul className="mt-1 list-disc pl-5 space-y-0.5 text-rose-800 text-[11px] max-h-40 overflow-y-auto">
                      {uploadError.problems.map((p, i) => (
                        <li key={i}>{p}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              {uploadError.warnings.length > 0 && (
                <ul className="mt-1.5 list-disc pl-5 space-y-0.5 text-rose-800 text-[11px]">
                  {uploadError.warnings.slice(0, 4).map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        {/* Uploaded Statement Batches Card with Scroll Bar & Delete Button */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden flex flex-col justify-between">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between bg-slate-50/60">
            <div className="flex items-center gap-2">
              <FileCheck2 className="w-4 h-4 text-slate-600" />
              <span className="text-xs font-bold uppercase tracking-wider text-slate-700">Uploaded Statements</span>
            </div>
            <span className="text-[11px] font-bold font-mono px-2 py-0.5 rounded-full bg-slate-200/70 text-slate-700">
              {displayedUploads.length} batch{displayedUploads.length === 1 ? '' : 'es'}
            </span>
          </div>

          <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 flex-1">
            {loadingUploads ? (
              <div className="p-8 text-center text-slate-400">
                <Loader2 className="animate-spin inline w-5 h-5 text-teal-600" />
                <p className="text-xs text-slate-500 mt-1">Loading statements…</p>
              </div>
            ) : displayedUploads.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No bank statements uploaded for {formatMonthName(activeMonth)} yet. Upload a statement on the left to begin.
              </div>
            ) : (
              displayedUploads.map((u) => {
                const openCount = u.counts.pending + u.counts.assigned;
                const isSelected = selectedId === u.id;
                const isFailed = u.parseStatus === 'failed';

                return (
                  <div
                    key={u.id}
                    onClick={() => {
                      setTab('open');
                      setSelectedId(u.id);
                    }}
                    className={`flex items-center justify-between gap-2.5 p-3 text-left transition cursor-pointer relative ${
                      isSelected ? 'bg-teal-50/80' : 'hover:bg-slate-50'
                    }`}
                  >
                    {isSelected && (
                      <div
                        className="absolute left-0 top-0 bottom-0 w-1"
                        style={{ backgroundColor: preset.primaryColor }}
                      />
                    )}

                    <div className="flex items-start gap-2.5 min-w-0 flex-1 pl-1">
                      <FileText className={`w-4 h-4 shrink-0 mt-0.5 ${isFailed ? 'text-rose-500' : 'text-slate-400'}`} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-slate-900 truncate" title={u.filename}>
                            {u.filename}
                          </span>
                        </div>

                        <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                          <span>{new Date(u.uploadedAt).toLocaleDateString()}</span>
                          {u.uploadedByName && (
                            <>
                              <span>·</span>
                              <span className="truncate max-w-[100px]">{u.uploadedByName}</span>
                            </>
                          )}
                          <span>·</span>
                          {isFailed ? (
                            <span className="text-rose-600 font-semibold">Failed</span>
                          ) : openCount > 0 ? (
                            <span className="text-amber-700 font-semibold">{openCount} to do</span>
                          ) : (
                            <span className="text-emerald-700 font-semibold">{u.counts.applied} applied</span>
                          )}
                        </div>
                        {!isFailed && (
                          <div className="text-[10px] text-slate-400 flex flex-wrap items-center gap-x-1.5 mt-0.5">
                            {u.periodFrom && u.periodTo && (
                              <span>{u.periodFrom === u.periodTo ? u.periodFrom : `${u.periodFrom} → ${u.periodTo}`}</span>
                            )}
                            {u.fileFormat && <span className="font-bold uppercase">{u.fileFormat}</span>}
                            <span>{u.newCount} new{u.duplicateCount ? ` · ${u.duplicateCount} already loaded` : ''}</span>
                            {u.chainStatus && CHAIN_LABEL[u.chainStatus] && <span className="text-emerald-700 font-semibold">{CHAIN_LABEL[u.chainStatus]}</span>}
                            {u.bankAccountLabel && <span className="truncate max-w-[140px]" title={u.bankAccountLabel}>{u.bankAccountLabel}</span>}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Delete Statement Action Button */}
                    <button
                      type="button"
                      title="Delete this statement"
                      aria-label={`Delete ${u.filename}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        void askDelete(u);
                      }}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Main Full-Width Statement Workbench */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden min-h-[440px]">
        {!selected ? (
          <div className="p-16 text-center">
            <div className="w-16 h-16 mx-auto rounded-3xl bg-slate-50 border border-slate-200 flex items-center justify-center text-slate-400 mb-4 shadow-2xs">
              <Landmark className="w-8 h-8 text-slate-400" />
            </div>
            <h3 className="text-base font-bold text-slate-800">No Statement Selected</h3>
            <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto leading-relaxed">
              Upload a bank statement above or select one from the uploaded statements list to review deposits and match students.
            </p>
          </div>
        ) : selected.parseStatus === 'failed' ? (
          <div className="p-8">
            <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-6">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="text-base font-bold text-rose-900">Statement Parsing Error</h3>
                  <p className="text-xs text-rose-700 mt-1 leading-relaxed">
                    The parser could not extract credit transaction rows from <b>{selected.filename}</b>. This typically occurs if the file format does not match recognized column headers.
                  </p>
                  {selected.parseError && (
                    <div className="mt-3 p-3 bg-white/90 rounded-lg border border-rose-200/80 text-xs font-mono text-rose-800">
                      {selected.parseError}
                    </div>
                  )}
                  <div className="mt-4 flex items-center gap-3">
                    <a
                      href={bsApi.fileUrl(selected.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-rose-300 text-xs font-bold text-rose-800 hover:bg-rose-100/50 shadow-2xs transition"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download Original File
                    </a>
                    <button
                      type="button"
                      onClick={() => void askDelete(selected)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 shadow-2xs transition cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete Statement
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div>
            {/* Statement Banner & Header */}
            <div className="p-5 border-b border-slate-100 bg-slate-50/40">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold text-slate-900 truncate" title={selected.filename}>
                      {selected.filename}
                    </h2>
                  </div>

                  <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                    {selected.bankName && (
                      <span className="font-semibold text-slate-700 flex items-center gap-1">
                        <Building2 className="w-3 h-3 text-slate-400" />
                        {selected.bankName}
                      </span>
                    )}
                    {selected.accountNumber && (
                      <>
                        <span>·</span>
                        <span className="font-mono text-[11px] text-slate-600">A/C {selected.accountNumber}</span>
                      </>
                    )}
                    {selected.periodFrom && (
                      <>
                        <span>·</span>
                        <span className="text-[11px]">Period: {selected.periodFrom} → {selected.periodTo}</span>
                      </>
                    )}
                    <span>·</span>
                    <a
                      href={bsApi.fileUrl(selected.id)}
                      className="text-teal-700 hover:text-teal-800 underline font-medium inline-flex items-center gap-1"
                    >
                      <Download className="w-3 h-3" />
                      original file
                    </a>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={assignedCount === 0 || locked || hasInvalidSplit}
                    onClick={() => !locked && !hasInvalidSplit && void openApply()}
                    style={assignedCount > 0 && !locked && !hasInvalidSplit ? { backgroundColor: preset.primaryColor } : undefined}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold text-white shadow-xs transition hover:opacity-90 active:scale-98 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap bg-teal-700"
                    title={
                      locked
                        ? 'Month is locked — collections cannot be posted'
                        : hasInvalidSplit
                        ? 'Some transactions have allocated dues + fine exceeding statement credit'
                        : 'Press Ctrl+Enter / Cmd+Enter to open'
                    }
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Review &amp; Apply Collections</span>
                    {assignedCount > 0 && (
                      <span className="bg-white/20 px-1.5 py-0.5 rounded text-[11px] font-mono">
                        {assignedCount}
                      </span>
                    )}
                  </button>
                </div>
              </div>

              {/* 4-Stat Metric Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
                <div className="p-3 bg-white rounded-xl border border-slate-200/80 shadow-2xs">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total Credits</div>
                  <div className="text-base font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                    {formatCurrency(
                      (selected.amounts.pending || 0) +
                        (selected.amounts.assigned || 0) +
                        (selected.amounts.applied || 0) +
                        (selected.amounts.ignored || 0) +
                        (selected.amounts.deposit || 0)
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    <span className="font-semibold text-slate-700">{selected.totalCredits}</span> credit transaction{selected.totalCredits === 1 ? '' : 's'}
                  </div>
                </div>

                <div className="p-3 bg-white rounded-xl border border-slate-200/80 shadow-2xs">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-amber-600">Pending Match</div>
                  <div className="text-base font-bold text-amber-700 font-mono tabular-nums mt-0.5">
                    {formatCurrency(selected.amounts.pending || 0)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    <span className="font-semibold text-amber-700">{pendingCount}</span> unassigned deposit{pendingCount === 1 ? '' : 's'}
                  </div>
                </div>

                <div className="p-3 bg-white rounded-xl border border-slate-200/80 shadow-2xs">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-teal-600">Ready to Post</div>
                  <div className="text-base font-bold text-teal-700 font-mono tabular-nums mt-0.5">
                    {formatCurrency(selected.amounts.assigned || 0)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    <span className="font-semibold text-teal-700">{assignedCount}</span> matched student{assignedCount === 1 ? '' : 's'}
                  </div>
                </div>

                <div className="p-3 bg-white rounded-xl border border-slate-200/80 shadow-2xs">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-600">Posted Collections</div>
                  <div className="text-base font-bold text-emerald-700 font-mono tabular-nums mt-0.5">
                    {formatCurrency(selected.amounts.applied || 0)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    <span className="font-semibold text-emerald-700">{appliedCount}</span> verified record{appliedCount === 1 ? '' : 's'}
                  </div>
                </div>
              </div>

              {undeposited && undeposited.count > 0 && (
                <div className="mt-3 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                  <Banknote className="w-4 h-4 text-teal-700 shrink-0" />
                  <span>
                    School cashier cash not yet matched to a bank deposit:{' '}
                    <span className="font-bold font-mono">{formatCurrency(undeposited.total)}</span> from {undeposited.count} payment
                    {undeposited.count === 1 ? '' : 's'}
                    {undeposited.oldestDate ? `, oldest ${undeposited.oldestDate}` : ''}.
                  </span>
                </div>
              )}

              {/* Warnings Callout */}
              {selected.warnings.length > 0 && (
                <div className="mt-3 rounded-xl border border-amber-200/80 bg-amber-50/70 p-3 text-xs text-amber-900 shadow-2xs">
                  <div className="font-bold flex items-center gap-1.5 mb-1 text-amber-800">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                    Reconciliation Alerts ({selected.warnings.length})
                  </div>
                  <ul className="list-disc pl-5 space-y-0.5 text-amber-800">
                    {selected.warnings.slice(0, 4).map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                  {selected.warnings.length > 4 && (
                    <div className="mt-1 text-[11px] font-medium text-amber-700 pl-5">
                      …and {selected.warnings.length - 4} more warnings recorded.
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Workbench Action Toolbar */}
            <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-white">
              {/* Segmented Filter Tabs */}
              <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs">
                {([
                  ['open', `To Do (${openTodoCount})`],
                  ['applied', `Posted (${appliedCount})`],
                  ['deposit', `Cashier Deposits (${depositCount})`],
                  ['ignored', `Ignored (${ignoredCount})`],
                ] as Array<[Tab, string]>).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTab(id)}
                    className={`px-3.5 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                      tab === id ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Search / Filter Input */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  placeholder="Search narration, ref, student…"
                  className="pl-8 pr-7 py-1.5 text-xs rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/20 w-64 transition"
                />
                {filterText && (
                  <button
                    type="button"
                    onClick={() => setFilterText('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            {/* Keyboard Guidance Ribbon */}
            {tab === 'open' && (
              <div className="px-5 py-2 bg-slate-50 border-b border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                <div className="flex items-center gap-1 font-medium">
                  <span className="font-bold text-slate-700">Keyboard shortcuts:</span>
                </div>
                <div className="flex items-center gap-1">
                  <kbd className="px-1.5 py-0.5 bg-white border border-slate-200 rounded font-mono text-[10px] text-slate-700 shadow-2xs">↑</kbd>
                  <kbd className="px-1.5 py-0.5 bg-white border border-slate-200 rounded font-mono text-[10px] text-slate-700 shadow-2xs">↓</kbd>
                  <span>navigate</span>
                </div>
                <div className="flex items-center gap-1">
                  <kbd className="px-1.5 py-0.5 bg-white border border-slate-200 rounded font-mono text-[10px] text-slate-700 shadow-2xs">Enter</kbd>
                  <span>search student</span>
                </div>
                <div className="flex items-center gap-1">
                  <kbd className="px-1.5 py-0.5 bg-white border border-slate-200 rounded font-mono text-[10px] text-slate-700 shadow-2xs">1</kbd>
                  <kbd className="px-1.5 py-0.5 bg-white border border-slate-200 rounded font-mono text-[10px] text-slate-700 shadow-2xs">2</kbd>
                  <kbd className="px-1.5 py-0.5 bg-white border border-slate-200 rounded font-mono text-[10px] text-slate-700 shadow-2xs">3</kbd>
                  <span>accept match</span>
                </div>
                <div className="flex items-center gap-1">
                  <kbd className="px-1.5 py-0.5 bg-white border border-slate-200 rounded font-mono text-[10px] text-slate-700 shadow-2xs">S</kbd>
                  <span>scan voucher</span>
                </div>
                <div className="flex items-center gap-1">
                  <kbd className="px-1.5 py-0.5 bg-white border border-slate-200 rounded font-mono text-[10px] text-slate-700 shadow-2xs">C</kbd>
                  <span>cashier deposit</span>
                </div>
                <div className="flex items-center gap-1">
                  <kbd className="px-1.5 py-0.5 bg-white border border-slate-200 rounded font-mono text-[10px] text-slate-700 shadow-2xs">U</kbd>
                  <span>unassign</span>
                </div>
                <div className="flex items-center gap-1">
                  <kbd className="px-1.5 py-0.5 bg-white border border-slate-200 rounded font-mono text-[10px] text-slate-700 shadow-2xs">M</kbd>
                  <span>payment method</span>
                </div>
                <div className="flex items-center gap-1">
                  <kbd className="px-1.5 py-0.5 bg-white border border-slate-200 rounded font-mono text-[10px] text-slate-700 shadow-2xs">I</kbd>
                  <span>ignore</span>
                </div>
                <div className="flex items-center gap-1">
                  <kbd className="px-1.5 py-0.5 bg-white border border-slate-200 rounded font-mono text-[10px] text-slate-700 shadow-2xs">Ctrl+Enter</kbd>
                  <span>apply</span>
                </div>
              </div>
            )}

            {/* Transactions Ledger Table */}
            <div className="p-5">
              {loadingRows ? (
                <div className="py-16 text-center text-slate-400">
                  <Loader2 className="animate-spin inline w-6 h-6 text-teal-600" />
                  <p className="text-xs text-slate-500 mt-2 font-medium">Loading bank credits...</p>
                </div>
              ) : visible.length === 0 ? (
                <div className="py-16 text-center">
                  {tab === 'open' ? (
                    <div className="max-w-xs mx-auto">
                      <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center mb-3">
                        <CheckCircle2 className="w-6 h-6" />
                      </div>
                      <h4 className="text-sm font-bold text-slate-800">All credits reconciled!</h4>
                      <p className="text-xs text-slate-500 mt-1">
                        Every credit transaction in this statement has either been assigned, posted, or marked as non-fee income.
                      </p>
                    </div>
                  ) : (
                    <div className="text-xs text-slate-500">
                      {filterText ? 'No transactions match the search filter.' : 'No entries found in this view.'}
                    </div>
                  )}
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-200/90 shadow-2xs">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-slate-50/90 text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                      <tr>
                        <SortableTh label="#" sortKey="rowIndex" sort={sort} onSort={handleHeaderSort} className="px-3 py-3 font-bold w-12 text-center" />
                        <SortableTh label="Date" sortKey="date" sort={sort} onSort={handleHeaderSort} className="px-4 py-3 font-bold w-28" />
                        <SortableTh label="Amount" sortKey="amount" sort={sort} onSort={handleHeaderSort} className="px-4 py-3 font-bold text-right w-32" />
                        <SortableTh label="Bank Narration & Ref" sortKey="narration" sort={sort} onSort={handleHeaderSort} className="px-4 py-3 font-bold min-w-[240px]" />
                        <SortableTh
                          label={tab === 'open' ? 'Student Allocation' : tab === 'applied' ? 'Receipt & Allocation' : tab === 'deposit' ? 'Cashier Deposit' : 'Ignore Reason'}
                          sortKey="allocation"
                          sort={sort}
                          onSort={handleHeaderSort}
                          className="px-4 py-3 font-bold min-w-[320px]"
                        />
                        <SortableTh label="Payment Method" sortKey="paymentMode" sort={sort} onSort={handleHeaderSort} className="px-3 py-3 font-bold min-w-[150px]" />
                        <SortableTh label="Fee" sortKey="fee" sort={sort} onSort={handleHeaderSort} className="px-3 py-3 font-bold text-right w-28" />
                        <SortableTh label="Fine" sortKey="fine" sort={sort} onSort={handleHeaderSort} className="px-3 py-3 font-bold text-right w-24" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {visible.map((tx, i) => {
                        const isFocused = focus === i;
                        const isAssigned = tx.status === 'assigned';

                        return (
                          <tr
                            key={tx.id}
                            id={`bs-row-${i}`}
                            onClick={() => setFocus(i)}
                            className={`transition-colors duration-150 ${
                              isFocused
                                ? 'bg-teal-50/70 ring-2 ring-inset ring-teal-500/30'
                                : 'hover:bg-slate-50/80'
                            } ${busyTx === tx.id ? 'opacity-50 pointer-events-none' : ''}`}
                          >
                            {/* Row Number Column */}
                            <td className="px-3 py-3 text-center text-slate-400 font-mono text-xs tabular-nums select-none">
                              {tx.rowIndex + 1}
                            </td>

                            {/* Date Column */}
                            <td className="px-4 py-3 text-slate-600 font-mono tabular-nums whitespace-nowrap">
                              <div className="font-semibold text-slate-800">{tx.date}</div>
                            </td>

                            {/* Amount Column */}
                            <td className="px-4 py-3 text-right font-mono font-bold text-emerald-600 whitespace-nowrap tabular-nums text-sm">
                              {formatCurrency(tx.amount)}
                            </td>

                            {/* Narration & Reference Column */}
                            <td className="px-4 py-3 text-slate-700 min-w-[240px]">
                              <div className="font-medium text-slate-800 line-clamp-2 leading-relaxed" title={tx.description}>
                                {tx.description || <em className="text-slate-400">Narration not extractable</em>}
                              </div>
                              {tx.reference && (
                                <div className="mt-1 flex items-center gap-1 text-[11px] font-mono text-slate-500">
                                  <Tag className="w-3 h-3 text-slate-400" />
                                  <span>Ref: {tx.reference}</span>
                                </div>
                              )}
                            </td>

                            {/* Allocation / Target Column */}
                            <td className="px-4 py-3 min-w-[320px]">
                              {tab === 'open' && (
                                <AssignCell
                                  tx={tx}
                                  focused={isFocused}
                                  suggestions={suggestions[tx.id] || []}
                                  disabled={locked}
                                  onAccept={(s) =>
                                    void assign(tx, s.studentId, {
                                      duesAmount: s.suggestedDues,
                                      fineAmount: s.suggestedFine,
                                    })
                                  }
                                  onOpen={() => openPicker(tx)}
                                  onScan={() => setScanTx(tx)}
                                  onDeposit={() => setDepositTx(tx)}
                                />
                              )}

                              {tab === 'applied' && (
                                <div className="text-xs space-y-1">
                                  <div className="flex items-center gap-2">
                                    <StudentAvatar name={tx.studentName || 'Student'} size="xs" />
                                    <span className="font-bold text-slate-900">{tx.studentName}</span>
                                    {tx.matchedVia === 'qr' && <QrBadge voucherNo={tx.matchedVoucherNo} />}
                                    <span className="font-mono text-slate-500">({tx.studentRegNo})</span>
                                  </div>
                                  {tx.collectionMissing ? (
                                    <div className="inline-flex items-center gap-1 text-amber-700 font-semibold bg-amber-50 px-2 py-0.5 rounded border border-amber-200 text-[11px]">
                                      <AlertTriangle className="w-3 h-3" />
                                      Collection reversed — ready to re-apply
                                    </div>
                                  ) : (
                                    <div className="text-[11px] text-emerald-800 flex items-center gap-1.5 font-medium">
                                      <span className="font-mono font-bold">{tx.collectionNo}</span>
                                      <span>·</span>
                                      <span>By {tx.appliedByName || 'System'}</span>
                                    </div>
                                  )}
                                </div>
                              )}

                              {tab === 'deposit' && (
                                <div className="text-xs space-y-1">
                                  <div className="flex items-center gap-2 font-bold text-slate-900">
                                    <Banknote className="w-4 h-4 text-teal-700 shrink-0" />
                                    <span>School cashier deposit</span>
                                  </div>
                                  {tx.deposit?.broken ? (
                                    <div className="inline-flex items-center gap-1 text-amber-700 font-semibold bg-amber-50 px-2 py-0.5 rounded border border-amber-200 text-[11px]">
                                      <AlertTriangle className="w-3 h-3" />
                                      Linked payments changed ({formatCurrency(tx.deposit.total)} of {formatCurrency(tx.amount)}). Undo and link again.
                                    </div>
                                  ) : (
                                    <div className="text-[11px] text-emerald-800 font-medium">
                                      Collected <span className="font-mono font-bold">{tx.deposit?.date}</span> · {tx.deposit?.count} payment{tx.deposit?.count === 1 ? '' : 's'}
                                    </div>
                                  )}
                                  {tx.ignoreReason && <div className="text-[11px] text-slate-500">Note: {tx.ignoreReason}</div>}
                                </div>
                              )}

                              {tab === 'ignored' && (
                                <div className="text-xs text-slate-600 flex items-center gap-1.5">
                                  <Ban className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                  <span>{tx.ignoreReason || 'Excluded from fee collections'}</span>
                                </div>
                              )}

                              {/* Row actions: below a divider line, icons only */}
                              {(tab === 'open' ||
                                tab === 'deposit' ||
                                tab === 'ignored' ||
                                (tab === 'applied' && tx.collectionMissing)) && (
                                <div className="mt-2 pt-2 border-t border-slate-200 flex items-center gap-1">
                                  {tab === 'open' && isAssigned && (
                                    <button
                                      type="button"
                                      disabled={locked}
                                      title={locked ? 'Cannot unassign student in a locked month' : 'Clear student assignment (U)'}
                                      aria-label="Clear student assignment"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void unassign(tx);
                                      }}
                                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-slate-400 transition cursor-pointer"
                                    >
                                      <Undo2 className="w-4 h-4" />
                                    </button>
                                  )}
                                  {tab === 'open' && (
                                    <button
                                      type="button"
                                      disabled={locked}
                                      title={locked ? 'Cannot exclude transaction in a locked month' : 'Exclude (not a fee payment) (I)'}
                                      aria-label="Exclude transaction"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setIgnoreTx(tx);
                                      }}
                                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-slate-400 transition cursor-pointer"
                                    >
                                      <Ban className="w-4 h-4" />
                                    </button>
                                  )}
                                  {tab === 'deposit' && (
                                    <button
                                      type="button"
                                      disabled={locked}
                                      title={locked ? 'Cannot change deposits in a locked month' : 'Undo this deposit link and return the credit to To Do'}
                                      aria-label="Undo deposit link"
                                      onClick={() => void simple(bsApi.undoDeposit, tx)}
                                      className="p-1.5 rounded-lg text-teal-700 hover:bg-teal-50 disabled:opacity-35 disabled:cursor-not-allowed transition cursor-pointer"
                                    >
                                      <Undo2 className="w-4 h-4" />
                                    </button>
                                  )}
                                  {tab === 'ignored' && (
                                    <button
                                      type="button"
                                      disabled={locked}
                                      title={locked ? 'Cannot restore transactions in a locked month' : 'Restore to Todo'}
                                      aria-label="Restore to Todo"
                                      onClick={() => void simple(bsApi.unignore, tx)}
                                      className="p-1.5 rounded-lg text-teal-700 hover:bg-teal-50 disabled:opacity-35 disabled:cursor-not-allowed transition cursor-pointer"
                                    >
                                      <Undo2 className="w-4 h-4" />
                                    </button>
                                  )}
                                  {tab === 'applied' && tx.collectionMissing && (
                                    <button
                                      type="button"
                                      disabled={locked}
                                      title={locked ? 'Cannot reopen transaction in a locked month' : 'Reopen'}
                                      aria-label="Reopen"
                                      onClick={() => void simple(bsApi.reopen, tx)}
                                      className="p-1.5 rounded-lg text-amber-700 hover:bg-amber-50 disabled:opacity-35 disabled:cursor-not-allowed transition cursor-pointer"
                                    >
                                      <RotateCcw className="w-4 h-4" />
                                    </button>
                                  )}
                                </div>
                              )}
                            </td>

                            {/* Payment method: chosen with the student; preselected from the narration until the operator picks one */}
                            <td className="px-3 py-3 min-w-[150px]">
                              {tab === 'open' ? (
                                <div>
                                  <select
                                    aria-label="Payment method"
                                    value={tx.paymentMode}
                                    disabled={locked || busyTx === tx.id}
                                    onChange={(e) => void changeMode(tx, e.target.value as PaymentMode)}
                                    className={`w-32 border rounded-lg px-1.5 py-1.5 text-xs font-semibold bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/20 disabled:opacity-50 ${
                                      tx.paymentModeGuessed ? 'border-dashed border-slate-300 text-slate-500' : 'border-slate-300 text-slate-800'
                                    }`}
                                  >
                                    <option value="BankDeposit">Bank Deposit</option>
                                    <option value="OnlineTransfer">Online Transfer</option>
                                    {tx.paymentMode === 'SchoolCashier' && <option value="SchoolCashier">School Cashier</option>}
                                  </select>
                                  {tx.paymentModeGuessed}
                                </div>
                              ) : tab === 'deposit' ? (
                                <span className="text-[11px] font-semibold text-slate-700">School Cashier</span>
                              ) : tab === 'applied' ? (
                                <span className="text-[11px] font-semibold text-slate-700">
                                  {tx.paymentMode === 'OnlineTransfer' ? 'Online Transfer' : tx.paymentMode === 'SchoolCashier' ? 'School Cashier' : 'Bank Deposit'}
                                </span>
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                            </td>

                            {/* Permanent Dedicated Columns: Base Dues, Late Fine, and Split Status */}
                            <DuesFineSplitCells
                              tx={tx}
                              tab={tab}
                              disabled={locked}
                              onUpdateSplit={(d, f) => void updateSplit(tx, d, f)}
                            />

                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Delete Statement Confirmation Modal: the server says what will happen; nothing changes until it confirms. */}
      <ConfirmModal
        isOpen={!!uploadToDelete}
        onClose={closeDelete}
        onConfirm={() => void confirmDeleteUpload()}
        title="Delete Statement?"
        message={
          <div>
            <p>
              Permanently delete <strong>{uploadToDelete?.filename}</strong>
            </p>
            {deletePlanLoading && (
              <p className="mt-3 text-xs text-slate-500 flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Checking what this will change…
              </p>
            )}
            {deletePlan && (
              <div className="mt-3 text-xs text-slate-600 space-y-1.5">
                <p>
                  This removes the statement, its original file, and {deletePlan.transactions} transaction(s). It cannot be undone.
                </p>
                {deletePlan.paymentsToReverse > 0 && (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 font-medium">
                    It also reverses {deletePlan.paymentsToReverse} posted payment(s) totalling {formatCurrency(deletePlan.amountToReverse)} for{' '}
                    {deletePlan.studentCount} student(s) in {deletePlan.collections.map((c) => c.collectionNo).join(', ')}.
                    <div className="mt-1 font-normal">Months affected: {deletePlan.monthsTouched.map(formatMonthName).join(', ')}.</div>
                  </div>
                )}
                {deletePlan.paymentsToReverse > 0 && !deleteCanReverse && (
                  <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 font-medium">
                    Reversing posted payments needs the "delete fees" permission, which you do not have.
                  </div>
                )}
                {deletePlan.blockedReason && (
                  <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 font-medium">{deletePlan.blockedReason}</div>
                )}
              </div>
            )}
            {deleteError && (
              <div className="mt-3 p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">{deleteError}</div>
            )}
          </div>
        }
        confirmLabel={deleting ? 'Deleting…' : 'Delete Statement'}
        confirmDisabled={
          deleting ||
          deletePlanLoading ||
          !deletePlan ||
          !!deletePlan.blockedReason ||
          (deletePlan.paymentsToReverse > 0 && !deleteCanReverse)
        }
        variant="danger"
      />

      {depositTx && (
        <CashierDepositModal tx={depositTx} onClose={() => setDepositTx(null)} onConfirm={(date) => confirmDeposit(depositTx, date)} />
      )}

      {scanTx && (
        <BankScanModal
          tx={scanTx}
          institutionId={currentUser?.institutionId}
          onClose={() => setScanTx(null)}
          onAssign={async (sg) => {
            const ok = await assign(scanTx, sg.studentId, { duesAmount: sg.suggestedDues, fineAmount: sg.suggestedFine }, sg.voucher?.voucherNo);
            if (ok) setFocus((f) => Math.min(f + 1, Math.max(0, rows.length - 1)));
            return ok;
          }}
        />
      )}

      {/* Student Picker Slide-Over Drawer */}
      {pickerTx && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-xs transition-opacity"
          onMouseDown={(e) => e.target === e.currentTarget && setPickerTx(null)}
        >
          <div className="w-full max-w-lg bg-white h-full shadow-2xl flex flex-col border-l border-slate-200">
            {/* Drawer Top Header */}
            <div className="p-6 border-b border-slate-100 bg-slate-50/60">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-teal-700">Student Assignment</div>
                  <h3 className="text-xl font-bold text-slate-900 mt-0.5">{formatCurrency(pickerTx.amount)}</h3>
                  <div className="text-xs text-slate-500 mt-0.5 font-medium">Credit on {pickerTx.date}</div>
                </div>
                <button
                  type="button"
                  onClick={() => setPickerTx(null)}
                  className="p-2 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Narration Context Box */}
              <div className="mt-3.5 p-3 rounded-xl bg-white border border-slate-200/80 text-xs text-slate-700 shadow-2xs">
                <span className="font-semibold text-slate-500 text-[10px] uppercase tracking-wider block mb-0.5">
                  Statement Narration
                </span>
                <p className="line-clamp-3 leading-relaxed font-medium">{pickerTx.description}</p>
                {pickerTx.reference && (
                  <div className="mt-1 font-mono text-[11px] text-slate-500">Ref: {pickerTx.reference}</div>
                )}
              </div>

              {/* Search Bar */}
              <div className="relative mt-4">
                <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  autoFocus
                  value={pickerQ}
                  onChange={(e) => setPickerQ(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setPickerActive((a) => Math.min(a + 1, pickerResults.length - 1));
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setPickerActive((a) => Math.max(a - 1, 0));
                    } else if (e.key === 'Enter') {
                      e.preventDefault();
                      const s = pickerResults[pickerActive];
                      if (s) void choose(s);
                    }
                  }}
                  placeholder="Search by student name, reg no., father name, phone…"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 bg-white transition shadow-2xs"
                />
              </div>
            </div>

            {/* Results List */}
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {pickerLoading && pickerResults.length === 0 ? (
                <div className="p-12 text-center text-slate-400">
                  <Loader2 className="animate-spin inline w-6 h-6 text-teal-600" />
                  <p className="text-xs text-slate-500 mt-2">Searching enrolled students...</p>
                </div>
              ) : pickerResults.length === 0 ? (
                <div className="p-12 text-center">
                  <User className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                  <div className="text-sm font-semibold text-slate-700">No matching students found</div>
                  <p className="text-xs text-slate-400 mt-1">Try searching with a partial registration number or name.</p>
                </div>
              ) : (
                <div>
                  {!pickerQ && (
                    <div className="px-6 py-2 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Algorithmic Suggestions (Score Ranked)
                    </div>
                  )}
                  {pickerResults.map((s, i) => {
                    const isSelected = pickerActive === i;
                    return (
                      <button
                        key={s.studentId}
                        type="button"
                        onMouseEnter={() => setPickerActive(i)}
                        onClick={() => void choose(s)}
                        className={`w-full text-left px-6 py-3.5 transition cursor-pointer flex items-start gap-3.5 ${
                          isSelected ? 'bg-teal-50/80 shadow-2xs' : 'hover:bg-slate-50'
                        }`}
                      >
                        <StudentAvatar name={s.name} size="sm" className="mt-0.5" />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-900 text-sm">{s.name}</span>
                            {s.voucher ? (
                              <div className="text-right">
                                <span
                                  className={`text-xs font-mono font-bold block ${
                                    s.voucher.outstanding > 0 ? 'text-amber-700' : 'text-slate-600'
                                  }`}
                                >
                                  {s.voucher.outstanding > 0
                                    ? `Due ${formatCurrency(s.voucher.outstanding)}`
                                    : s.voucher.status}
                                </span>
                                {s.isOverdue && s.suggestedFine ? (
                                  <span className="text-[10px] font-bold text-amber-800 bg-amber-100/90 border border-amber-300 px-1 py-0.2 rounded inline-block mt-0.5">
                                    +Fine Rs. {s.suggestedFine}
                                  </span>
                                ) : null}
                              </div>
                            ) : null}
                          </div>

                          <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2">
                            <span className="font-mono text-slate-700 font-semibold">{s.regNo}</span>
                            {s.className && <span>· {s.className}</span>}
                            {s.fatherName && <span>· S/O {s.fatherName}</span>}
                            {s.status !== 'Active' && (
                              <span className="px-1 py-0.2 bg-slate-100 text-slate-600 text-[10px] rounded font-semibold">
                                {s.status}
                              </span>
                            )}
                          </div>

                          {s.reasons.length > 0 && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-1">
                              {s.reasons.map((r, ri) => (
                                <span
                                  key={ri}
                                  className="text-[10px] font-semibold text-teal-800 bg-teal-50/90 border border-teal-200/80 px-2 py-0.5 rounded"
                                >
                                  {r}
                                </span>
                              ))}
                            </div>
                          )}

                          {s.voucher && !s.voucher.payable && (
                            <div className="text-[11px] font-semibold text-rose-700 mt-1 flex items-center gap-1">
                              <AlertCircle className="w-3 h-3" />
                              {s.voucher.blockedReason}
                            </div>
                          )}
                          {!s.voucher && (
                            <div className="text-[11px] font-medium text-amber-700 mt-1">
                              No monthly voucher issued for this target billing month.
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Sticky Drawer Footer */}
            <div className="p-4 border-t border-slate-100 bg-slate-50 flex items-center justify-between text-xs text-slate-500">
              <div className="flex items-center gap-1.5">
                <kbd className="px-1.5 py-0.5 bg-white border border-slate-200 rounded font-mono text-[10px] text-slate-700 shadow-2xs">↑</kbd>
                <kbd className="px-1.5 py-0.5 bg-white border border-slate-200 rounded font-mono text-[10px] text-slate-700 shadow-2xs">↓</kbd>
                <span>navigate</span>
                <span className="mx-1">·</span>
                <kbd className="px-1.5 py-0.5 bg-white border border-slate-200 rounded font-mono text-[10px] text-slate-700 shadow-2xs">Enter</kbd>
                <span>assign</span>
              </div>
              <button
                type="button"
                onClick={() => setPickerTx(null)}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-200/60 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Ignore Reason Dialog */}
      {ignoreTx && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4"
          onMouseDown={(e) => e.target === e.currentTarget && setIgnoreTx(null)}
        >
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 border border-slate-200">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0 border border-amber-200">
                <Ban className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Exclude Non-Fee Deposit</h3>
                <p className="text-xs text-slate-500">Mark transaction as non-tuition credit</p>
              </div>
            </div>

            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-700 mb-4">
              <div className="flex items-center justify-between font-bold text-slate-900">
                <span>{formatCurrency(ignoreTx.amount)}</span>
                <span className="font-mono text-slate-500 font-normal">{ignoreTx.date}</span>
              </div>
              <p className="mt-1 line-clamp-2 text-slate-600 font-medium">{ignoreTx.description}</p>
            </div>

            <label className="block text-xs font-bold text-slate-700 mb-1">
              Reason for Exemption (Optional)
            </label>
            <input
              autoFocus
              value={ignoreReason}
              onChange={(e) => setIgnoreReason(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void confirmIgnore();
                if (e.key === 'Escape') setIgnoreTx(null);
              }}
              placeholder="e.g. Vendor refund, profit on debt, inter-branch transfer"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500"
            />

            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setIgnoreTx(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void confirmIgnore()}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-900 text-white shadow-xs cursor-pointer"
              >
                Exclude Deposit
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Review & Apply Posting Modal */}
      {applyOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col border border-slate-200 overflow-hidden">
            {/* Modal Header */}
            <div className="p-6 border-b border-slate-100 flex items-start justify-between bg-slate-50/70">
              <div className="flex items-center gap-3">
                <div
                  className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 shadow-2xs"
                  style={{
                    backgroundColor: preset.lightBg,
                    color: preset.textColor,
                    border: `1px solid ${preset.lightBorder}`,
                  }}
                >
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900">Post Bank Collections to Ledgers</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Verified deposits will generate official fee collection records credited against student vouchers for{' '}
                    <b>{preview ? formatMonthName(preview.feeMonth) : ''}</b>.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={applying}
                onClick={() => setApplyOpen(false)}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto flex-1 space-y-4">
              {previewLoading && (
                <div className="py-16 text-center text-slate-400">
                  <Loader2 className="animate-spin inline w-8 h-8 text-teal-600" />
                  <p className="text-xs text-slate-500 mt-2 font-medium">Validating vouchers &amp; calculating posting balances...</p>
                </div>
              )}

              {applyError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-900 flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold block">Posting Error</span>
                    {applyError}
                  </div>
                </div>
              )}

              {preview && (
                <>
                  {/* Summary Bar */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 bg-slate-50 rounded-xl border border-slate-200">
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Ready to Post</div>
                      <div className="text-lg font-bold text-emerald-700 font-mono tabular-nums">
                        {preview.readyCount} collections
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Total Credit Amount</div>
                      <div className="text-lg font-bold text-slate-900 font-mono tabular-nums">
                        {formatCurrency(preview.readyTotal)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Skipped / Blocked</div>
                      <div className="text-lg font-bold text-slate-700 font-mono tabular-nums">
                        {preview.blockedCount > 0 ? (
                          <span className="text-rose-600">{preview.blockedCount} row(s)</span>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* What will be posted, summarised: students are not listed one by one */}
                  {(() => {
                    const t = preview.totals;
                    const parts = [
                      `Base dues ${formatCurrency(t.duesTotal)}`,
                      t.fineCount > 0 ? `Late fines ${formatCurrency(t.fineTotal)} (${t.fineCount} payment${t.fineCount === 1 ? '' : 's'})` : null,
                      t.excessCount > 0 ? `Advance credit ${formatCurrency(t.excessTotal)} (${t.excessCount} payment${t.excessCount === 1 ? '' : 's'})` : null,
                      t.partialCount > 0 ? `${t.partialCount} partial payment${t.partialCount === 1 ? '' : 's'}` : null,
                    ].filter(Boolean);
                    return preview.readyCount > 0 ? (
                      <p className="text-xs text-slate-600 px-1">{parts.join(' · ')}</p>
                    ) : null;
                  })()}

                  {/* Only the rows that will NOT be posted, with the reason */}
                  {preview.blockedCount > 0 && (
                    <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-3 text-xs">
                      <div className="font-bold text-rose-800 mb-1.5">Skipped ({preview.blockedCount})</div>
                      <ul className="space-y-1">
                        {preview.rows
                          .filter((r) => !r.ready)
                          .slice(0, 5)
                          .map((r) => (
                            <li key={r.txId} className="text-rose-900">
                              <span className="font-semibold">{r.studentName || 'Unassigned'}</span>
                              <span className="text-rose-700"> · {formatCurrency(r.amount)} · {r.date}</span>
                              <div className="text-[11px] text-rose-700">{r.blockedReason}</div>
                            </li>
                          ))}
                      </ul>
                      {preview.blockedCount > 5 && <div className="mt-1.5 text-[11px] text-rose-700">and {preview.blockedCount - 5} more</div>}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Modal Actions */}
            <div className="p-4 border-t border-slate-100 bg-slate-50 flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={applying}
                onClick={() => setApplyOpen(false)}
                className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200/60 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={applying || !preview || preview.readyCount === 0}
                onClick={() => void doApply()}
                style={preview && preview.readyCount > 0 ? { backgroundColor: preset.primaryColor } : undefined}
                className="px-5 py-2.5 rounded-xl text-xs font-bold bg-teal-700 hover:bg-teal-800 text-white disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer flex items-center gap-2 shadow-xs transition active:scale-98"
              >
                {applying ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Posting Collections to Server...
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4" />
                    Confirm &amp; Post {preview?.readyCount || 0} Collection(s)
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface AssignCellProps {
  tx: StatementTxRow;
  focused: boolean;
  suggestions: Suggestion[];
  disabled?: boolean;
  onAccept: (s: Suggestion) => void;
  onOpen: () => void;
  onScan: () => void;
  onDeposit: () => void;
}

/** Small tag shown on a credit that was matched by scanning a voucher QR code. */
const QrBadge: React.FC<{ voucherNo?: string | null }> = ({ voucherNo }) => (
  <span
    className="inline-flex items-center gap-0.5 text-[9px] font-bold text-teal-800 bg-white border border-teal-300 px-1 rounded"
    title={voucherNo ? `Matched by scanning voucher ${voucherNo}` : 'Matched by scanning a voucher QR code'}
  >
    <QrCode className="w-2.5 h-2.5" />
    QR
  </span>
);

const AssignCell: React.FC<AssignCellProps> = ({
  tx,
  focused,
  suggestions,
  disabled = false,
  onAccept,
  onOpen,
  onScan,
  onDeposit,
}) => {
  if (disabled) {
    if (tx.status === 'assigned') {
      return (
        <div className="flex items-center gap-2.5 p-1.5 rounded-xl bg-slate-50 border border-slate-200 text-left select-none">
          <StudentAvatar name={tx.studentName || 'Student'} size="xs" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-slate-800 text-xs truncate">{tx.studentName}</span>
              <span className="font-mono text-[10px] text-slate-500 font-semibold">{tx.studentRegNo}</span>
              {tx.matchedVia === 'qr' && <QrBadge voucherNo={tx.matchedVoucherNo} />}
            </div>
            {tx.studentClass && <div className="text-[10px] text-slate-500">{tx.studentClass}</div>}
          </div>
          <span className="text-[10px] font-semibold text-slate-400 ml-auto pr-1 flex items-center gap-1">
            <Lock className="w-3 h-3 text-slate-400" />
            Locked
          </span>
        </div>
      );
    }

    return (
      <div className="flex items-center gap-1.5 text-xs text-slate-400 italic py-1 select-none">
        <Lock className="w-3 h-3 text-slate-400 shrink-0" />
        <span>Unassigned (Month locked)</span>
      </div>
    );
  }

  if (tx.status === 'assigned') {
    return (
      <button
        type="button"
        onClick={onOpen}
        className="text-left cursor-pointer group flex items-start gap-2.5 p-1.5 rounded-xl bg-teal-50/80 hover:bg-teal-100/70 border border-teal-200 transition"
        title="Click or press Enter to change student assignment"
      >
        <StudentAvatar name={tx.studentName || 'Student'} size="xs" className="mt-0.5" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="font-bold text-teal-900 text-xs truncate">{tx.studentName}</span>
            <span className="font-mono text-[10px] text-teal-700 font-semibold">{tx.studentRegNo}</span>
            {tx.matchedVia === 'qr' && <QrBadge voucherNo={tx.matchedVoucherNo} />}
          </div>
          {tx.studentClass && <div className="text-[10px] text-teal-700/80">{tx.studentClass}</div>}
          {tx.voucherDueDate && (
            <div className="mt-1 flex items-center gap-1">
              {tx.isOverdue ? (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 bg-amber-100/90 px-1.5 py-0.5 rounded border border-amber-300">
                  <Clock className="w-2.5 h-2.5 text-amber-600" />
                  Overdue (Due: {tx.voucherDueDate}{tx.voucherLateFeeRate ? `, Fine: Rs. ${tx.voucherLateFeeRate}` : ''})
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-800 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                  <Check className="w-2.5 h-2.5 text-emerald-600" />
                  On-time (Due: {tx.voucherDueDate})
                </span>
              )}
            </div>
          )}
        </div>
        <span className="text-[10px] font-bold text-teal-700 opacity-60 group-hover:opacity-100 ml-auto pr-1 shrink-0">
          Change
        </span>
      </button>
    );
  }

  const shown = suggestions.slice(0, 5);

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {shown.map((s, i) => (
        <button
          key={s.studentId}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onAccept(s);
          }}
          title={[`${s.name} (${s.regNo})`, ...s.reasons].join(' · ')}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs cursor-pointer shadow-2xs transition ${
            s.isOverdue
              ? 'border-amber-300 bg-amber-50/70 hover:bg-amber-100 hover:border-amber-400'
              : 'border-slate-200 bg-white hover:border-teal-500 hover:bg-teal-50/70'
          }`}
        >
          {focused && (
            <kbd className="text-[9px] font-bold font-mono bg-slate-100 border border-slate-200 text-slate-700 rounded px-1">
              {i + 1}
            </kbd>
          )}
          <span className="font-mono font-semibold text-slate-800 text-[11px]">{s.regNo}</span>
          {s.isOverdue && s.suggestedFine ? (
            <span className="text-[10px] font-bold text-amber-700 bg-amber-200/60 px-1 rounded">
              +Rs.{s.suggestedFine} fine
            </span>
          ) : null}
        </button>
      ))}

      <button
        type="button"
        onClick={onOpen}
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold text-teal-700 hover:bg-teal-50 hover:text-teal-800 transition cursor-pointer"
      >
        <Search className="w-3 h-3" />
        <span>{suggestions.length ? 'More...' : 'Find student'}</span>
      </button>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onScan();
        }}
        className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-teal-700 hover:bg-teal-50 hover:text-teal-800 border border-transparent hover:border-teal-200 transition cursor-pointer"
        title="Match by scanning the voucher QR code (S)"
        aria-label="Match by scanning the voucher QR code"
      >
        <QrCode className="w-4 h-4" />
      </button>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onDeposit();
        }}
        className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-teal-700 hover:bg-teal-50 hover:text-teal-800 border border-transparent hover:border-teal-200 transition cursor-pointer"
        title="This is the school cashier's deposit (C)"
        aria-label="Mark as the school cashier's deposit"
      >
        <Banknote className="w-4 h-4" />
      </button>
    </div>
  );
};

interface DuesFineSplitCellsProps {
  tx: StatementTxRow;
  tab: Tab;
  disabled: boolean;
  onUpdateSplit: (dues: number, fine: number) => void;
}

const DuesFineSplitCells: React.FC<DuesFineSplitCellsProps> = ({
  tx,
  tab,
  disabled,
  onUpdateSplit,
}) => {
  const isAssigned = tx.status === 'assigned';
  const isApplied = tx.status === 'applied';

  const currentDues = tx.duesAmount !== null && tx.duesAmount !== undefined ? tx.duesAmount : tx.amount;
  const currentFine = tx.fineAmount !== null && tx.fineAmount !== undefined ? tx.fineAmount : 0;

  const [duesInput, setDuesInput] = useState<string>(String(currentDues));
  const [fineInput, setFineInput] = useState<string>(String(currentFine));
  const [isEditing, setIsEditing] = useState(false);

  useEffect(() => {
    if (!isEditing) {
      setDuesInput(String(currentDues));
      setFineInput(String(currentFine));
    }
  }, [currentDues, currentFine, isEditing]);

  if (tx.status === 'deposit') {
    return (
      <>
        <td className="px-3 py-3 text-right font-mono text-slate-300 select-none">—</td>
        <td className="px-3 py-3 text-right font-mono text-slate-300 select-none">—</td>
      </>
    );
  }

  if (!isAssigned && !isApplied) {
    return (
      <>
        <td className="px-3 py-3 text-right font-mono text-slate-300 select-none">—</td>
        <td className="px-3 py-3 text-right font-mono text-slate-300 select-none">—</td>
      </>
    );
  }

  if (isApplied) {
    const dues = tx.duesAmount ?? tx.amount;
    const fine = tx.fineAmount ?? 0;
    return (
      <>
        <td className="px-3 py-3 text-right font-mono font-semibold text-slate-800 tabular-nums">
          {formatCurrency(dues)}
        </td>
        <td className="px-3 py-3 text-right font-mono tabular-nums">
          {fine > 0 ? (
            <span className="text-amber-700 font-semibold">{formatCurrency(fine)}</span>
          ) : (
            <span className="text-slate-400">Rs. 0</span>
          )}
        </td>
      </>
    );
  }

  const numDues = parseFloat(duesInput) || 0;
  const numFine = parseFloat(fineInput) || 0;
  const totalAllocated = Math.round((numDues + numFine) * 100) / 100;
  const diff = Math.round((tx.amount - totalAllocated) * 100) / 100;
  const isOverAllocated = diff < -0.01;
  const isBalanced = Math.abs(diff) <= 0.01;

  const handleCommit = (newDuesStr: string, newFineStr: string) => {
    setIsEditing(false);
    const d = Math.max(0, parseFloat(newDuesStr) || 0);
    const f = Math.max(0, parseFloat(newFineStr) || 0);
    if (d + f <= tx.amount + 0.01) {
      if (d !== currentDues || f !== currentFine) {
        onUpdateSplit(d, f);
      }
    }
  };

  const setSplitDirect = (d: number, f: number) => {
    setDuesInput(String(d));
    setFineInput(String(f));
    setIsEditing(false);
    onUpdateSplit(d, f);
  };

  return (
    <>
      {/* Fee Input Cell */}
      <td className="px-3 py-3 text-right whitespace-nowrap">
        <div className="relative inline-flex items-center">
          <span className="absolute left-2 text-[10px] text-slate-400 font-mono select-none">Rs.</span>
          <NumericInput

            min="0"
            max={tx.amount}
            step="1"
            disabled={disabled}
            value={duesInput}
            onFocus={() => setIsEditing(true)}
            onChange={(e) => setDuesInput(e.target.value)}
            onBlur={() => handleCommit(duesInput, fineInput)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              }
            }}
            title="Base tuition and dues allocated to voucher"
            className={`w-24 pl-7 pr-1.5 py-1 text-right font-mono font-semibold text-xs rounded-lg border transition ${
              isOverAllocated
                ? 'border-rose-400 bg-rose-50 text-rose-900 focus:ring-rose-500'
                : 'border-slate-300 bg-white hover:border-slate-400 focus:border-teal-600 focus:ring-2 focus:ring-teal-500/20 text-slate-800'
            }`}
          />
        </div>
      </td>

      {/* Fine Input Cell */}
      <td className="px-3 py-3 text-right whitespace-nowrap">
        <div className="flex items-center justify-end gap-1">
        <div className="relative inline-flex items-center">
          <span className="absolute left-2 text-[10px] text-slate-400 font-mono select-none">Rs.</span>
          <NumericInput

            min="0"
            max={tx.amount}
            step="1"
            disabled={disabled}
            value={fineInput}
            onFocus={() => setIsEditing(true)}
            onChange={(e) => setFineInput(e.target.value)}
            onBlur={() => handleCommit(duesInput, fineInput)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              }
            }}
            title="Late payment fine surcharge"
            className={`w-20 pl-7 pr-1.5 py-1 text-right font-mono font-semibold text-xs rounded-lg border transition ${
              isOverAllocated
                ? 'border-rose-400 bg-rose-50 text-rose-900 focus:ring-rose-500'
                : numFine > 0
                ? 'border-amber-300 bg-amber-50/50 text-amber-900 focus:border-amber-500 focus:ring-amber-500/20'
                : 'border-slate-300 bg-white hover:border-slate-400 focus:border-teal-600 focus:ring-2 focus:ring-teal-500/20 text-slate-800'
            }`}
          />
        </div>
        {/* Quick Preset Actions Dropdown */}
          <div className="relative group inline-block text-left">
            <button
              type="button"
              disabled={disabled}
              className="p-1 text-slate-400 hover:text-slate-600 rounded hover:bg-slate-100 cursor-pointer transition"
              title="Quick split options (Waiver, Full Dues, Standard Fine)"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
            <div className="hidden group-hover:block absolute right-0 top-full z-20 w-44 p-1 bg-white rounded-xl shadow-lg border border-slate-200 text-left text-xs space-y-0.5">
              <button
                type="button"
                onClick={() => setSplitDirect(tx.amount, 0)}
                className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-100 text-slate-700 font-medium flex items-center justify-between"
              >
                <span>Full to Dues</span>
                <span className="text-[10px] text-slate-400">Fine 0</span>
              </button>
              {tx.voucherLateFeeRate && tx.voucherLateFeeRate > 0 && tx.amount > tx.voucherLateFeeRate && (
                <button
                  type="button"
                  onClick={() => setSplitDirect(tx.amount - (tx.voucherLateFeeRate || 0), tx.voucherLateFeeRate || 0)}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-100 text-slate-700 font-medium flex items-center justify-between"
                >
                  <span>Standard Fine Split</span>
                  <span className="text-[10px] text-amber-600">Rs. {tx.voucherLateFeeRate}</span>
                </button>
              )}
              {numFine > 0 && (
                <button
                  type="button"
                  onClick={() => setSplitDirect(numDues, 0)}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-100 text-rose-700 font-medium flex items-center justify-between"
                >
                  <span>Waive Fine (0)</span>
                  <span className="text-[10px] text-blue-600">+Adv</span>
                </button>
              )}
            </div>
          </div>
        </div>
        {isOverAllocated ? (
          <div className="mt-1 text-[10px] font-bold text-rose-700" title={`Total allocated (Rs. ${totalAllocated}) exceeds transaction credit (Rs. ${tx.amount})`}>
            Exceeds: +Rs.{Math.abs(diff)}
          </div>
        ) : !isBalanced ? (
          <div className="mt-1 text-[10px] font-bold text-blue-700" title={`Unallocated Rs. ${diff} will be held as advance credit in the student ledger`}>
            +Rs.{diff} Adv
          </div>
        ) : null}
      </td>

    </>
  );
};
