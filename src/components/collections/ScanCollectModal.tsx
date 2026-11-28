import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Camera, CameraOff, QrCode, Trash2, Volume2, VolumeX, X, CheckCircle, AlertCircle } from 'lucide-react';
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

export const ScanCollectModal: React.FC<Props> = ({ onClose }) => {
  const { currentUser, collectScannedVouchers, financialSaving, showToast } = useApp();

  const storageKey = scanSettingsKey(currentUser?.institutionId);
  const safeStorage = (): Storage | undefined => {
    try {
      return window.localStorage;
    } catch {
      return undefined;
    }
  };
  const initial = useMemo(() => loadScanSettings(safeStorage(), storageKey), [storageKey]);

  const [date, setDate] = useState(initial.date);
  const [mode, setMode] = useState<PaymentMode>(initial.mode);
  const [muted, setMuted] = useState(initial.muted);
  const [rows, setRows] = useState<Row[]>([]);
  const [scanText, setScanText] = useState('');
  const [notice, setNotice] = useState<Notice>(null);
  const [posting, setPosting] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);



  const sound = (kind: 'ok' | 'error') => {
    if (!muted) beep(kind);
  };

  // ---- A code arrived from the keyboard scanner, the camera or the keyboard ---------------------------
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
    setNotice(null);
    play('ok');
  }, []);
  const {
    videoRef, cameras, cameraOn, setCameraOn, cameraId, setCameraId, cameraError, cameraAvailable, cameraUnavailableReason,
  } = useQrCamera(handleCode, initial.cameraId);

  // Remember date, mode, sound and camera for the next session (this browser, this school).
  useEffect(() => {
    saveScanSettings(safeStorage(), storageKey, { date, mode, muted, cameraId });
  }, [date, mode, muted, cameraId, storageKey]);

  const onScanKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === 'Tab') {
      const text = scanText;
      if (!text.trim()) {
        if (e.key === 'Enter') e.preventDefault(); // Enter on an empty field does nothing: posting is the button
        return;
      }
      e.preventDefault();
      setScanText('');
      void handleCode(text);
      return;
    }
  };

  // ---- List maths --------------------------------------------------------------------------------------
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
        setRows([]);
        setNotice(null);
        sound('ok');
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
      <div
        className="bg-white rounded-2xl w-full max-w-6xl shadow-2xl border border-slate-200 flex flex-col h-[92vh] max-h-[96vh]"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3 border-b border-slate-200 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-teal-50 text-teal-700 border border-teal-200">
              <QrCode className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900">Scan &amp; Collect</h3>
              <p className="text-[11px] text-slate-500">Scan voucher QR codes, review the list, then record all payments.</p>
            </div>
          </div>
          <button type="button" onClick={requestClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer" aria-label="Close">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Date and mode given to each newly scanned voucher (remembered) and sound */}
        <div className="px-4 sm:px-5 py-3 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-end gap-x-5 gap-y-3 shrink-0">
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-500 mb-1">Date for next scans</label>
            <div className="flex items-center gap-2">
              <DatePicker value={date} onChange={(d) => d && setDate(d)} size="sm" idPrefix="scan-collect-date" />
            </div>
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-500 mb-1">Mode for next scans</label>
            <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5">
              {PAYMENT_MODES.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                    mode === m ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {paymentModeText(m)}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            className="ml-auto flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 text-xs font-semibold cursor-pointer"
            title={muted ? 'Sound is off' : 'Sound is on'}
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            <span>{muted ? 'Sound off' : 'Sound on'}</span>
          </button>
        </div>

        {/* Work area: scan input and list on the left, camera (when on) on the right */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
        <div className="flex-1 min-w-0 min-h-0 flex flex-col">
        {/* Scan input and camera button */}
        <div className="px-4 sm:px-5 py-3 space-y-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <QrCode className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                value={scanText}
                onChange={(e) => setScanText(e.target.value)}
                onKeyDown={onScanKeyDown}
                autoComplete="off"
                spellCheck={false}
                placeholder="Scan a voucher QR code (or type the voucher number and press Enter)"
                className="w-full h-10 pl-9 pr-3 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 placeholder:text-slate-400 placeholder:font-normal focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition shadow-xs"
                aria-label="Scan voucher"
              />
            </div>
            <button
              type="button"
              onClick={() => setCameraOn((on) => !on)}
              disabled={!cameraAvailable}
              title={cameraUnavailableReason}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                cameraOn ? 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100' : 'bg-teal-600 text-white border-teal-600 hover:bg-teal-700'
              }`}
            >
              {cameraOn ? <CameraOff className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
              {cameraOn ? 'Stop camera' : 'Use camera'}
            </button>
          </div>

          {cameraError && <p className="text-xs font-semibold text-rose-700">{cameraError}</p>}

          {notice && (
            <div
              className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs font-semibold ${
                notice.tone === 'ok' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-rose-50 text-rose-800 border-rose-200'
              }`}
              role="status"
            >
              {notice.tone === 'ok' ? <CheckCircle className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
              <span>{notice.text}</span>
            </div>
          )}
        </div>

        {/* Scanned list */}
        <div className="px-4 sm:px-5 pb-3 flex-1 min-h-0 overflow-y-auto flex flex-col">
          {lines.length === 0 ? (
            <div className="flex-1 min-h-40 flex items-center justify-center border-2 border-dashed border-slate-200 rounded-xl px-4 text-center text-sm text-slate-400">
              Scanned vouchers will appear here. Nothing is recorded until you press{' '}<strong className="text-slate-500">Record</strong>.
            </div>
          ) : (
            <div className="border border-slate-200 rounded-xl overflow-x-auto shrink-0">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 font-bold text-slate-700 border-b border-slate-200 sticky top-0 z-10">
                  <tr>
                    <th className="p-2.5 w-8">#</th>
                    <th className="p-2.5">Voucher</th>
                    <th className="p-2.5">Student</th>
                    <th className="p-2.5 w-52">Date</th>
                    <th className="p-2.5 w-32">Mode</th>
                    <th className="p-2.5 text-right w-32">Voucher amount</th>
                    <th className="p-2.5 text-right w-36">Fine</th>
                    <th className="p-2.5 w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lines.map((l, i) => {
                    return (
                      <tr key={l.row.voucherId}>
                        <td className="p-2.5 text-slate-400">{lines.length - i}</td>
                        <td className="p-2.5">
                          <div className="font-mono font-bold text-slate-800 whitespace-nowrap">{l.voucher.voucherNo}</div>
                          <div className="text-[10px] text-slate-500">{formatMonthName(l.voucher.month)}</div>
                        </td>
                        <td className="p-2.5 min-w-36">
                          <div className="font-semibold text-slate-800">{l.voucher.studentName || 'Unknown student'}</div>
                          <div className="text-[10px] text-slate-500">
                            {l.voucher.regNo ? `Reg #${l.voucher.regNo}` : ''}
                            {l.voucher.className ? ` · ${l.voucher.className}` : ''}
                          </div>
                        </td>
                        <td className="p-2.5">
                          <DatePicker
                            value={l.row.date}
                            onChange={(d) => d && setRows((prev) => prev.map((r) => (r.voucherId === l.row.voucherId ? { ...r, date: d } : r)))}
                            size="sm"
                            idPrefix={`scan-row-date-${l.row.voucherId}`}
                          />
                        </td>
                        <td className="p-2.5">
                          <select
                            value={l.row.mode}
                            onChange={(e) => {
                              const m = e.target.value as PaymentMode;
                              setRows((prev) => prev.map((r) => (r.voucherId === l.row.voucherId ? { ...r, mode: m } : r)));
                            }}
                            aria-label={`Mode for ${l.voucher.voucherNo}`}
                            className="border border-slate-200 rounded-lg px-2 py-1.5 bg-white text-xs"
                          >
                            {PAYMENT_MODES.map((m) => (
                              <option key={m} value={m}>
                                {paymentModeText(m)}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2.5 text-right">
                          {l.settled ? (
                            <div className="flex flex-col items-end gap-0.5">
                              <span className="text-[10px] font-bold text-amber-700 bg-amber-100 border border-amber-300 px-1.5 rounded">Already paid</span>
                              <NumericInput
                                value={l.row.amount}
                                min={0}
                                placeholder="Amount"
                                aria-label={`Amount received for ${l.voucher.voucherNo}`}
                                onChange={(e) =>
                                  setRows((prev) => prev.map((r) => (r.voucherId === l.row.voucherId ? { ...r, amount: e.target.value } : r)))
                                }
                                className="w-28 p-1.5 text-right bg-white border border-amber-300 focus:border-amber-500 rounded-lg text-xs outline-hidden"
                              />
                            </div>
                          ) : (
                            <span className="font-bold text-slate-900">{formatCurrency(l.remaining)}</span>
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
                            className="w-28 p-1.5 text-right bg-slate-50 border border-slate-200 focus:border-teal-500 focus:bg-white rounded-lg text-xs outline-hidden"
                          />
                        </td>
                        <td className="p-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setRows((prev) => prev.filter((r) => r.voucherId !== l.row.voucherId));
                            }}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            aria-label={`Remove ${l.voucher.voucherNo}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        </div>
        {/* Camera preview: its own column beside the list, so the list keeps its height */}
        {cameraOn && (
          <aside className="shrink-0 lg:w-64 border-t lg:border-t-0 lg:border-l border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
            <video ref={videoRef} playsInline muted className="w-full max-h-28 lg:max-h-none aspect-video rounded-xl bg-black object-cover border border-slate-300" />
            <p className="text-xs text-slate-600">Hold the voucher QR code in front of the camera. Each voucher is added once.</p>
            {cameras.length > 1 && (
              <select
                value={cameraId}
                onChange={(e) => setCameraId(e.target.value)}
                className="w-full border border-slate-200 rounded-lg px-2 py-1.5 bg-white text-xs"
                aria-label="Camera"
              >
                <option value="">Default (rear) camera</option>
                {cameras.map((c, i) => (
                  <option key={c.deviceId || i} value={c.deviceId}>
                    {c.label || `Camera ${i + 1}`}
                  </option>
                ))}
              </select>
            )}
          </aside>
        )}
        </div>

        {/* Footer: totals and the Record button */}
        <div className="px-4 sm:px-5 py-3 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 shrink-0 rounded-b-2xl">
          {confirmClose ? (
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-amber-900">
              <span>Discard {rows.length} scanned voucher{rows.length === 1 ? '' : 's'} that are not recorded yet?</span>
              <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer">
                Discard and close
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmClose(false);
                }}
                className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 font-bold cursor-pointer"
              >
                Keep scanning
              </button>
            </div>
          ) : (
            <div className="text-xs text-slate-600">
              <span className="font-bold text-slate-900">{lines.length}</span> voucher{lines.length === 1 ? '' : 's'} ·{' '}
              amount {formatCurrency(totalRemaining)} · fines {formatCurrency(totalFine)} ·{' '}
              <span className="font-bold text-slate-900">total {formatCurrency(totalRemaining + totalFine)}</span>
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
              className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold cursor-pointer"
            >
              Clear list
            </button>
            <button
              type="button"
              id="btn-scan-collect-record"
              onClick={post}
              disabled={lines.length === 0 || busy}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-bold shadow-xs cursor-pointer"
            >
              {busy ? 'Recording…' : `Record ${lines.length} collection${lines.length === 1 ? '' : 's'}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
