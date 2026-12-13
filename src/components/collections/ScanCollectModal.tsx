import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  QrCode,
  Trash2,
  Volume2,
  VolumeX,
  X,
  CheckCircle,
  AlertCircle,
  Pause,
  Play,
  Plus,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiScanVoucher } from '../../services/apiSync';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { useQrCamera } from '../../hooks/useQrCamera';
import { beep } from '../../utils/beep';
import { DatePicker } from '../DatePicker';
import { NumericInput } from '../NumericInput';
import { formatCurrency, formatMonthName } from '../../utils/feeMath';
import { PAYMENT_MODES, paymentModeText, type PaymentMode } from '../../utils/paymentMode';
import {
  precheckScan,
  type ScannedVoucherInfo,
  hasSavedScanDate,
  loadScanSettings,
  saveScanSettings,
  scanSettingsKey,
  voucherRemaining,
  isSettled,
  rowBaseAmount,
} from '../../utils/scanCollect';

interface Row {
  v: ScannedVoucherInfo; // what the server said about the voucher when it was scanned
  voucherId: string;
  fine: string; // typed by the operator; '' means none
  amount: string; // typed by the operator for an already-paid voucher; ignored otherwise
  date: string; // collection date, taken from the window's date when the voucher was scanned
  mode: PaymentMode; // payment mode, taken from the window's mode when the voucher was scanned
}

interface Props {
  onClose: () => void;
}

type Notice = { tone: 'ok' | 'error'; text: string } | null;

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const formatDisplayDate = (iso: string): string => {
  const parts = iso.split('-').map(Number);
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return iso;
  return `${parts[2]} ${SHORT_MONTHS[parts[1] - 1] ?? ''} ${parts[0]}`.trim();
};

export const ScanCollectModal: React.FC<Props> = ({ onClose }) => {
  const { currentUser, collectScannedVouchers, financialSaving, showToast, themeConfig } = useApp();
  const themeKey = themeConfig?.color || 'teal';

  const storageKey = scanSettingsKey(currentUser?.institutionId);
  const safeStorage = (): Storage | undefined => {
    try {
      return window.localStorage;
    } catch {
      return undefined;
    }
  };
  const initial = useMemo(() => loadScanSettings(safeStorage(), storageKey), [storageKey]);
  const [dateUsed, setDateUsed] = useState(() => hasSavedScanDate(safeStorage(), storageKey));

  const [date, setDate] = useState(initial.date);
  const [mode, setMode] = useState<PaymentMode>(initial.mode);
  const [muted, setMuted] = useState(initial.muted);
  const [rows, setRows] = useState<Row[]>([]);
  const [scanText, setScanText] = useState('');
  const [notice, setNotice] = useState<Notice>(null);
  const [posting, setPosting] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const scanInputRef = useRef<HTMLInputElement>(null);

  const sound = (kind: 'ok' | 'error') => {
    if (!muted) beep(kind);
  };

  // ---- A code arrived from the keyboard scanner, the camera or manual input --------------------------
  const rowsRef = useRef<Row[]>([]);
  rowsRef.current = rows;
  const optionsRef = useRef({ date, mode, muted });
  optionsRef.current = { date, mode, muted };

  const handleCode = useCallback(async (raw: string) => {
    const play = (kind: 'ok' | 'error') => {
      if (!optionsRef.current.muted) beep(kind);
    };
    const pre = precheckScan(raw, rowsRef.current.map((r) => r.v));
    if (pre.ok === false) {
      setNotice({ tone: 'error', text: pre.reason });
      play('error');
      return;
    }
    // The server decides whether this voucher can take a payment, so this screen follows the same rules as every other.
    const res = await apiScanVoucher(pre.code);
    if (!res.success || !res.result) {
      setNotice({ tone: 'error', text: res.error || 'The scan could not be checked.' });
      play('error');
      return;
    }
    if ('reason' in res.result) {
      setNotice({ tone: 'error', text: res.result.reason });
      play('error');
      return;
    }
    const v = res.result.voucher;
    if (rowsRef.current.some((r) => r.voucherId === v.voucherId)) {
      setNotice({ tone: 'error', text: `${v.voucherNo} is already in the list.` });
      play('error');
      return;
    }
    const { date: d, mode: m } = optionsRef.current;
    const row: Row = { v, voucherId: v.voucherId, fine: '', amount: '', date: d, mode: m };
    rowsRef.current = [row, ...rowsRef.current];
    setRows(rowsRef.current);
    setNotice({ tone: 'ok', text: `Added ${v.voucherNo}${v.studentName ? ` · ${v.studentName}` : ''}` });
    play('ok');
  }, []);

  const {
    videoRef,
    cameras,
    cameraOn,
    setCameraOn,
    cameraId,
    setCameraId,
    cameraError,
    cameraAvailable,
    cameraUnavailableReason,
  } = useQrCamera(handleCode, initial.cameraId);

  // Start the live camera automatically as soon as a camera device is detected.
  const autoStartedRef = useRef(false);
  useEffect(() => {
    if (autoStartedRef.current || !cameraAvailable) return;
    autoStartedRef.current = true;
    setCameraOn(true);
  }, [cameraAvailable, setCameraOn]);

  // Keep scan input ready for handheld USB scanners on open.
  useEffect(() => {
    scanInputRef.current?.focus();
  }, []);

  // Remember date (once used/chosen), mode, sound and camera for the next session (this browser, this school).
  useEffect(() => {
    saveScanSettings(safeStorage(), storageKey, { date: dateUsed ? date : '', mode, muted, cameraId });
  }, [date, dateUsed, mode, muted, cameraId, storageKey]);

  const submitScanText = () => {
    const text = scanText;
    if (!text.trim()) return;
    setScanText('');
    void handleCode(text);
  };

  const onScanKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === 'Tab') {
      if (!scanText.trim()) {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (!posting && !financialSaving) requestClose();
        }
        return;
      }
      e.preventDefault();
      submitScanText();
    }
  };

  // ---- List maths ------------------------------------------------------------------------------------
  const lines = rows.map((r) => {
    const v = r.v;
    const fine = Math.max(0, Number(r.fine) || 0);
    const settled = isSettled(v);
    const base = rowBaseAmount(v, r.amount);
    return { row: r, voucher: v, remaining: voucherRemaining(v), settled, base, fine };
  });
  const totalRemaining = lines.reduce((s, l) => s + l.base, 0);
  const missingAmount = lines.some((l) => l.settled && l.base <= 0);
  const totalFine = lines.reduce((s, l) => s + l.fine, 0);

  const post = async () => {
    if (posting || financialSaving || lines.length === 0) return;
    if (missingAmount) {
      setNotice({ tone: 'error', text: 'Enter the amount received for each voucher marked Already paid.' });
      sound('error');
      return;
    }
    setPosting(true);
    try {
      const res = await collectScannedVouchers(
        // The list shows the newest scan first; send in scan order so the first voucher scanned sets the session date.
        [...lines].reverse().map((l) => ({
          voucherId: l.voucher.voucherId,
          voucherNo: l.voucher.voucherNo,
          studentId: l.voucher.studentId,
          month: l.voucher.month,
          netDue: l.voucher.netDue,
          amountPaid: l.voucher.amountPaid,
          fine: l.fine,
          amount: l.settled ? l.base : undefined,
          date: l.row.date,
          paymentMode: l.row.mode,
        }))
      );
      if (res.success) {
        showToast(`Recorded ${res.count} collection${res.count === 1 ? '' : 's'}, total ${formatCurrency(res.total || 0)}.`, 'success');
        setDateUsed(true);
        setRows([]);
        setNotice(null);
        sound('ok');
        requestAnimationFrame(() => scanInputRef.current?.focus());
      } else {
        setNotice({ tone: 'error', text: res.error || 'The payments were not recorded. Nothing was saved.' });
        sound('error');
      }
    } finally {
      setPosting(false);
    }
  };

  const requestClose = () => {
    if (rows.length > 0 && !confirmClose) {
      setConfirmClose(true);
      return;
    }
    onClose();
  };
  useEscapeKey(requestClose, true, 1);

  const busy = posting || financialSaving;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-start sm:items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl w-full max-w-7xl shadow-2xl border border-slate-200 flex flex-col h-[92vh] max-h-[96vh]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-teal-50 text-teal-700 border border-teal-200 shrink-0">
              <QrCode className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900">Scan &amp; Collect</h3>
              <p className="text-xs text-slate-500 truncate">
                Scan voucher QR codes with the live camera or handheld scanner, review, then record all payments.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              className="inline-flex items-center justify-center gap-1.5 h-[34px] px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition cursor-pointer whitespace-nowrap"
              title={muted ? 'Sound is off' : 'Sound is on'}
            >
              {muted ? <VolumeX className="w-3.5 h-3.5 text-slate-500" /> : <Volume2 className="w-3.5 h-3.5 text-slate-500" />}
              <span>{muted ? 'Sound off' : 'Sound on'}</span>
            </button>
            <button
              type="button"
              onClick={requestClose}
              className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-500 hover:text-slate-700 transition cursor-pointer"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Main 2-column workspace: Always-visible large camera & scanner left, queue right */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
          {/* Left Pane: Always-visible Live Camera Feed + Barcode/Manual Input */}
          <aside className="shrink-0 lg:w-[400px] xl:w-[440px] border-b lg:border-b-0 lg:border-r border-slate-200 bg-slate-50/70 p-4 sm:p-5 flex flex-col gap-3.5 lg:overflow-y-auto custom-scrollbar">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800 min-w-0">
                <Camera className="w-4 h-4 text-teal-600 shrink-0" />
                <span>Camera Feed</span>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span className={`font-semibold truncate ${cameraOn ? 'text-emerald-700' : 'text-slate-500'}`}>
                  {cameraOn ? 'Live' : cameraAvailable ? 'Paused' : 'Unavailable'}
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {cameras.length > 1 && (
                  <select
                    value={cameraId}
                    onChange={(e) => setCameraId(e.target.value)}
                    className="h-[30px] max-w-[155px] rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 cursor-pointer"
                    aria-label="Camera"
                  >
                    <option value="">Default camera</option>
                    {cameras.map((c, i) => (
                      <option key={c.deviceId || i} value={c.deviceId}>
                        {c.label || `Camera ${i + 1}`}
                      </option>
                    ))}
                  </select>
                )}
                {cameraAvailable && (
                  <button
                    type="button"
                    onClick={() => setCameraOn((on) => !on)}
                    className="inline-flex items-center justify-center gap-1 h-[30px] px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 transition cursor-pointer whitespace-nowrap"
                    title={cameraOn ? 'Pause live camera preview' : 'Resume live camera preview'}
                  >
                    {cameraOn ? <Pause className="w-3.5 h-3.5 text-slate-500" /> : <Play className="w-3.5 h-3.5 text-teal-600" />}
                    <span>{cameraOn ? 'Pause' : 'Resume'}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Large always-visible 4:3 viewfinder */}
            <div className="w-full max-w-md mx-auto lg:max-w-none aspect-[4/3] min-h-[240px] rounded-xl overflow-hidden bg-slate-950 border border-slate-200 relative shadow-xs shrink-0">
              <video
                ref={videoRef}
                playsInline
                muted
                className={`w-full h-full object-cover transition-opacity duration-200 ${
                  cameraOn ? 'opacity-100' : 'opacity-0 pointer-events-none'
                }`}
              />

              {cameraOn ? (
                <>
                  {/* Clean framing reticle to help line up small printed QR codes */}
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-8">
                    <div className="w-48 h-48 sm:w-56 sm:h-56 relative">
                      <span className="absolute top-0 left-0 w-7 h-7 border-t-2 border-l-2 border-white/85 rounded-tl-lg" />
                      <span className="absolute top-0 right-0 w-7 h-7 border-t-2 border-r-2 border-white/85 rounded-tr-lg" />
                      <span className="absolute bottom-0 left-0 w-7 h-7 border-b-2 border-l-2 border-white/85 rounded-bl-lg" />
                      <span className="absolute bottom-0 right-0 w-7 h-7 border-b-2 border-r-2 border-white/85 rounded-br-lg" />
                    </div>
                  </div>
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent px-3.5 py-2.5 text-center">
                    <p className="text-[11px] font-medium text-white/95">
                      Center the voucher QR code inside the frame
                    </p>
                  </div>
                </>
              ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-5 text-center gap-3 bg-slate-900/95">
                  <div className="w-11 h-11 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-300">
                    <CameraOff className="w-5 h-5" />
                  </div>
                  <div className="space-y-1 max-w-xs">
                    <p className="text-xs font-bold text-white">
                      {cameraError
                        ? 'Camera permission needed'
                        : cameraAvailable
                        ? 'Camera preview paused'
                        : 'No live camera detected'}
                    </p>
                    <p className="text-[11px] text-slate-300 leading-relaxed">
                      {cameraError ||
                        (cameraAvailable
                          ? 'Resume the live feed to scan QR codes, or use a handheld scanner below.'
                          : cameraUnavailableReason || 'Connect a camera or use the voucher entry field below.')}
                    </p>
                  </div>
                  {cameraAvailable && (
                    <button
                      type="button"
                      onClick={() => setCameraOn(true)}
                      className="inline-flex items-center justify-center gap-1.5 h-[34px] px-3.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold transition cursor-pointer whitespace-nowrap"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>{cameraError ? 'Retry camera' : 'Start camera'}</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Scanner / manual entry field */}
            <div className="space-y-1.5">
              <label htmlFor="scan-collect-manual-input" className="block text-xs font-bold text-slate-700">
                Handheld scanner or voucher number
              </label>
              <div className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <QrCode className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="scan-collect-manual-input"
                    ref={scanInputRef}
                    value={scanText}
                    onChange={(e) => setScanText(e.target.value)}
                    onKeyDown={onScanKeyDown}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="Scan code or type voucher # & Enter"
                    className="w-full h-[34px] pl-9 pr-3 bg-white border border-slate-200 hover:border-slate-300 rounded-lg text-xs font-semibold text-slate-800 placeholder:text-slate-400 placeholder:font-normal focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 transition"
                    aria-label="Scan voucher"
                  />
                </div>
                <button
                  type="button"
                  onClick={submitScanText}
                  disabled={!scanText.trim()}
                  className="inline-flex items-center justify-center gap-1 h-[34px] px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5 text-slate-500" />
                  <span>Add</span>
                </button>
              </div>
            </div>

            {/* Scan result feedback */}
            {notice && (
              <div
                className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold ${
                  notice.tone === 'ok'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-rose-50 text-rose-800 border-rose-200'
                }`}
                role={notice.tone === 'error' ? 'alert' : 'status'}
              >
                {notice.tone === 'ok' ? (
                  <CheckCircle className="w-4 h-4 shrink-0 mt-px" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-px" />
                )}
                <span>{notice.text}</span>
              </div>
            )}
          </aside>

          {/* Right Pane: Session defaults & scanned vouchers table */}
          <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-white">
            {/* Defaults bar for incoming scans */}
            <div className="px-5 py-3 border-b border-slate-200/80 bg-white flex flex-wrap items-end justify-between gap-4 shrink-0">
              <div className="flex flex-wrap items-end gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Date for next scans
                  </label>
                  <DatePicker
                    value={date}
                    onChange={(d) => {
                      if (d) {
                        setDate(d);
                        setDateUsed(true);
                      }
                    }}
                    size="field"
                    themeColor={themeKey}
                    idPrefix="scan-collect-date"
                    className="w-40"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Mode for next scans
                  </label>
                  <div className="inline-flex items-center gap-0.5 h-[34px] rounded-xl border border-slate-200/80 bg-slate-100 p-0.5">
                    {PAYMENT_MODES.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setMode(m)}
                        className={`h-[28px] px-3 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                          mode === m
                            ? 'bg-white text-slate-900 shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {paymentModeText(m)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="text-xs text-slate-500 font-medium tabular-nums pb-1">
                <strong className="font-bold text-slate-900">{lines.length}</strong>{' '}
                queued
                <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                Total{' '}
                <strong className="font-bold font-mono text-slate-900">
                  {formatCurrency(totalRemaining + totalFine)}
                </strong>
              </div>
            </div>

            {/* Scanned vouchers list */}
            <div className="p-4 sm:p-5 flex-1 min-h-0 overflow-y-auto custom-scrollbar flex flex-col">
              {lines.length === 0 ? (
                <div className="flex-1 min-h-56 flex flex-col items-center justify-center border border-dashed border-slate-200 rounded-xl px-6 py-10 text-center gap-2.5 bg-slate-50/40">
                  <div className="w-12 h-12 rounded-2xl bg-white border border-slate-200 flex items-center justify-center text-slate-400 shadow-2xs">
                    <QrCode className="w-6 h-6" />
                  </div>
                  <h4 className="text-sm font-bold text-slate-800">Ready to scan vouchers</h4>
                  <p className="text-xs text-slate-500 max-w-md leading-relaxed">
                    Hold each fee voucher QR code in front of the live camera feed, or scan with a handheld reader.
                    Vouchers queue here until you press <strong className="text-slate-700">Record</strong>.
                  </p>
                </div>
              ) : (
                <div className="border border-slate-200 rounded-xl overflow-x-auto shrink-0">
                  <table className="w-full text-left text-xs text-slate-700">
                    <thead className="bg-slate-100/90 font-bold text-slate-600 uppercase tracking-wider text-[11px] border-b border-slate-200 sticky top-0 z-10">
                      <tr>
                        <th className="p-2.5 w-8 text-center">#</th>
                        <th className="p-2.5">Voucher</th>
                        <th className="p-2.5">Student</th>
                        <th className="p-2.5 whitespace-nowrap">Date</th>
                        <th className="p-2.5 whitespace-nowrap">Mode</th>
                        <th className="p-2.5 text-right w-32">Amount</th>
                        <th className="p-2.5 text-right w-32">Fine</th>
                        <th className="p-2.5 w-10" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {lines.map((l, i) => (
                        <tr key={l.row.voucherId} className="hover:bg-slate-50/80">
                          <td className="p-2.5 text-center text-slate-400 tabular-nums">{lines.length - i}</td>
                          <td className="p-2.5">
                            <div className="font-mono font-bold text-slate-900 whitespace-nowrap">{l.voucher.voucherNo}</div>
                            <div className="text-[11px] text-slate-500">{formatMonthName(l.voucher.month)}</div>
                          </td>
                          <td className="p-2.5 min-w-36">
                            <div className="font-bold text-slate-900">{l.voucher.studentName || 'Unknown student'}</div>
                            <div className="text-[11px] text-slate-500">
                              {l.voucher.regNo ? `Reg #${l.voucher.regNo}` : ''}
                              {l.voucher.className ? ` · ${l.voucher.className}` : ''}
                            </div>
                          </td>
                          <td className="p-2.5 text-slate-700 font-medium tabular-nums whitespace-nowrap">
                            {formatDisplayDate(l.row.date)}
                          </td>
                          <td className="p-2.5 whitespace-nowrap">
                            <span
                              aria-label={`Mode for ${l.voucher.voucherNo}`}
                              className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200/80 text-[11px] font-semibold text-slate-700 whitespace-nowrap"
                            >
                              {paymentModeText(l.row.mode)}
                            </span>
                          </td>
                          <td className="p-2.5 text-right tabular-nums">
                            {l.settled ? (
                              <div className="flex flex-col items-end gap-1">
                                <span className="text-[10px] font-bold text-amber-800 bg-amber-100 border border-amber-300 px-1.5 py-0.5 rounded">
                                  Already paid
                                </span>
                                <NumericInput
                                  value={l.row.amount}
                                  min={0}
                                  placeholder="Amount"
                                  aria-label={`Amount received for ${l.voucher.voucherNo}`}
                                  onChange={(e) =>
                                    setRows((prev) =>
                                      prev.map((r) => (r.voucherId === l.row.voucherId ? { ...r, amount: e.target.value } : r))
                                    )
                                  }
                                  className="w-28 h-[34px] px-2 text-right font-mono font-semibold bg-white border border-amber-300 focus:border-amber-500 rounded-lg text-xs outline-hidden"
                                />
                              </div>
                            ) : (
                              <span className="font-bold font-mono text-slate-900">{formatCurrency(l.remaining)}</span>
                            )}
                          </td>
                          <td className="p-2.5 text-right">
                            <NumericInput
                              value={l.row.fine}
                              min={0}
                              placeholder="0"
                              aria-label={`Fine for ${l.voucher.voucherNo}`}
                              onChange={(e) =>
                                setRows((prev) => prev.map((r) => (r.voucherId === l.row.voucherId ? { ...r, fine: e.target.value } : r)))
                              }
                              className="w-24 h-[34px] px-2 text-right font-mono bg-white border border-slate-200 hover:border-slate-300 focus:border-teal-500 rounded-lg text-xs outline-hidden"
                            />
                          </td>
                          <td className="p-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setRows((prev) => prev.filter((r) => r.voucherId !== l.row.voucherId));
                              }}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                              aria-label={`Remove ${l.voucher.voucherNo}`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer: totals and the Record button */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 shrink-0 rounded-b-2xl">
          {confirmClose ? (
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-amber-900">
              <span>Discard {rows.length} scanned voucher{rows.length === 1 ? '' : 's'} that are not recorded yet?</span>
              <button
                type="button"
                onClick={onClose}
                className="h-[34px] px-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition cursor-pointer"
              >
                Discard and close
              </button>
              <button
                type="button"
                onClick={() => setConfirmClose(false)}
                className="h-[34px] px-3.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold transition cursor-pointer"
              >
                Keep scanning
              </button>
            </div>
          ) : (
            <div className="text-xs text-slate-600 tabular-nums">
              <strong className="font-bold text-slate-900">{lines.length}</strong> voucher{lines.length === 1 ? '' : 's'}
              <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
              Amount <strong className="font-mono font-bold text-slate-800">{formatCurrency(totalRemaining)}</strong>
              <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
              Fines <strong className="font-mono font-bold text-slate-800">{formatCurrency(totalFine)}</strong>
              <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
              Total <strong className="font-mono font-bold text-slate-900">{formatCurrency(totalRemaining + totalFine)}</strong>
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setRows([]);
                setNotice(null);
              }}
              disabled={rows.length === 0 || busy}
              className="inline-flex items-center justify-center h-[34px] px-3.5 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold transition cursor-pointer whitespace-nowrap"
            >
              Clear list
            </button>
            <button
              type="button"
              id="btn-scan-collect-record"
              onClick={post}
              disabled={lines.length === 0 || busy}
              className="inline-flex items-center justify-center h-[34px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-bold shadow-xs transition cursor-pointer whitespace-nowrap"
            >
              {busy ? 'Recording…' : `Record ${lines.length} collection${lines.length === 1 ? '' : 's'}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
