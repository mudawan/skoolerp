import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CameraOff,
  CheckCircle2,
  Loader2,
  QrCode,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { useQrCamera } from '../../hooks/useQrCamera';
import { beep } from '../../utils/beep';
import { formatCurrency, formatMonthName } from '../../utils/feeMath';
import { loadScanSettings, saveScanSettings, scanSettingsKey } from '../../utils/scanCollect';
import { StudentAvatar } from '../../components/StudentAvatar';
import { bsApi } from './api';
import type { StatementTxRow, Suggestion } from './shared';

interface Props {
  tx: StatementTxRow;
  institutionId?: string;
  /** Called when the operator confirms the shown student. Resolves true when the assignment was saved. */
  onAssign: (s: Suggestion) => Promise<boolean>;
  onClose: () => void;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const formatDisplayDate = (iso: string): string => {
  const parts = iso.split('-').map(Number);
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return iso;
  return `${parts[2]} ${SHORT_MONTHS[parts[1] - 1] ?? ''} ${parts[0]}`.trim();
};

/**
 * One bank credit, one scan. The live camera starts on by default and a scanned voucher QR is looked up on the server
 * to preview the matched student. Enter (or Assign) links the credit; posting remains in Apply.
 */
export const BankScanModal: React.FC<Props> = ({ tx, institutionId, onAssign, onClose }) => {
  const storageKey = scanSettingsKey(institutionId);
  const safeStorage = (): Storage | undefined => {
    try {
      return window.localStorage;
    } catch {
      return undefined;
    }
  };
  const initialSettings = useMemo(() => loadScanSettings(safeStorage(), storageKey), [storageKey]);

  const [muted, setMuted] = useState(initialSettings.muted);
  const [scanText, setScanText] = useState('');
  const [found, setFound] = useState<Suggestion | null>(null);
  const [error, setError] = useState('');
  const [looking, setLooking] = useState(false);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const seq = useRef(0);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  const sound = (kind: 'ok' | 'error') => {
    if (!mutedRef.current) beep(kind);
  };

  // A valid scan stops the live feed so the operator can verify the student; a refused scan leaves it live.
  const camOffRef = useRef<() => void>(() => {});

  const lookup = async (raw: string) => {
    const code = raw.trim();
    if (!code) return;
    const mine = ++seq.current;
    setLooking(true);
    setError('');
    const res = await bsApi.scanLookup(tx.id, code);
    if (mine !== seq.current) return;
    setLooking(false);
    if (!res.success) {
      setFound(null);
      setError(res.error || 'The scan could not be checked.');
      sound('error');
    } else if ('reason' in res.result) {
      setFound(null);
      setError(res.result.reason);
      sound('error');
    } else {
      setFound(res.result.suggestion);
      camOffRef.current();
      sound('ok');
    }
  };
  const lookupRef = useRef(lookup);
  lookupRef.current = lookup;

  const cam = useQrCamera((code) => void lookupRef.current(code), initialSettings.cameraId);
  camOffRef.current = () => cam.setCameraOn(false);

  // Persist camera choice & mute state with the school's scan preferences.
  useEffect(() => {
    saveScanSettings(safeStorage(), storageKey, { ...initialSettings, muted, cameraId: cam.cameraId });
  }, [cam.cameraId, muted, storageKey]);

  // Keep the live camera on by default as soon as a camera device is detected.
  const autoStartedRef = useRef(false);
  useEffect(() => {
    if (autoStartedRef.current || !cam.cameraAvailable) return;
    autoStartedRef.current = true;
    cam.setCameraOn(true);
  }, [cam.cameraAvailable, cam.setCameraOn]);

  // Keep the cursor in the scan field on open and when camera state changes so USB scanners & Enter work seamlessly.
  useEffect(() => {
    inputRef.current?.focus();
  }, [cam.cameraOn]);

  const restartScan = () => {
    setFound(null);
    setError('');
    if (cam.cameraAvailable) cam.setCameraOn(true);
    inputRef.current?.focus();
  };

  const confirm = async () => {
    if (!found || saving) return;
    setSaving(true);
    const ok = await onAssign(found);
    setSaving(false);
    if (ok) onClose();
  };

  useEscapeKey(onClose, true, 1);

  const submitManual = () => {
    const text = scanText;
    if (!text.trim()) return;
    setScanText('');
    void lookup(text);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' && e.key !== 'Tab') return;
    const text = scanText;
    if (!text.trim()) {
      if (e.key === 'Enter' && found) {
        e.preventDefault();
        void confirm();
      }
      return;
    }
    e.preventDefault();
    setScanText('');
    void lookup(text);
  };

  const s = found;
  return (
    <div
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-slate-900/70 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="w-full max-w-4xl bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col max-h-[94vh]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-teal-50 text-teal-700 border border-teal-200 shrink-0">
              <QrCode className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900">Match by voucher QR</h3>
              <p className="text-xs text-slate-500 truncate">
                Point the voucher QR code at the live camera or scan with a handheld reader to identify the student.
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
              onClick={onClose}
              className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-500 hover:text-slate-700 transition cursor-pointer"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Main 2-column workspace: Live camera & scanner left, credit & matched student right */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-y-auto">
          {/* Left Pane: Always-visible live camera viewfinder + scanner input */}
          <aside className="shrink-0 md:w-[390px] lg:w-[420px] border-b md:border-b-0 md:border-r border-slate-200 bg-slate-50/70 p-4 sm:p-5 flex flex-col gap-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800 min-w-0">
                <Camera className="w-4 h-4 text-teal-600 shrink-0" />
                <span>Camera Feed</span>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span
                  className={`font-semibold truncate ${
                    cam.cameraOn ? 'text-emerald-700' : s ? 'text-teal-700' : 'text-slate-500'
                  }`}
                >
                  {cam.cameraOn ? 'Live' : s ? 'Matched' : cam.cameraAvailable ? 'Ready' : 'Unavailable'}
                </span>
              </div>

              {cam.cameras.length > 1 && (
                <select
                  value={cam.cameraId}
                  onChange={(e) => cam.setCameraId(e.target.value)}
                  className="h-[30px] max-w-[165px] rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 cursor-pointer"
                  aria-label="Camera"
                >
                  <option value="">Default camera</option>
                  {cam.cameras.map((c, i) => (
                    <option key={c.deviceId || i} value={c.deviceId}>
                      {c.label || `Camera ${i + 1}`}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Large 4:3 Viewfinder */}
            <div className="w-full max-w-md mx-auto md:max-w-none aspect-[4/3] min-h-[230px] rounded-xl overflow-hidden bg-slate-950 border border-slate-200 relative shadow-xs shrink-0">
              <video
                ref={cam.videoRef}
                playsInline
                muted
                className={`w-full h-full object-cover transition-opacity duration-200 ${
                  cam.cameraOn ? 'opacity-100' : 'opacity-0 pointer-events-none'
                }`}
              />

              {cam.cameraOn ? (
                <>
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-8">
                    <div className="w-44 h-44 sm:w-52 sm:h-52 relative">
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
              ) : s ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-5 text-center gap-3 bg-slate-900/95">
                  <div className="w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-300">
                    <CheckCircle2 className="w-5 h-5" />
                  </div>
                  <div className="space-y-1 max-w-xs">
                    <p className="text-xs font-bold text-white">Voucher matched</p>
                    <p className="text-[11px] text-slate-300 leading-relaxed">
                      Confirm the student on the right and click Assign, or resume the camera to scan another voucher.
                    </p>
                  </div>
                  {cam.cameraAvailable && (
                    <button
                      type="button"
                      onClick={restartScan}
                      className="inline-flex items-center justify-center gap-1.5 h-[34px] px-3.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-bold transition cursor-pointer whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Scan another</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-5 text-center gap-3 bg-slate-900/95">
                  <div className="w-11 h-11 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-300">
                    <CameraOff className="w-5 h-5" />
                  </div>
                  <div className="space-y-1 max-w-xs">
                    <p className="text-xs font-bold text-white">
                      {cam.cameraError ? 'Camera permission needed' : 'No live camera detected'}
                    </p>
                    <p className="text-[11px] text-slate-300 leading-relaxed">
                      {cam.cameraError ||
                        cam.cameraUnavailableReason ||
                        'Connect a camera or scan the voucher code below.'}
                    </p>
                  </div>
                  {cam.cameraAvailable && (
                    <button
                      type="button"
                      onClick={() => cam.setCameraOn(true)}
                      className="inline-flex items-center justify-center gap-1.5 h-[34px] px-3.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold transition cursor-pointer whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Retry camera</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Handheld scanner / manual entry field */}
            <div className="space-y-1.5">
              <label htmlFor="bank-scan-voucher-input" className="block text-xs font-bold text-slate-700">
                Handheld scanner or voucher number
              </label>
              <div className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <QrCode className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="bank-scan-voucher-input"
                    ref={inputRef}
                    type="text"
                    value={scanText}
                    onChange={(e) => setScanText(e.target.value)}
                    onKeyDown={onKeyDown}
                    aria-label="Scan voucher"
                    placeholder="Scan code or type voucher # & Enter"
                    autoComplete="off"
                    spellCheck={false}
                    className="w-full h-[34px] pl-9 pr-3 bg-white border border-slate-200 hover:border-slate-300 rounded-lg text-xs font-semibold text-slate-800 placeholder:text-slate-400 placeholder:font-normal focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 transition"
                  />
                </div>
                <button
                  type="button"
                  onClick={submitManual}
                  disabled={!scanText.trim() || looking}
                  className="inline-flex items-center justify-center h-[34px] px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                >
                  Check
                </button>
              </div>
            </div>

            {(error || (cam.cameraError && !cam.cameraOn)) && (
              <div
                className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-800"
                role="alert"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-px" />
                <span>{error || cam.cameraError}</span>
              </div>
            )}
          </aside>

          {/* Right Pane: Bank Credit Details & Matched Student */}
          <div className="flex-1 min-w-0 p-5 flex flex-col gap-5 bg-white">
            {/* Bank Credit Summary */}
            <div className="pb-4 border-b border-slate-200/80 space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-xs font-bold text-slate-700">Bank Credit</span>
                <div className="flex items-center gap-2 text-xs text-slate-600 tabular-nums">
                  <span>{formatDisplayDate(tx.date)}</span>
                  {tx.reference && (
                    <>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className="font-mono text-slate-700">{tx.reference}</span>
                    </>
                  )}
                  <span className="text-slate-300" aria-hidden="true">·</span>
                  <span className="font-mono font-bold text-sm text-slate-900">{formatCurrency(tx.amount)}</span>
                </div>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed break-words">
                {tx.description}
              </p>
            </div>

            {/* Matched Student Stage */}
            <div className="flex-1 flex flex-col min-h-[210px]">
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <span className="text-xs font-bold text-slate-700">Matched Student</span>
                {s && (
                  <button
                    type="button"
                    onClick={restartScan}
                    className="text-xs font-semibold text-teal-700 hover:text-teal-800 hover:underline cursor-pointer whitespace-nowrap"
                  >
                    Scan different voucher
                  </button>
                )}
              </div>

              {looking ? (
                <div className="flex-1 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-col items-center justify-center gap-2 p-6 text-center">
                  <Loader2 className="w-5 h-5 text-teal-600 animate-spin" />
                  <p className="text-xs font-semibold text-slate-600">Checking voucher…</p>
                </div>
              ) : s ? (
                <div className="rounded-xl border border-teal-200 bg-teal-50/40 p-4 space-y-3.5">
                  <div className="flex items-start gap-3">
                    <StudentAvatar name={s.name} size="sm" className="mt-0.5 shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h4 className="text-sm font-bold text-slate-900 truncate">{s.name}</h4>
                          <div className="text-xs text-slate-600 mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                            <span className="font-mono font-semibold text-slate-800">{s.regNo}</span>
                            {s.className && (
                              <>
                                <span className="text-slate-300" aria-hidden="true">·</span>
                                <span>{s.className}</span>
                              </>
                            )}
                            {s.fatherName && (
                              <>
                                <span className="text-slate-300" aria-hidden="true">·</span>
                                <span>S/O {s.fatherName}</span>
                              </>
                            )}
                          </div>
                        </div>

                        {s.voucher && (
                          <div className="text-right shrink-0 tabular-nums">
                            <span
                              className={`text-xs font-mono font-bold block ${
                                s.voucher.outstanding > 0 ? 'text-amber-700' : 'text-emerald-700'
                              }`}
                            >
                              {s.voucher.outstanding > 0
                                ? `Due ${formatCurrency(s.voucher.outstanding)}`
                                : s.voucher.status}
                            </span>
                            {s.isOverdue && s.suggestedFine ? (
                              <span className="text-[11px] font-semibold text-amber-800 mt-0.5 block">
                                +{formatCurrency(s.suggestedFine)} late fine
                              </span>
                            ) : null}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {s.voucher && (
                    <div className="pt-3 border-t border-teal-200/70 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                      <div>
                        Voucher{' '}
                        <span className="font-mono font-bold text-slate-900">{s.voucher.voucherNo}</span>
                        {s.voucher.month && (
                          <>
                            <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                            <span>{formatMonthName(s.voucher.month)}</span>
                          </>
                        )}
                      </div>
                      <span className="text-[11px] font-semibold text-slate-600">{s.voucher.status}</span>
                    </div>
                  )}

                  {s.reasons.length > 0 && (
                    <div className="pt-2.5 border-t border-teal-200/60 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-medium text-teal-800">
                      {s.reasons.map((r, i) => (
                        <React.Fragment key={i}>
                          {i > 0 && (
                            <span className="text-teal-400" aria-hidden="true">·</span>
                          )}
                          <span>{r}</span>
                        </React.Fragment>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex-1 rounded-xl border border-dashed border-slate-200 bg-slate-50/40 flex flex-col items-center justify-center p-6 text-center gap-2.5">
                  <div className="w-11 h-11 rounded-2xl bg-white border border-slate-200 flex items-center justify-center text-slate-400 shadow-2xs">
                    <QrCode className="w-5 h-5" />
                  </div>
                  <div className="space-y-1 max-w-xs">
                    <p className="text-xs font-bold text-slate-800">Waiting for voucher scan</p>
                    <p className="text-xs text-slate-500 leading-relaxed">
                      Hold a voucher QR code in front of the live camera feed, or scan using a handheld reader.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 shrink-0 rounded-b-2xl">
          <span className="text-xs text-slate-500">
            {s ? 'Press Enter or click Assign to link this student.' : 'Scan a voucher to look up the student.'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center justify-center h-[34px] px-3.5 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-bold transition cursor-pointer whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void confirm()}
              disabled={!s || saving}
              className="inline-flex items-center justify-center h-[34px] px-4 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-bold shadow-xs transition cursor-pointer whitespace-nowrap"
            >
              {saving ? 'Assigning…' : 'Assign'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
