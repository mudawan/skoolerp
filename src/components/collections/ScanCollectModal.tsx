import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, CameraOff, Keyboard, QrCode, Trash2, Volume2, VolumeX, X, CheckCircle, AlertCircle } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { DatePicker } from '../DatePicker';
import { NumericInput } from '../NumericInput';
import { formatCurrency, formatMonthName } from '../../utils/feeMath';
import { PAYMENT_MODES, paymentModeText, type PaymentMode } from '../../utils/paymentMode';
import {
  checkScannedVoucher,
  loadScanSettings,
  saveScanSettings,
  scanSettingsKey,
  voucherRemaining,
} from '../../utils/scanCollect';

interface Row {
  voucherId: string;
  fine: string; // typed by the operator; '' means none
  date: string; // collection date, taken from the window's date when the voucher was scanned
  mode: PaymentMode; // payment mode, taken from the window's mode when the voucher was scanned
}

interface Props {
  onClose: () => void;
}

type Notice = { tone: 'ok' | 'error'; text: string } | null;

// ---- Short sounds (Web Audio, no files). The context is created on first use, after a click. ----------------
let audioCtx: AudioContext | null = null;
function beep(kind: 'ok' | 'error') {
  try {
    const Ctor = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctor) return;
    audioCtx = audioCtx || new Ctor();
    if (audioCtx.state === 'suspended') void audioCtx.resume();
    const tones = kind === 'ok' ? [{ f: 880, at: 0, len: 0.09 }] : [{ f: 220, at: 0, len: 0.12 }, { f: 220, at: 0.17, len: 0.12 }];
    tones.forEach(({ f, at, len }) => {
      const osc = audioCtx!.createOscillator();
      const gain = audioCtx!.createGain();
      osc.frequency.value = f;
      osc.type = 'sine';
      gain.gain.value = 0.15;
      osc.connect(gain).connect(audioCtx!.destination);
      const t0 = audioCtx!.currentTime + at;
      osc.start(t0);
      osc.stop(t0 + len);
    });
  } catch {
    /* no audio available: silently carry on */
  }
}

export const ScanCollectModal: React.FC<Props> = ({ onClose }) => {
  const { vouchers, students, classes, currentUser, isMonthLocked, collectScannedVouchers, financialSaving, showToast } = useApp();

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
  const [cameraId, setCameraId] = useState(initial.cameraId);
  const [rows, setRows] = useState<Row[]>([]);
  const [scanText, setScanText] = useState('');
  const [notice, setNotice] = useState<Notice>(null);
  const [posting, setPosting] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState('');

  const videoRef = useRef<HTMLVideoElement>(null);
  const lastCamCode = useRef<{ code: string; at: number }>({ code: '', at: 0 });

  // Remember date, mode, sound and camera for the next session (this browser, this school).
  useEffect(() => {
    saveScanSettings(safeStorage(), storageKey, { date, mode, muted, cameraId });
  }, [date, mode, muted, cameraId, storageKey]);


  const studentById = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);
  const classById = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);
  const voucherById = useMemo(() => new Map(vouchers.map((v) => [v.id, v])), [vouchers]);

  const sound = (kind: 'ok' | 'error') => {
    if (!muted) beep(kind);
  };

  // ---- A code arrived from the keyboard scanner, the camera or the keyboard ---------------------------
  const handleCode = useCallback(
    (raw: string) => {
      const res = checkScannedVoucher(raw, vouchers, rows.map((r) => r.voucherId), isMonthLocked, formatMonthName);
      if ('reason' in res) {
        setNotice({ tone: 'error', text: res.reason });
        sound('error');
        return;
      }
      setRows((prev) => [{ voucherId: res.voucher.id, fine: '', date, mode }, ...prev]);
      setNotice(null);
      sound('ok');
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [vouchers, rows, isMonthLocked, studentById, muted, date, mode]
  );
  const handleCodeRef = useRef(handleCode);
  handleCodeRef.current = handleCode;

  const onScanKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === 'Tab') {
      const text = scanText;
      if (!text.trim()) {
        if (e.key === 'Enter') e.preventDefault(); // Enter on an empty field does nothing: posting is the button
        return;
      }
      e.preventDefault();
      setScanText('');
      handleCode(text);
      return;
    }
  };

  // ---- Cameras present (counted without asking permission) -----------------------------------------------
  const hasMediaApi = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  const secure = typeof window !== 'undefined' && window.isSecureContext;
  useEffect(() => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    void navigator.mediaDevices
      .enumerateDevices()
      .then((d) => setCameras(d.filter((x) => x.kind === 'videoinput')))
      .catch(() => undefined);
  }, []);

  const cameraAvailable = hasMediaApi && secure && cameras.length > 0;
  const cameraUnavailableReason = cameraAvailable
    ? ''
    : !hasMediaApi || !secure
    ? 'Camera unavailable: this page needs HTTPS.'
    : 'No camera found on this device.';

  // ---- Camera scanning --------------------------------------------------------------------------------
  useEffect(() => {
    if (!cameraOn) return;
    let stopped = false;
    let timer = 0;
    let stream: MediaStream | null = null;
    setCameraError('');
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: cameraId ? { deviceId: { exact: cameraId } } : { facingMode: 'environment' },
          audio: false,
        });
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const video = videoRef.current!;
        video.srcObject = stream;
        await video.play();
        // After permission the browser reveals device names.
        void navigator.mediaDevices.enumerateDevices().then((d) => !stopped && setCameras(d.filter((x) => x.kind === 'videoinput')));

        const Detector = (window as any).BarcodeDetector;
        let detector: any = null;
        if (Detector) {
          try {
            const formats: string[] = (await Detector.getSupportedFormats?.()) || ['qr_code'];
            if (formats.includes('qr_code')) detector = new Detector({ formats: ['qr_code'] });
          } catch {
            detector = null;
          }
        }
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true });

        const tick = async () => {
          if (stopped) return;
          try {
            let code = '';
            if (video.readyState >= 2 && video.videoWidth > 0) {
              if (detector) {
                const found = await detector.detect(video);
                code = found?.[0]?.rawValue || '';
              } else if (ctx) {
                const w = Math.min(640, video.videoWidth);
                const h = Math.round((video.videoHeight / video.videoWidth) * w);
                canvas.width = w;
                canvas.height = h;
                ctx.drawImage(video, 0, 0, w, h);
                const img = ctx.getImageData(0, 0, w, h);
                code = jsQR(img.data, w, h)?.data || '';
              }
            }
            const now = Date.now();
            if (code && !(code === lastCamCode.current.code && now - lastCamCode.current.at < 3000)) {
              lastCamCode.current = { code, at: now };
              handleCodeRef.current(code);
            }
          } catch {
            /* a bad frame: try the next one */
          }
          timer = window.setTimeout(() => void tick(), 150);
        };
        void tick();
      } catch (err: any) {
        const name = err?.name || '';
        setCameraError(
          name === 'NotAllowedError'
            ? 'Camera permission was refused. Allow the camera for this site in the browser, then try again.'
            : name === 'NotFoundError' || name === 'OverconstrainedError'
            ? 'That camera is not available. Pick another one.'
            : 'Could not start the camera.'
        );
        setCameraOn(false);
      }
    })();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      if (videoRef.current) videoRef.current.srcObject = null;
    };
  }, [cameraOn, cameraId]);

  // ---- List maths --------------------------------------------------------------------------------------
  const lines = rows
    .map((r) => {
      const v = voucherById.get(r.voucherId);
      if (!v) return null;
      const fine = Math.max(0, Number(r.fine) || 0);
      return { row: r, voucher: v, remaining: voucherRemaining(v), fine };
    })
    .filter((x): x is NonNullable<typeof x> => !!x);
  const totalRemaining = lines.reduce((s, l) => s + l.remaining, 0);
  const totalFine = lines.reduce((s, l) => s + l.fine, 0);

  const post = async () => {
    if (posting || financialSaving || lines.length === 0) return;
    setPosting(true);
    try {
      const res = await collectScannedVouchers(
        // The list shows the newest scan first; send in scan order so the first voucher scanned sets the session date.
        [...lines].reverse().map((l) => ({ voucherId: l.voucher.id, fine: l.fine, date: l.row.date, paymentMode: l.row.mode }))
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

        {/* Scan input, hardware status, camera */}
        <div className="px-4 sm:px-5 py-3 space-y-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Keyboard className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={scanText}
                onChange={(e) => setScanText(e.target.value)}
                onKeyDown={onScanKeyDown}
                autoComplete="off"
                spellCheck={false}
                placeholder="Scan a voucher QR code (or type the voucher number and press Enter)"
                className="w-full pl-9 pr-3 py-2.5 border-2 border-teal-300 focus:border-teal-500 rounded-xl text-sm font-mono outline-hidden bg-white"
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

          {cameraOn && (
            <div className="flex flex-col sm:flex-row gap-3 items-start">
              <video ref={videoRef} playsInline muted className="w-full sm:w-72 aspect-video rounded-xl bg-black object-cover border border-slate-300" />
              <div className="space-y-1.5 text-xs text-slate-600">
                <p>Hold the voucher QR code in front of the camera. Each voucher is added once.</p>
                {cameras.length > 1 && (
                  <select
                    value={cameraId}
                    onChange={(e) => setCameraId(e.target.value)}
                    className="border border-slate-200 rounded-lg px-2 py-1.5 bg-white text-xs"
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
              </div>
            </div>
          )}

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
        <div className="px-4 sm:px-5 pb-3 flex-1 min-h-0 overflow-y-auto">
          {lines.length === 0 ? (
            <div className="border-2 border-dashed border-slate-200 rounded-xl py-10 text-center text-sm text-slate-400">
              Scanned vouchers will appear here. Nothing is recorded until you press <strong className="text-slate-500">Record</strong>.
            </div>
          ) : (
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 font-bold text-slate-700 border-b border-slate-200 sticky top-0 z-10">
                  <tr>
                    <th className="p-2.5 w-8">#</th>
                    <th className="p-2.5">Voucher</th>
                    <th className="p-2.5">Student</th>
                    <th className="p-2.5 w-40">Date</th>
                    <th className="p-2.5 w-32">Mode</th>
                    <th className="p-2.5 text-right w-32">Voucher amount</th>
                    <th className="p-2.5 text-right w-36">Fine</th>
                    <th className="p-2.5 w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lines.map((l, i) => {
                    const stu = studentById.get(l.voucher.studentId);
                    const cls = classById.get(l.voucher.classId);
                    return (
                      <tr key={l.row.voucherId}>
                        <td className="p-2.5 text-slate-400">{lines.length - i}</td>
                        <td className="p-2.5">
                          <div className="font-mono font-bold text-slate-800">{l.voucher.voucherNo}</div>
                          <div className="text-[10px] text-slate-500">{formatMonthName(l.voucher.month)}</div>
                        </td>
                        <td className="p-2.5">
                          <div className="font-semibold text-slate-800">{stu?.name || 'Unknown student'}</div>
                          <div className="text-[10px] text-slate-500">
                            {stu?.regNo ? `Reg #${stu.regNo}` : ''}
                            {cls ? ` · ${cls.name}` : ''}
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
                        <td className="p-2.5 text-right font-bold text-slate-900">{formatCurrency(l.remaining)}</td>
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
