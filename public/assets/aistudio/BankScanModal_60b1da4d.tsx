import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Camera, CameraOff, QrCode, X } from 'lucide-react';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { useQrCamera } from '../../hooks/useQrCamera';
import { beep } from '../../utils/beep';
import { formatCurrency } from '../../utils/feeMath';
import { bankCameraKey, loadBankCameraPref, loadScanSettings, saveBankCameraPref, saveScanSettings, scanSettingsKey } from '../../utils/scanCollect';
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

/**
 * One bank credit, one scan. A scanned voucher QR is looked up on the server and the student it belongs to is shown
 * exactly like a typed-in match. Enter (or the button) assigns them; nothing is posted here, posting stays in Apply.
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
  const settings = useMemo(() => loadScanSettings(safeStorage(), storageKey), [storageKey]);

  const camKey = bankCameraKey(institutionId);
  const [scanText, setScanText] = useState('');
  const [found, setFound] = useState<Suggestion | null>(null);
  const [error, setError] = useState('');
  const [looking, setLooking] = useState(false);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const seq = useRef(0);

  const sound = (kind: 'ok' | 'error') => {
    if (!settings.muted) beep(kind);
  };

  // The camera runs inside this window. A good scan stops it and shows the student; a refused scan leaves it running
  // so the next voucher can be shown straight away.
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
      camOffRef.current(); // stops the camera only; the remembered camera setting is left alone
      sound('ok');
    }
  };
  const lookupRef = useRef(lookup);
  lookupRef.current = lookup;

  const cam = useQrCamera((code) => void lookupRef.current(code), settings.cameraId);
  camOffRef.current = () => cam.setCameraOn(false);
  useEffect(() => {
    saveScanSettings(safeStorage(), storageKey, { ...settings, cameraId: cam.cameraId });
  }, [cam.cameraId]);

  // The operator's own choice to use the camera is remembered; the automatic stop after a good scan is not.
  const toggleCamera = () => {
    const next = !cam.cameraOn;
    saveBankCameraPref(safeStorage(), camKey, next);
    if (next) {
      setFound(null);
      setError('');
    }
    cam.setCameraOn(next);
  };

  // Open the camera on its own when it was in use last time, as soon as a camera is known to be there.
  const autoTried = useRef(false);
  useEffect(() => {
    if (autoTried.current || !cam.cameraAvailable) return;
    autoTried.current = true;
    if (loadBankCameraPref(safeStorage(), camKey)) cam.setCameraOn(true);
  }, [cam.cameraAvailable]);

  // A refused camera permission switches the remembered setting off, so the next credit does not ask again.
  useEffect(() => {
    if (cam.cameraError) saveBankCameraPref(safeStorage(), camKey, false);
  }, [cam.cameraError]);

  // The cursor goes to the scan field on open and whenever the camera starts or stops, so Enter and a USB scanner work.
  useEffect(() => {
    inputRef.current?.focus();
  }, [cam.cameraOn]);

  const confirm = async () => {
    if (!found || saving) return;
    setSaving(true);
    const ok = await onAssign(found);
    setSaving(false);
    if (ok) onClose();
  };

  useEscapeKey(onClose, true, 1);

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-100 bg-slate-50/60">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-teal-50 text-teal-700 border border-teal-200 shrink-0">
              <QrCode className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900">Match by voucher QR</h3>
              <p className="text-[11px] text-slate-500 mt-0.5 truncate" title={tx.description}>
                {tx.date} · <span className="font-bold text-slate-700">{formatCurrency(tx.amount)}</span> · {tx.description}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer" aria-label="Close">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-3">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <QrCode className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={inputRef}
                type="text"
                value={scanText}
                onChange={(e) => setScanText(e.target.value)}
                onKeyDown={onKeyDown}
                aria-label="Scan voucher"
                placeholder="Scan the voucher QR code (or type the voucher number and press Enter)"
                autoComplete="off"
                spellCheck={false}
                className="w-full h-10 pl-9 pr-3 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 placeholder:text-slate-400 placeholder:font-normal focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition shadow-xs"
              />
            </div>
            <button
              type="button"
              onClick={toggleCamera}
              disabled={!cam.cameraAvailable}
              title={cam.cameraUnavailableReason}
              className={`flex items-center gap-1.5 px-3 h-10 rounded-lg text-xs font-bold border cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                cam.cameraOn ? 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100' : 'bg-teal-600 text-white border-teal-600 hover:bg-teal-700'
              }`}
            >
              {cam.cameraOn ? <CameraOff className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
              {cam.cameraOn ? 'Stop' : 'Camera'}
            </button>
          </div>

          {/* Stage: the live camera, the matched student, or a hint. Fixed height so the window does not jump. */}
          <div className="min-h-[17rem] flex flex-col gap-2.5">
            {(error || (cam.cameraError && !cam.cameraOn)) && (
              <div className="flex items-start gap-2 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2" role="alert">
                <AlertCircle className="w-4 h-4 shrink-0 mt-px" />
                <span>{error || cam.cameraError}</span>
              </div>
            )}

            {cam.cameraOn ? (
              <>
                <video ref={cam.videoRef} playsInline muted className="w-full flex-1 min-h-48 max-h-64 rounded-xl bg-black object-cover border border-slate-300" />
                <p className="text-[11px] text-slate-500 text-center">Hold the voucher QR code in front of the camera. It stops by itself after a good scan.</p>
                {cam.cameras.length > 1 && (
                  <select
                    value={cam.cameraId}
                    onChange={(e) => cam.setCameraId(e.target.value)}
                    className="w-full border border-slate-200 rounded-lg px-2 py-1.5 bg-white text-xs"
                    aria-label="Camera"
                  >
                    <option value="">Default (rear) camera</option>
                    {cam.cameras.map((c, i) => (
                      <option key={c.deviceId || i} value={c.deviceId}>
                        {c.label || `Camera ${i + 1}`}
                      </option>
                    ))}
                  </select>
                )}
              </>
            ) : s ? (
              <div className="rounded-xl border border-teal-200 bg-teal-50/70 px-3.5 py-3 flex items-start gap-3">
                <StudentAvatar name={s.name} size="sm" className="mt-0.5" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-bold text-slate-900 text-sm">{s.name}</span>
                    {s.voucher && (
                      <div className="text-right shrink-0">
                        <span className={`text-xs font-mono font-bold block ${s.voucher.outstanding > 0 ? 'text-amber-700' : 'text-slate-600'}`}>
                          {s.voucher.outstanding > 0 ? `Due ${formatCurrency(s.voucher.outstanding)}` : s.voucher.status}
                        </span>
                        {s.isOverdue && s.suggestedFine ? (
                          <span className="text-[10px] font-bold text-amber-800 bg-amber-100/90 border border-amber-300 px-1 rounded inline-block mt-0.5">
                            +Fine Rs. {s.suggestedFine}
                          </span>
                        ) : null}
                      </div>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2">
                    <span className="font-mono text-slate-700 font-semibold">{s.regNo}</span>
                    {s.className && <span>· {s.className}</span>}
                    {s.fatherName && <span>· S/O {s.fatherName}</span>}
                  </div>
                  {s.voucher && (
                    <div className="text-[11px] text-slate-500 mt-1">
                      Voucher <span className="font-mono font-semibold text-slate-700">{s.voucher.voucherNo}</span>
                    </div>
                  )}
                  {s.reasons.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1">
                      {s.reasons.map((r, i) => (
                        <span key={i} className="text-[10px] font-semibold text-teal-800 bg-white/80 border border-teal-200/80 px-2 py-0.5 rounded">
                          {r}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex-1 flex items-center justify-center rounded-xl border-2 border-dashed border-slate-200 text-xs text-slate-400 text-center px-4">
                {looking ? 'Checking voucher…' : 'Scan a voucher QR code, or press Camera.'}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 px-5 py-3 border-t border-slate-100 bg-slate-50/60">
          <span className="text-[11px] text-slate-500">{s ? 'Press Enter to assign.' : 'Scan a voucher to find the student.'}</span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer">
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void confirm()}
              disabled={!s || saving}
              className="px-4 py-1.5 rounded-lg text-xs font-bold bg-teal-600 hover:bg-teal-700 text-white disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              {saving ? 'Assigning…' : 'Assign'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
