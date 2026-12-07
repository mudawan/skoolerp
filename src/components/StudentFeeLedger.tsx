import { CollectPaymentModal } from './vouchers/CollectPaymentModal';
import { useCollectPayment } from '../hooks/useCollectPayment';
import React, { useState, useMemo, useEffect } from 'react';
import { CSV_VOUCHER_NO, CSV_REFERENCE_NO } from '../utils/csvHeaders';
import { DEFAULT_PAYMENT_MODE, paymentModeText } from '../utils/paymentMode';
import { useApp } from '../context/AppContext';
import { useEscapeKey } from '../hooks/useEscapeKey';
import { FeeVoucher, PaymentTransaction, Student, VoucherItem } from '../types';
import { buildLatestVoucherMap, formatCurrency, formatMonthName, formatStudentAge, calculateAge, getEffectiveMultiple, roundUpToMultiple, getCurrencyCode, getStudentArrears, getStudentLedgerSummary } from '../utils/feeMath';
import { downloadCsv } from '../utils/csv';
import { buildLedgerWriteOffLines, ledgerRowStatus, isOpenLedgerStatus, sumWriteOffLines } from '../utils/ledgerWriteOff';
import { exportStudentFeeLedgerPdf, printStudentFeeLedgerPdf } from '../utils/pdfGenerator';
import { StudentAvatar } from './StudentAvatar';
import { PrintVoucherModal } from './PrintVoucherModal';
import { WriteOffModal } from './WriteOffModal';
import {
  AlertCircle,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardCopy,
  Clock,
  CreditCard,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Filter,
  Info,
  Loader2,
  Printer,
  Receipt,
  Save,
  Search,
  Send,
  Sparkles,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';

interface StudentFeeLedgerProps {
  initialStudentId?: string;
  onClose?: () => void;
  inModal?: boolean;
}

export const StudentFeeLedger: React.FC<StudentFeeLedgerProps> = ({
  initialStudentId,
  onClose,
  inModal = false,
}) => {
  const {
    students,
    classes,
    vouchers,
    isMonthLocked,
    transactions,
    ensureStudentHistory,
    institute,
    bankAccounts,
    templates,
    roundingMultiple,
    roundingEnabled,
    financialSaving,
    hasPermission,
    themeConfig,
    showToast,
    writeOffs,
  } = useApp();
  const [writeOffTarget, setWriteOffTarget] = useState<string | null>(null);
  const latestVoucherByStudent = useMemo(() => buildLatestVoucherMap(vouchers), [vouchers]);
  const canTakePayment = (v: { id: string; studentId: string; month: string }) =>
    latestVoucherByStudent.get(v.studentId)?.id === v.id && !isMonthLocked(v.month);


  // Search & Student Selection
  const [selectedStudentId, setSelectedStudentId] = useState<string>(initialStudentId || '');
  const [studentSearch, setStudentSearch] = useState(() => {
    if (initialStudentId) {
      const s = students.find((st) => st.id === initialStudentId);
      return s ? `${s.name} (${s.regNo})` : '';
    }
    return '';
  });
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);

  // Sync state if initialStudentId changes externally
  useEffect(() => {
    if (initialStudentId) {
      setSelectedStudentId(initialStudentId);
      const s = students.find((st) => st.id === initialStudentId);
      if (s) {
        setStudentSearch(`${s.name} (${s.regNo})`);
      }
    } else {
      setSelectedStudentId('');
      setStudentSearch('');
    }
  }, [initialStudentId, students]);

  // Filters & Sorting
  type LedgerSortColumn = 'month' | 'voucherNo' | 'collectionDate' | 'txnNo' | 'total' | 'deposit' | 'balance' | 'status' | 'sr';
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'Paid' | 'Partial' | 'Unpaid' | 'Written off'>('ALL');
  const [sortColumn, setSortColumn] = useState<LedgerSortColumn>('month');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [tableSearch, setTableSearch] = useState('');

  const handleSort = (col: LedgerSortColumn) => {
    if (sortColumn === col) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortColumn(col);
      setSortOrder(col === 'month' || col === 'total' || col === 'deposit' || col === 'balance' ? 'desc' : 'asc');
    }
  };

  const renderSortIcon = (col: LedgerSortColumn) => {
    if (sortColumn !== col) {
      return <ArrowUpDown className="w-3 h-3 text-slate-400 group-hover:text-slate-600 transition shrink-0" />;
    }
    return sortOrder === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-teal-700 shrink-0 font-bold" />
    ) : (
      <ArrowDown className="w-3 h-3 text-teal-700 shrink-0 font-bold" />
    );
  };

  // Modals & UI States
  const [selectedVoucherForPrint, setSelectedVoucherForPrint] = useState<FeeVoucher | null>(null);
  const [copiedToast, setCopiedToast] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const collect = useCollectPayment();
  const [activeTxnDetail, setActiveTxnDetail] = useState<PaymentTransaction | null>(null);

  useEscapeKey(() => {
    if (selectedVoucherForPrint) {
      setSelectedVoucherForPrint(null);
    } else if (activeTxnDetail) {
      setActiveTxnDetail(null);
    } else if (isDropdownOpen) {
      setIsDropdownOpen(false);
    } else if (inModal && onClose) {
      onClose();
    }
  }, !!(selectedVoucherForPrint || activeTxnDetail || isDropdownOpen || (inModal && onClose)));


  // Selected Student
  const currentStudent = students.find((s) => s.id === selectedStudentId);

  // The ledger shows a student's complete history; closed (locked) months are
  // loaded on demand.
  useEffect(() => {
    if (selectedStudentId) void ensureStudentHistory(selectedStudentId);
  }, [selectedStudentId, ensureStudentHistory]);
  const currentClass = currentStudent ? classes.find((c) => c.id === currentStudent.classId) : undefined;

  // Filtered Students for Combobox
  const filteredStudentsList = useMemo(() => {
    if (!studentSearch.trim()) return students.slice(0, 30);
    const q = studentSearch.toLowerCase().trim();
    return students
      .filter(
        (s) =>
          s.regNo.toLowerCase().includes(q) ||
          s.name.toLowerCase().includes(q) ||
          s.fatherName.toLowerCase().includes(q) ||
          classes.find((c) => c.id === s.classId)?.name.toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [students, studentSearch, classes]);

  // Student Vouchers
  const studentVouchers = useMemo(() => {
    if (!selectedStudentId) return [];
    return vouchers.filter((v) => v.studentId === selectedStudentId && v.status !== 'Reversed');
  }, [vouchers, selectedStudentId]);

  // Student Transactions
  const studentTransactions = useMemo(() => {
    if (!selectedStudentId) return [];
    return transactions.filter((t) => t.studentId === selectedStudentId);
  }, [transactions, selectedStudentId]);

  // Build Ledger Entries
  const ledgerEntries = useMemo(() => {
    const rawList = studentVouchers.map((v) => {
      const vTxns = studentTransactions.filter((t) => t.voucherId === v.id);
      const latestTxn = vTxns.sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
      )[0];

      // Authoritative deposit from active transactions; resets to 0 if transactions are deleted
      const txnsDeposit = vTxns.reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
      const effectiveDeposit = vTxns.length > 0 ? txnsDeposit : (v.status === 'Carried' ? (v.amountPaid || 0) : 0);

      // Every payment, oldest first, so a voucher paid in several goes is shown payment by payment.
      const payments = [...vTxns]
        .sort((a, b) => a.date.localeCompare(b.date) || String(a.txnNo).localeCompare(String(b.txnNo), undefined, { numeric: true }))
        .map((t) => ({
          id: t.id,
          date: t.date,
          txnNo: t.txnNo,
          paymentMode: t.paymentMode as string,
          referenceNo: t.referenceNo || '',
          amount: Number(t.amount) || 0,
        }));

      const balance = Math.max(0, v.netDue - effectiveDeposit);
      const isPaid = v.status === 'Paid' || (v.netDue > 0 && effectiveDeposit >= v.netDue);
      const effectiveStatus = ledgerRowStatus(v, effectiveDeposit);

      return {
        voucher: v,
        month: v.month,
        monthLabel: formatMonthName(v.month),
        voucherNo: v.voucherNo,
        collectionDate: latestTxn ? latestTxn.date : isPaid ? v.createdDate : '—',
        txnNo: latestTxn ? latestTxn.txnNo : vTxns.length > 0 ? `${vTxns.length} Txns` : '—',
        paymentMode: latestTxn ? latestTxn.paymentMode : vTxns[0]?.paymentMode || '',
        referenceNo: latestTxn?.referenceNo || '',
        total: v.netDue,
        deposit: effectiveDeposit,
        balance,
        status: effectiveStatus,
        txns: vTxns,
        payments,
        dueDate: v.dueDate,
      };
    });

    // Sort
    rawList.sort((a, b) => {
      let comp = 0;
      switch (sortColumn) {
        case 'month':
          comp = a.month.localeCompare(b.month);
          break;
        case 'voucherNo':
          comp = a.voucherNo.localeCompare(b.voucherNo, undefined, { numeric: true });
          break;
        case 'collectionDate':
          comp = a.collectionDate.localeCompare(b.collectionDate);
          break;
        case 'txnNo':
          comp = a.txnNo.localeCompare(b.txnNo);
          break;
        case 'total':
          comp = a.total - b.total;
          break;
        case 'deposit':
          comp = a.deposit - b.deposit;
          break;
        case 'balance':
          comp = a.balance - b.balance;
          break;
        case 'status':
          comp = a.status.localeCompare(b.status);
          break;
        case 'sr':
          comp = a.month.localeCompare(b.month);
          break;
        default:
          comp = 0;
      }
      return sortOrder === 'desc' ? -comp : comp;
    });

    // Filter
    return rawList
      .filter((item) => {
        if (statusFilter === 'Paid') return item.status === 'Paid';
        if (statusFilter === 'Partial') return item.status === 'Partial';
        if (statusFilter === 'Unpaid') return isOpenLedgerStatus(item.status);
        if (statusFilter === 'Written off') return item.status === 'Written off';
        return true;
      })
      .filter((item) => {
        if (!tableSearch.trim()) return true;
        const q = tableSearch.toLowerCase();
        return (
          item.monthLabel.toLowerCase().includes(q) ||
          item.voucherNo.toLowerCase().includes(q) ||
          item.txnNo.toLowerCase().includes(q) ||
          item.collectionDate.includes(q) ||
          item.paymentMode.toLowerCase().includes(q) ||
          item.payments.some(
            (p) =>
              String(p.txnNo).toLowerCase().includes(q) ||
              p.date.includes(q) ||
              String(p.paymentMode).toLowerCase().includes(q) ||
              p.referenceNo.toLowerCase().includes(q)
          )
        );
      })
      .map((item, index) => ({
        ...item,
        serialNo: index + 1,
      }));
  }, [studentVouchers, studentTransactions, sortColumn, sortOrder, statusFilter, tableSearch]);

  // Standing write-offs are ledger lines of their own (amount from the write-off record, not from voucher balances).
  const allWriteOffLines = useMemo(
    () => buildLedgerWriteOffLines(writeOffs, selectedStudentId),
    [writeOffs, selectedStudentId]
  );
  const totalWrittenOff = sumWriteOffLines(allWriteOffLines);

  // Overall Financial Totals
  const totalDeposited = ledgerEntries.reduce((s, e) => s + e.deposit, 0);
  const summary = useMemo(
    () => getStudentLedgerSummary(studentVouchers, selectedStudentId, totalDeposited, undefined, totalWrittenOff),
    [studentVouchers, selectedStudentId, totalDeposited, totalWrittenOff]
  );
  const totalBilled = summary.billed;
  const totalBalance = summary.outstanding;
  const recoveryRate = summary.recoveryRate;
  const unpaidCount = ledgerEntries.filter((e) => isOpenLedgerStatus(e.status) && e.total > e.deposit).length;

  // Overdue months analysis: only open (not yet carried-forward) balances count.
  const studentArrears = useMemo(
    () => getStudentArrears(studentVouchers, selectedStudentId),
    [studentVouchers, selectedStudentId]
  );
  const nonZeroDueMonthsCount = studentArrears.arrearsMonths.length;
  const notYetDueMonthsCount = studentArrears.notYetDueMonths.length;
  const oldestOverdueMonth = studentArrears.oldestOpenMonth || null;

  // Availability of ledger records for action buttons
  const hasLedgerRecords = Boolean(currentStudent && ledgerEntries.length > 0);

  // 1. Copy to Clipboard (Tab-separated for Excel / Google Sheets)
  const handleCopyToClipboard = () => {
    if (!currentStudent) {
      showToast('Please select a student first.', 'info');
      return;
    }
    if (ledgerEntries.length === 0) {
      showToast('No billing or collection records found for this student.', 'info');
      return;
    }

    const headers = [
      'Sr #',
      'Fee Month',
      'Voucher #',
      'Collection Date',
      'Receipt / Txn #',
      'Payment Mode',
      `Total (${getCurrencyCode()})`,
      `Deposit (${getCurrencyCode()})`,
      `Balance (${getCurrencyCode()})`,
      'Status',
      `Payment Amount (${getCurrencyCode()})`,
    ];

    const rows = ledgerEntries.flatMap((e) => {
      const multi = e.payments.length >= 2;
      const main = [
        e.serialNo,
        e.monthLabel,
        e.voucherNo,
        multi ? 'Multiple' : e.collectionDate,
        multi ? `${e.payments.length} payments` : e.txnNo,
        multi ? 'Multiple' : e.paymentMode || '—',
        e.total,
        e.deposit,
        e.balance,
        e.status,
        '',
      ];
      const subs = multi
        ? e.payments.map((p, i) => [`${e.serialNo}.${i + 1}`, e.monthLabel, e.voucherNo, p.date, p.txnNo, p.paymentMode || '—', '', '', '', 'Payment', p.amount])
        : [];
      return [main, ...subs];
    });

    const titleInfo = `FEE COLLECTIONS LEDGER - ${currentStudent.name} (Reg #: ${currentStudent.regNo}) - Class: ${currentClass?.name || 'N/A'}\nTotal Billed: ${formatCurrency(totalBilled)} | Total Deposited: ${formatCurrency(totalDeposited)} | Outstanding Balance: ${formatCurrency(totalBalance)}${totalWrittenOff > 0 ? ` | Written off: ${formatCurrency(totalWrittenOff)}` : ''}\n\n`;

    const textContent =
      titleInfo +
      [headers.join('\t'), ...rows.map((r) => r.join('\t'))].join('\n') +
      `\n\tTOTAL\t\t\t\t\t${totalBilled}\t${totalDeposited}\t${totalBalance}\t\t` +
      (totalWrittenOff > 0 ? `\n\tBilled - Paid - Written off = Outstanding\t\t\t\t\t${totalBilled} - ${totalDeposited} - ${totalWrittenOff} = ${totalBalance}\t\t\t\t` : '');

    navigator.clipboard.writeText(textContent);
    setCopiedToast(true);
    showToast('Student fee ledger copied to clipboard.', 'success');
    setTimeout(() => setCopiedToast(false), 3500);
  };

  // 2. Export Excel / CSV
  const handleExportCsv = () => {
    if (!currentStudent) {
      showToast('Please select a student first.', 'info');
      return;
    }
    if (ledgerEntries.length === 0) {
      showToast('No billing or collection records found for this student.', 'info');
      return;
    }

    const headers = [
      'Serial No',
      'Fee Month',
      CSV_VOUCHER_NO,
      'Collection Date',
      'Receipt / Txn No',
      'Payment Mode',
      CSV_REFERENCE_NO,
      `Total Billed (${getCurrencyCode()})`,
      `Deposit Paid (${getCurrencyCode()})`,
      `Remaining Balance (${getCurrencyCode()})`,
      'Status',
      `Payment Amount (${getCurrencyCode()})`,
    ];

    const rows: (string | number)[][] = ledgerEntries.flatMap((e) => {
      const multi = e.payments.length >= 2;
      const main: (string | number)[] = [
        e.serialNo,
        `"${e.monthLabel}"`,
        `"${e.voucherNo}"`,
        `"${multi ? 'Multiple' : e.collectionDate}"`,
        `"${multi ? `${e.payments.length} payments` : e.txnNo}"`,
        `"${multi ? 'Multiple' : e.paymentMode || ''}"`,
        `"${multi ? '' : e.referenceNo || ''}"`,
        e.total,
        e.deposit,
        e.balance,
        `"${e.status}"`,
        '""',
      ];
      // One row per payment; the amount sits in its own column so the Deposit column still sums correctly.
      const subs: (string | number)[][] = multi
        ? e.payments.map((p, i) => [
            `"${e.serialNo}.${i + 1}"`,
            `"${e.monthLabel}"`,
            `"${e.voucherNo}"`,
            `"${p.date}"`,
            `"${p.txnNo}"`,
            `"${p.paymentMode || ''}"`,
            `"${p.referenceNo || ''}"`,
            '""',
            '""',
            '""',
            '"Payment"',
            p.amount,
          ])
        : [];
      return [main, ...subs];
    });

    // Add totals row
    rows.push([
      '',
      '"TOTAL"',
      '""',
      '""',
      '""',
      '""',
      '""',
      totalBilled,
      totalDeposited,
      totalBalance,
      '""',
      '""',
    ]);
    if (totalWrittenOff > 0) {
      rows.push([
        '', '"Billed - Paid - Written off = Outstanding"', '""', '""', '""', '""', '""',
        totalBilled, totalDeposited, totalBalance, `"Written off ${totalWrittenOff}"`, '""',
      ]);
    }

    const cleanReg = currentStudent.regNo.replace(/[^a-zA-Z0-9_-]/g, '_');
    downloadCsv(
      `Fee_Collections_${cleanReg}_${new Date().toISOString().split('T')[0]}.csv`,
      [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
    );
    showToast('Student fee ledger exported to CSV.', 'success');
  };

  // 3. Export PDF
  const handleExportPdf = async () => {
    if (!currentStudent) {
      showToast('Please select a student first.', 'info');
      return;
    }
    if (ledgerEntries.length === 0) {
      showToast('No billing or collection records found for this student.', 'info');
      return;
    }
    try {
      setIsExportingPdf(true);
      const context = { institute, bankAccounts, students, classes, templates, roundingMultiple: roundingEnabled ? roundingMultiple : 1 };
      await exportStudentFeeLedgerPdf(currentStudent, currentClass, ledgerEntries, summary, context);
      showToast('Student fee ledger PDF downloaded successfully!', 'success');
    } catch (err) {
      console.error('Failed to export student fee ledger PDF:', err);
      showToast('Failed to generate PDF. Please try again.', 'error');
    } finally {
      setIsExportingPdf(false);
    }
  };

  // 4. Quick Print (Prints the dedicated clean PDF ledger layout directly)
  const handlePrint = async () => {
    if (!currentStudent) {
      showToast('Please select a student first.', 'info');
      return;
    }
    if (ledgerEntries.length === 0) {
      showToast('No billing or collection records found for this student.', 'info');
      return;
    }
    try {
      setIsPrinting(true);
      const context = { institute, bankAccounts, students, classes, templates, roundingMultiple: roundingEnabled ? roundingMultiple : 1 };
      await printStudentFeeLedgerPdf(currentStudent, currentClass, ledgerEntries, summary, context);
    } catch (err) {
      console.error('Failed to print student fee ledger:', err);
      showToast('Failed to open print preview. Please try again.', 'error');
    } finally {
      setIsPrinting(false);
    }
  };

  // Direct Collection Handler
  const handleOpenCollectModal = (voucher: FeeVoucher) =>
    collect.open(voucher, { notes: `Direct student ledger collection for ${voucher.voucherNo}` });

  return (
    <div className="space-y-6 print:space-y-4">
      {/* Student Selector & Quick Actions */}
      <div className="bg-white px-5 py-4 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <label className="text-xs font-bold text-slate-700 whitespace-nowrap shrink-0 hidden md:inline">
            Student:
          </label>
          {/* Student Combobox / Quick Selector */}
          <div className="relative w-full sm:w-96">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Search Reg #, Name, Class..."
                value={studentSearch}
                onChange={(e) => {
                  setStudentSearch(e.target.value);
                  setIsDropdownOpen(true);
                }}
                onFocus={() => setIsDropdownOpen(true)}
                className="w-full h-[34px] pl-9 pr-8 bg-white border border-slate-200 hover:border-slate-300 rounded-lg text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 transition"
              />
              {studentSearch || selectedStudentId ? (
                <button
                  type="button"
                  onClick={() => {
                    setStudentSearch('');
                    setSelectedStudentId('');
                    setIsDropdownOpen(false);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  title="Clear selection"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : (
                <ChevronDown className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              )}
            </div>

            {/* Autocomplete Dropdown */}
            {isDropdownOpen && (
              <>
                <div
                  className="fixed inset-0 z-30"
                  onClick={() => setIsDropdownOpen(false)}
                />
                <div className="absolute top-full left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-xl z-40 max-h-64 overflow-y-auto divide-y divide-slate-100">
                  {filteredStudentsList.length > 0 ? (
                    filteredStudentsList.map((s) => {
                      const cls = classes.find((c) => c.id === s.classId);
                      const isSel = s.id === selectedStudentId;
                      return (
                        <button
                          key={s.id}
                          onClick={() => {
                            setSelectedStudentId(s.id);
                            setStudentSearch(`${s.name} (${s.regNo})`);
                            setIsDropdownOpen(false);
                          }}
                          className={`w-full text-left p-2.5 hover:bg-slate-50 flex items-center gap-2.5 transition cursor-pointer ${
                            isSel ? 'bg-teal-50/70 font-bold' : ''
                          }`}
                        >
                          <StudentAvatar photoUrl={s.photoUrl} name={s.name} size="xs" />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-slate-900 truncate">
                                {s.name}
                              </span>
                              <span className="text-[10px] font-mono font-bold text-teal-700 bg-teal-50 px-1.5 py-0.5 rounded">
                                {s.regNo}
                              </span>
                            </div>
                            <span className="text-[11px] text-slate-500 truncate block">
                              {cls?.name || 'Class'} &bull; {s.fatherName}
                            </span>
                          </div>
                        </button>
                      );
                    })
                  ) : (
                    <div className="p-3 text-center text-xs text-slate-400 italic">
                      No matching student found.
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Header Action Buttons for Export PDF & Print Ledger */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            id="btn-ledger-header-export-pdf"
            type="button"
            onClick={handleExportPdf}
            disabled={!hasLedgerRecords || isExportingPdf || isPrinting}
            className={`inline-flex items-center justify-center gap-1.5 h-[34px] px-3.5 rounded-xl text-xs font-bold shadow-xs transition whitespace-nowrap shrink-0 ${
              !hasLedgerRecords
                ? 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                : 'bg-slate-900 hover:bg-slate-800 text-white cursor-pointer'
            }`}
            title={
              !currentStudent
                ? 'Select a student to export PDF ledger'
                : !hasLedgerRecords
                ? 'No fee or collection records available for this student'
                : 'Export official printable PDF statement'
            }
          >
            {isExportingPdf ? (
              <Loader2 className="w-4 h-4 animate-spin text-teal-400" />
            ) : (
              <FileText className="w-4 h-4 text-teal-400" />
            )}
            <span>{isExportingPdf ? 'Exporting...' : 'Export PDF'}</span>
          </button>

          <button
            id="btn-ledger-header-print"
            type="button"
            onClick={handlePrint}
            disabled={!hasLedgerRecords || isPrinting || isExportingPdf}
            className={`inline-flex items-center justify-center gap-1.5 h-[34px] px-3.5 rounded-xl text-xs font-bold shadow-xs transition whitespace-nowrap shrink-0 ${
              !hasLedgerRecords
                ? 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                : 'bg-teal-700 hover:bg-teal-800 text-white cursor-pointer'
            }`}
            title={
              !currentStudent
                ? 'Select a student to print ledger statement'
                : !hasLedgerRecords
                ? 'No fee or collection records available for this student'
                : 'Print official clean ledger statement'
            }
          >
            {isPrinting ? (
              <Loader2 className="w-4 h-4 animate-spin text-white" />
            ) : (
              <Printer className="w-4 h-4" />
            )}
            <span>{isPrinting ? 'Preparing...' : 'Print Ledger'}</span>
          </button>
        </div>
      </div>

      {currentStudent ? (
        <>
          {/* Selected Student Banner & Profile Card */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs">
            {/* Dedicated Print Only Header */}
            <div className="hidden print:block mb-4 border-b border-slate-300 pb-3">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  {institute.logoUrl && (
                    <img
                      src={institute.logoUrl}
                      alt={institute.name}
                      className="w-12 h-12 object-contain rounded-lg border border-slate-200 shrink-0"
                    />
                  )}
                  <div>
                    <h1 className="text-xl font-black text-slate-900 uppercase tracking-wide">
                      {institute.name || 'INSTITUTE NAME'}
                    </h1>
                    <p className="text-xs text-slate-600 mt-0.5">
                      {[
                        institute.address,
                        institute.phone ? `Phone: ${institute.phone}` : '',
                        institute.email ? `Email: ${institute.email}` : '',
                        institute.regNo ? `Reg #: ${institute.regNo}` : '',
                      ]
                        .filter(Boolean)
                        .join('  •  ')}
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-xs font-bold text-teal-800 uppercase tracking-wider block">
                    STUDENT FEE COLLECTIONS & BILLING LEDGER
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Generated: {new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
              <div className="flex items-center gap-4">
                <StudentAvatar
                  photoUrl={currentStudent.photoUrl}
                  name={currentStudent.name}
                  size="md"
                />
                <div>
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h3 className="text-base font-bold text-slate-900">{currentStudent.name}</h3>
                    <span className="bg-teal-100 text-teal-800 text-[11px] font-mono font-bold px-2 py-0.5 rounded-md">
                      Reg #: {currentStudent.regNo}
                    </span>
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                        currentStudent.status === 'Active'
                          ? 'bg-emerald-100 text-emerald-800'
                          : currentStudent.status === 'Graduated'
                          ? 'bg-indigo-100 text-indigo-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {currentStudent.status}
                    </span>
                  </div>
                  <div className="flex items-center gap-4 text-xs text-slate-500 mt-1 flex-wrap font-medium">
                    <span>
                      <strong className="text-slate-700">Class:</strong>{' '}
                      {currentClass?.name || 'Unassigned'}
                    </span>
                    <span>&bull;</span>
                    <span>
                      <strong className="text-slate-700">Father:</strong>{' '}
                      {currentStudent.fatherName}
                    </span>
                    <span>&bull;</span>
                    <span>
                      <strong className="text-slate-700">Phone:</strong>{' '}
                      {currentStudent.fatherPhone || 'N/A'}
                    </span>
                    {currentStudent.dob && (
                      <>
                        <span>&bull;</span>
                        <span>
                          <strong className="text-slate-700">DOB & Age:</strong>{' '}
                          {currentStudent.dob}{' '}
                          <span className="text-teal-700 font-semibold bg-teal-50 px-1.5 py-0.5 rounded border border-teal-200/60">
                            {formatStudentAge(currentStudent.dob, 'full')}
                          </span>
                        </span>
                      </>
                    )}
                    {currentStudent.monthlyDiscount > 0 && (
                      <>
                        <span>&bull;</span>
                        <span className="text-emerald-700 font-bold">
                          Discount: {formatCurrency(currentStudent.monthlyDiscount)}/mo
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Action Buttons: Clipboard, Excel, PDF, Print */}
              <div className="flex items-center gap-2 flex-wrap print:hidden">
                <button
                  type="button"
                  id="btn-ledger-copy-clipboard"
                  onClick={handleCopyToClipboard}
                  disabled={!hasLedgerRecords}
                  className="inline-flex items-center justify-center gap-1.5 h-[34px] px-3.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold shadow-xs transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white whitespace-nowrap shrink-0"
                  title={
                    !hasLedgerRecords
                      ? 'No fee or collection records available to copy'
                      : 'Copy formatted ledger to clipboard for Excel / Sheets'
                  }
                >
                  {copiedToast ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-600" />
                      <span className="text-emerald-700">Copied!</span>
                    </>
                  ) : (
                    <>
                      <ClipboardCopy className="w-4 h-4 text-slate-500" />
                      <span>Copy to Clipboard</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  id="btn-ledger-export-excel"
                  onClick={handleExportCsv}
                  disabled={!hasLedgerRecords}
                  className="inline-flex items-center justify-center gap-1.5 h-[34px] px-3.5 bg-white hover:bg-slate-50 text-emerald-700 border border-emerald-200 hover:border-emerald-300 rounded-xl text-xs font-bold shadow-xs transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white whitespace-nowrap shrink-0"
                  title={
                    !hasLedgerRecords
                      ? 'No fee or collection records available to export'
                      : 'Download as Excel CSV'
                  }
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>Export Excel</span>
                </button>

                <button
                  type="button"
                  id="btn-ledger-export-pdf"
                  onClick={handleExportPdf}
                  disabled={!hasLedgerRecords || isExportingPdf || isPrinting}
                  className="inline-flex items-center justify-center gap-1.5 h-[34px] px-3.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold shadow-xs transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-slate-900 whitespace-nowrap shrink-0"
                  title={
                    !hasLedgerRecords
                      ? 'No fee or collection records available for this student'
                      : 'Export official printable PDF statement'
                  }
                >
                  {isExportingPdf ? (
                    <Loader2 className="w-4 h-4 animate-spin text-teal-400" />
                  ) : (
                    <FileText className="w-4 h-4 text-teal-400" />
                  )}
                  <span>{isExportingPdf ? 'Exporting...' : 'Export PDF'}</span>
                </button>

                <button
                  type="button"
                  id="btn-ledger-print"
                  onClick={handlePrint}
                  disabled={!hasLedgerRecords || isPrinting || isExportingPdf}
                  className="inline-flex items-center justify-center gap-1.5 h-[34px] px-3.5 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-bold shadow-xs transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-teal-700 whitespace-nowrap shrink-0"
                  title={
                    !hasLedgerRecords
                      ? 'No fee or collection records available for this student'
                      : 'Print official clean ledger statement'
                  }
                >
                  {isPrinting ? (
                    <Loader2 className="w-4 h-4 animate-spin text-white" />
                  ) : (
                    <Printer className="w-4 h-4" />
                  )}
                  <span>{isPrinting ? 'Preparing...' : 'Print Ledger'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Financial Summary Metric Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
            <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                Lifetime Billed
              </span>
              <span className="text-xl font-black text-slate-900 mt-1 block">
                {formatCurrency(totalBilled)}
              </span>
              <span className="text-[11px] text-slate-400 font-medium">
                Across {studentVouchers.length} billing cycle(s)
                {summary.openingBalance > 0 ? ` · incl. opening balance ${formatCurrency(summary.openingBalance)}` : ''}
              </span>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
              <span className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider block">
                Total Deposited / Paid
              </span>
              <span className="text-xl font-black text-emerald-700 mt-1 block">
                {formatCurrency(totalDeposited)}
              </span>
              <span className="text-[11px] text-emerald-600/80 font-medium">
                {studentTransactions.length} payment transaction(s)
              </span>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
              <span className="text-[11px] font-bold text-rose-600 uppercase tracking-wider block">
                Outstanding Balance
              </span>
              <span
                className={`text-xl font-black mt-1 block ${
                  totalBalance > 0 ? 'text-rose-600' : 'text-emerald-700'
                }`}
              >
                {formatCurrency(totalBalance)}
              </span>
              <span className="text-[11px] text-slate-400 font-medium">
                {unpaidCount > 0 ? `${unpaidCount} unpaid/partial voucher(s)` : 'All fees settled!'}
              </span>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
              <span className="text-[11px] font-bold text-teal-700 uppercase tracking-wider block">
                Settlement Rate
              </span>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="text-xl font-black text-teal-800">{recoveryRate}%</span>
                <span className="text-[11px] font-semibold text-slate-500">
                  {totalDeposited >= totalBilled && totalBilled > 0 ? '100% Cleared' : 'Recovery ratio'}
                </span>
              </div>
              <div className="w-full bg-slate-100 rounded-full h-1.5 mt-2 overflow-hidden">
                <div
                  className="bg-teal-600 h-full rounded-full transition-all"
                  style={{ width: `${Math.min(100, recoveryRate)}%` }}
                />
              </div>
            </div>

            {/* Box 5: Months with Non-Zero Due Balance (Arrears Streak) */}
            <div
              className={`p-4 rounded-2xl border shadow-xs transition ${
                nonZeroDueMonthsCount > 0
                  ? nonZeroDueMonthsCount >= 3
                    ? 'bg-rose-50/40 border-rose-200'
                    : 'bg-amber-50/40 border-amber-200'
                  : 'bg-emerald-50/30 border-emerald-200'
              }`}
            >
              <div className="flex items-center justify-between">
                <span
                  className={`text-[11px] font-bold uppercase tracking-wider block ${
                    nonZeroDueMonthsCount > 0
                      ? nonZeroDueMonthsCount >= 3
                        ? 'text-rose-700'
                        : 'text-amber-700'
                      : 'text-emerald-700'
                  }`}
                >
                  Unpaid Due Months
                </span>
                <span
                  className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                    nonZeroDueMonthsCount > 0
                      ? nonZeroDueMonthsCount >= 3
                        ? 'bg-rose-100 text-rose-800'
                        : 'bg-amber-100 text-amber-800'
                      : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  {nonZeroDueMonthsCount > 0
                    ? nonZeroDueMonthsCount >= 3
                      ? 'Arrears Streak'
                      : 'Pending'
                    : notYetDueMonthsCount > 0
                    ? 'Not Yet Due'
                    : 'All Settled'}
                </span>
              </div>
              <div className="flex items-baseline gap-1.5 mt-1">
                <span
                  className={`text-xl font-black ${
                    nonZeroDueMonthsCount > 0
                      ? nonZeroDueMonthsCount >= 3
                        ? 'text-rose-600'
                        : 'text-amber-600'
                      : 'text-emerald-700'
                  }`}
                >
                  {nonZeroDueMonthsCount} {nonZeroDueMonthsCount === 1 ? 'Month' : 'Months'}
                </span>
              </div>
              <span className="text-[11px] text-slate-500 font-medium block mt-0.5 truncate">
                {nonZeroDueMonthsCount > 0 && oldestOverdueMonth
                  ? `Due since ${formatMonthName(oldestOverdueMonth)}${notYetDueMonthsCount > 0 ? ` (+${notYetDueMonthsCount} not yet due)` : ''}`
                  : notYetDueMonthsCount > 0
                  ? 'Balance not yet past due date'
                  : 'Zero outstanding due cycles'}
              </span>
            </div>
          </div>

          {/* Table Toolbar & Search Filter */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white print:hidden">
              <div className="flex items-center gap-2">
                <h4 className="text-sm font-bold text-slate-900">
                  Fee Collections &amp; Billing Records ({ledgerEntries.length})
                </h4>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {/* Search within ledger */}
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Filter month, voucher #, txn..."
                    value={tableSearch}
                    onChange={(e) => setTableSearch(e.target.value)}
                    className="h-[34px] pl-8 pr-3 bg-white border border-slate-200 hover:border-slate-300 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 w-48 transition"
                  />
                </div>

                {/* Status Filter Buttons */}
                <div className="inline-flex items-center gap-0.5 h-[34px] bg-slate-100 border border-slate-200 rounded-lg p-0.5 text-xs font-bold">
                  {(['ALL', 'Paid', 'Partial', 'Unpaid', ...(allWriteOffLines.length > 0 ? ['Written off' as const] : [])] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`h-[28px] px-2.5 rounded-md transition cursor-pointer ${
                        statusFilter === st
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {st === 'ALL' ? 'All' : st}
                    </button>
                  ))}
                </div>

                {/* Sort toggle */}
                <button
                  type="button"
                  onClick={() => {
                    setSortColumn('month');
                    setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'));
                  }}
                  className="inline-flex items-center gap-1.5 h-[34px] px-3.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-bold cursor-pointer transition"
                  title="Toggle Chronological / Reverse Order"
                >
                  <ArrowUpDown className="w-3.5 h-3.5" />
                  <span>{sortColumn === 'month' ? (sortOrder === 'desc' ? 'Newest' : 'Oldest') : 'Sort: Month'}</span>
                </button>
              </div>
            </div>

            {/* Main Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-700">
                <thead className="bg-slate-100/90 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider text-[11px]">
                  <tr className="select-none">
                    <th
                      onClick={() => handleSort('sr')}
                      className="p-3 text-center w-12 cursor-pointer hover:bg-slate-200/70 transition group text-slate-700 whitespace-nowrap"
                      title="Click to sort by Sr #"
                    >
                      <div className="inline-flex items-center justify-center gap-1">
                        <span>Sr #</span>
                        {renderSortIcon('sr')}
                      </div>
                    </th>
                    <th
                      onClick={() => handleSort('month')}
                      className="p-3 cursor-pointer hover:bg-slate-200/70 transition group text-slate-700 whitespace-nowrap"
                      title="Click to sort by Fee Month"
                    >
                      <div className="flex items-center gap-1">
                        <span>Fee Month</span>
                        {renderSortIcon('month')}
                      </div>
                    </th>
                    <th
                      onClick={() => handleSort('voucherNo')}
                      className="p-3 cursor-pointer hover:bg-slate-200/70 transition group text-slate-700 whitespace-nowrap"
                      title="Click to sort by Voucher #"
                    >
                      <div className="flex items-center gap-1">
                        <span>Voucher #</span>
                        {renderSortIcon('voucherNo')}
                      </div>
                    </th>
                    <th
                      onClick={() => handleSort('collectionDate')}
                      className="p-3 cursor-pointer hover:bg-slate-200/70 transition group text-slate-700 whitespace-nowrap"
                      title="Click to sort by Collection Date"
                    >
                      <div className="flex items-center gap-1">
                        <span>Collection Date</span>
                        {renderSortIcon('collectionDate')}
                      </div>
                    </th>
                    <th
                      onClick={() => handleSort('txnNo')}
                      className="p-3 cursor-pointer hover:bg-slate-200/70 transition group text-slate-700 whitespace-nowrap"
                      title="Click to sort by Receipt / Txn #"
                    >
                      <div className="flex items-center gap-1">
                        <span>Receipt / Txn #</span>
                        {renderSortIcon('txnNo')}
                      </div>
                    </th>
                    <th
                      onClick={() => handleSort('total')}
                      className="p-3 text-right cursor-pointer hover:bg-slate-200/70 transition group text-slate-700 whitespace-nowrap"
                      title="Click to sort by Total Amount"
                    >
                      <div className="flex items-center justify-end gap-1">
                        <span>Total ({getCurrencyCode()})</span>
                        {renderSortIcon('total')}
                      </div>
                    </th>
                    <th
                      onClick={() => handleSort('deposit')}
                      className="p-3 text-right cursor-pointer hover:bg-slate-200/70 transition group text-slate-700 whitespace-nowrap"
                      title="Click to sort by Deposited Amount"
                    >
                      <div className="flex items-center justify-end gap-1">
                        <span>Deposit ({getCurrencyCode()})</span>
                        {renderSortIcon('deposit')}
                      </div>
                    </th>
                    <th
                      onClick={() => handleSort('balance')}
                      className="p-3 text-right cursor-pointer hover:bg-slate-200/70 transition group text-slate-700 whitespace-nowrap"
                      title="Click to sort by Remaining Balance"
                    >
                      <div className="flex items-center justify-end gap-1">
                        <span>Balance ({getCurrencyCode()})</span>
                        {renderSortIcon('balance')}
                      </div>
                    </th>
                    <th
                      onClick={() => handleSort('status')}
                      className="p-3 text-center cursor-pointer hover:bg-slate-200/70 transition group text-slate-700 whitespace-nowrap"
                      title="Click to sort by Payment Status"
                    >
                      <div className="inline-flex items-center justify-center gap-1">
                        <span>Status</span>
                        {renderSortIcon('status')}
                      </div>
                    </th>
                    <th className="p-3 text-center print:hidden">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ledgerEntries.length > 0 ? (
                    ledgerEntries.map((entry) => {
                      const multi = entry.payments.length >= 2;
                      return (
                        <React.Fragment key={entry.voucher.id}>
                        <tr className="hover:bg-slate-50/80 transition">
                          {/* Serial # */}
                          <td className="p-3 text-center font-bold text-slate-400">
                            {entry.serialNo}
                          </td>

                          {/* Fee Month */}
                          <td className="p-3 font-bold text-slate-900">
                            <span className="block">{entry.monthLabel}</span>
                            <span className="text-[10px] text-slate-400 font-medium">
                              Due: {entry.dueDate}
                            </span>
                          </td>

                          {/* Voucher # */}
                          <td className="p-3 font-mono font-bold text-teal-700">
                            {entry.voucherNo}
                          </td>

                          {/* Collection Date */}
                          <td className="p-3 font-medium text-slate-700">
                            {multi ? (
                              <span className="text-slate-500 italic">{entry.payments.length} payments</span>
                            ) : entry.collectionDate !== '—' ? (
                              <span className="font-semibold text-slate-900">
                                {entry.collectionDate}
                              </span>
                            ) : (
                              <span className="text-slate-400 italic">Pending</span>
                            )}
                          </td>

                          {/* Receipt / Txn # */}
                          <td className="p-3">
                            {multi ? (
                              <span className="text-slate-400 text-[11px]">See payments below</span>
                            ) : entry.txnNo !== '—' ? (
                              <div>
                                <span className="font-mono font-bold text-slate-800 block text-[11px]">
                                  {entry.txnNo}
                                </span>
                                {entry.paymentMode && (
                                  <span className="inline-block text-[10px] font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.2 rounded mt-0.5">
                                    {paymentModeText(entry.paymentMode)}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-400 text-[11px]">—</span>
                            )}
                          </td>

                          {/* Total */}
                          <td className="p-3 text-right font-bold text-slate-900">
                            {formatCurrency(entry.total)}
                          </td>

                          {/* Deposit */}
                          <td className="p-3 text-right font-bold text-emerald-700">
                            {entry.deposit > 0 ? (
                              formatCurrency(entry.deposit)
                            ) : (
                              <span className="text-slate-400 font-normal">—</span>
                            )}
                          </td>

                          {/* Balance */}
                          <td className="p-3 text-right font-bold">
                            {entry.balance === 0 ? (
                              <span className="text-emerald-700 font-bold bg-emerald-50 px-2 py-0.5 rounded">
                                {formatCurrency(0)}
                              </span>
                            ) : (
                              <span className="text-rose-600 font-bold bg-rose-50 px-2 py-0.5 rounded">
                                {formatCurrency(entry.balance)}
                              </span>
                            )}
                          </td>

                          {/* Status */}
                          <td className="p-3 text-center">
                            <span
                              className={`inline-block px-2.5 py-0.5 rounded-full font-bold text-[10.5px] ${
                                entry.status === 'Paid'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : entry.status === 'Partial'
                                  ? 'bg-amber-100 text-amber-800'
                                  : entry.status === 'Carried'
                                  ? 'bg-indigo-100 text-indigo-800'
                                  : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {entry.status}
                            </span>
                          </td>

                          {/* Action */}
                          <td className="p-3 text-center print:hidden">
                            <div className="flex items-center justify-center gap-1.5">
                              {/* View / Print Voucher */}
                              <button
                                onClick={() => setSelectedVoucherForPrint(entry.voucher)}
                                className="p-1.5 text-slate-600 hover:text-teal-700 hover:bg-teal-50 rounded-lg transition cursor-pointer"
                                title="View & Print Fee Voucher"
                              >
                                <Eye className="w-4 h-4" />
                              </button>

                              {/* Quick Collect Deposit (if allowed) */}
                              {(hasPermission('fees.collect') || hasPermission('fees.edit')) &&
                                entry.voucher.status !== 'Carried' &&
                                entry.voucher.status !== 'Reversed' &&
                                canTakePayment(entry.voucher) && (
                                <button
                                  onClick={() => handleOpenCollectModal(entry.voucher)}
                                  className={`px-2 py-1 rounded-lg font-bold text-[11px] shadow-2xs transition flex items-center gap-1 cursor-pointer ${
                                    entry.balance <= 0
                                      ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200'
                                      : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                  }`}
                                  title={entry.balance <= 0 ? 'Record Additional / Advance Deposit' : 'Deposit fee payment'}
                                >
                                  <Wallet className="w-3 h-3" />
                                  <span>Deposit</span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                        {multi &&
                          entry.payments.map((pay, i) => (
                            <tr key={pay.id} className="bg-slate-50/70 text-[11px]">
                              <td className="py-1.5 px-3 text-center text-slate-300"></td>
                              <td className="py-1.5 px-3 text-slate-400 text-right" colSpan={2}>
                                Payment {i + 1} of {entry.payments.length}
                              </td>
                              <td className="py-1.5 px-3 font-semibold text-slate-700">{pay.date}</td>
                              <td className="py-1.5 px-3">
                                <span className="font-mono font-bold text-slate-800 mr-1.5">{pay.txnNo}</span>
                                {pay.paymentMode && (
                                  <span className="inline-block text-[10px] font-semibold text-slate-500 bg-slate-100 px-1.5 rounded">
                                    {paymentModeText(pay.paymentMode as any)}
                                  </span>
                                )}
                                {pay.referenceNo && (
                                  <span className="ml-1.5 text-[10px] text-slate-500">Ref: {pay.referenceNo}</span>
                                )}
                              </td>
                              <td className="py-1.5 px-3" />
                              <td className="py-1.5 px-3 text-right font-semibold text-emerald-700">
                                {formatCurrency(pay.amount)}
                              </td>
                              <td className="py-1.5 px-3" colSpan={3} />
                            </tr>
                          ))}
                        </React.Fragment>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={10} className="p-10 text-center text-slate-400 italic">
                        No billing or collection records found for this student.
                      </td>
                    </tr>
                  )}
                </tbody>

                {/* Table Footer */}
                {ledgerEntries.length > 0 && (
                  <tfoot className="bg-slate-900 text-white font-bold border-t border-slate-800">
                    <tr>
                      <td colSpan={5} className="p-3 font-bold text-xs uppercase tracking-wider">
                        TOTAL STATEMENT SUMMARY (carried balances counted once):
                      </td>
                      <td className="p-3 text-right text-teal-300 text-xs">
                        {formatCurrency(totalBilled)}
                      </td>
                      <td className="p-3 text-right text-emerald-400 text-xs">
                        {formatCurrency(totalDeposited)}
                      </td>
                      <td className="p-3 text-right text-rose-300 text-xs">
                        {formatCurrency(totalBalance)}
                      </td>
                      <td colSpan={2} className="p-3 text-center text-amber-300 text-xs">
                        {recoveryRate}% Collected
                      </td>
                    </tr>
                    {totalWrittenOff > 0 && (
                      <tr>
                        <td colSpan={10} className="px-3 pb-3 pt-0 text-right text-[11px] font-semibold text-amber-300">
                          Billed {formatCurrency(totalBilled)} − Paid {formatCurrency(totalDeposited)} − Written off{' '}
                          {formatCurrency(totalWrittenOff)} = Outstanding {formatCurrency(totalBalance)}
                        </td>
                      </tr>
                    )}
                  </tfoot>
                )}
              </table>
            </div>
          </div>

          {/* Write-offs for this student */}
          {currentStudent && (() => {
            const mine = writeOffs.filter((w) => w.studentId === currentStudent.id);
            const owing = getStudentArrears(studentVouchers as any, currentStudent.id).outstanding;
            if (mine.length === 0 && !(owing > 0 && hasPermission('fees.writeoff'))) return null;
            return (
              <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-3 print:break-inside-avoid">
                <div className="flex items-center justify-between gap-3">
                  <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                    <Receipt className="w-4 h-4 text-teal-600" />
                    Write-offs ({mine.length})
                  </h4>
                  {owing > 0 && hasPermission('fees.writeoff') && (
                    <button
                      onClick={() => setWriteOffTarget(currentStudent.id)}
                      className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold rounded-lg text-[11px] cursor-pointer print:hidden"
                    >
                      Write Off Outstanding ({formatCurrency(owing)})
                    </button>
                  )}
                </div>
                {mine.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {mine.map((w) => (
                      <div
                        key={w.id}
                        className={`p-3.5 bg-slate-50 hover:bg-slate-100/70 border border-slate-200/80 rounded-xl text-xs space-y-2 transition ${w.reversedAt ? 'opacity-70' : ''}`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-bold text-slate-900">{w.writeOffNo}</span>
                          <span className={`font-bold px-2 py-0.5 rounded text-[10px] ${w.reversedAt ? 'bg-slate-200 text-slate-600' : 'bg-amber-100 text-amber-800'}`}>
                            {w.reversedAt ? 'Reversed' : 'Written off'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-slate-600">
                          <span>Date: {w.date}</span>
                          <span className={`font-bold text-sm ${w.reversedAt ? 'text-slate-400 line-through' : 'text-amber-700'}`}>
                            {formatCurrency(w.amount)}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 flex items-center justify-between border-t border-slate-200/60 pt-1.5">
                          <span>{w.reason || '—'}</span>
                          {w.createdByName && <span>By: {w.createdByName}</span>}
                        </div>
                        {w.reversedAt && (
                          <p className="text-[10px] text-slate-400 italic">
                            Reversed {w.reversedAt.slice(0, 10)}{w.reversalReason ? `: ${w.reversalReason}` : ''}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}
          <WriteOffModal studentId={writeOffTarget} onClose={() => setWriteOffTarget(null)} />

          {/* Dedicated Printable Signatures Footer */}
          <div className="hidden print:flex justify-between items-end mt-12 pt-8 text-xs text-slate-700 break-inside-avoid">
            <div className="text-center w-52 border-t border-slate-400 pt-1.5 font-medium">
              Prepared / Verified By
            </div>
            <div className="text-center w-52 border-t border-slate-400 pt-1.5 font-medium">
              Authorized Signatory / Stamp
            </div>
          </div>

          {/* Individual Payment Transactions History (Collapsible / Information) */}
          {studentTransactions.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-3 print:hidden">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                  <Receipt className="w-4 h-4 text-teal-600" />
                  Detailed Payment Transactions Log ({studentTransactions.length})
                </h4>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {studentTransactions.map((txn) => {
                  const matchedVoucher = vouchers.find((v) => v.id === txn.voucherId);
                  return (
                    <div
                      key={txn.id}
                      className="p-3.5 bg-slate-50 hover:bg-slate-100/70 border border-slate-200/80 rounded-xl text-xs space-y-2 transition"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-slate-900">{txn.txnNo}</span>
                        <span className="bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded text-[10px]">
                          {paymentModeText(txn.paymentMode)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-slate-600">
                        <span>Date: {txn.date}</span>
                        <span className="font-bold text-emerald-700 text-sm">
                          {formatCurrency(txn.amount)}
                        </span>
                      </div>

                      <div className="text-[11px] text-slate-500 flex items-center justify-between border-t border-slate-200/60 pt-1.5">
                        <span>Voucher: {matchedVoucher?.voucherNo || txn.voucherId}</span>
                        {txn.referenceNo && <span>Ref: {txn.referenceNo}</span>}
                      </div>

                      {txn.notes && (
                        <p className="text-[10px] text-slate-400 italic">{txn.notes}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="bg-white p-8 sm:p-12 rounded-2xl border border-slate-200/80 shadow-xs text-center space-y-6">
          <div className="max-w-md mx-auto space-y-3">
            <div className="w-14 h-14 rounded-2xl bg-teal-50 border border-teal-100 flex items-center justify-center mx-auto text-teal-600 shadow-2xs">
              <Search className="w-7 h-7" />
            </div>
            <h3 className="text-base font-bold text-slate-800">
              Select a Student to View Ledger
            </h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              Use the search bar above to look up any student by <span className="font-semibold text-slate-700">Registration #</span> (e.g. REG-1001), <span className="font-semibold text-slate-700">Student Name</span>, <span className="font-semibold text-slate-700">Father Name</span>, or <span className="font-semibold text-slate-700">Class</span>.
            </p>
          </div>

          {students.length > 0 && (
            <div className="max-w-2xl mx-auto pt-2 border-t border-slate-100">
              <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block mb-3">
                Quick Select Registered Students
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                {students.slice(0, 6).map((s) => {
                  const cls = classes.find((c) => c.id === s.classId);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setSelectedStudentId(s.id);
                        setStudentSearch(`${s.name} (${s.regNo})`);
                      }}
                      className="p-2.5 rounded-xl border border-slate-200 hover:border-teal-500/50 hover:bg-teal-50/30 text-left transition cursor-pointer flex items-center gap-2.5 group"
                    >
                      <StudentAvatar photoUrl={s.photoUrl} name={s.name} size="xs" />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-bold text-slate-800 group-hover:text-teal-700 truncate">
                            {s.name}
                          </span>
                          <span className="text-[10px] font-mono font-bold text-teal-600 bg-teal-50 px-1 rounded shrink-0">
                            {s.regNo}
                          </span>
                        </div>
                        <span className="text-[10px] text-slate-500 truncate block">
                          {cls?.name || 'Class'} &bull; {s.fatherName}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* View & Print Voucher Modal */}
      {selectedVoucherForPrint && (
        <PrintVoucherModal
          voucher={selectedVoucherForPrint}
          onClose={() => setSelectedVoucherForPrint(null)}
        />
      )}

      {/* Direct Deposit Collection Modal (shared with Collections, Vouchers and Defaulters) */}
      {collect.isOpen && <CollectPaymentModal collect={collect} themeColor={themeConfig?.color} />}
    </div>
  );
};
