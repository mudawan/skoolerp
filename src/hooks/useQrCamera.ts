import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';

/**
 * Camera QR scanning shared by the scan windows. The camera is counted without asking permission and only started when
 * `cameraOn` is set. `onCode` is called for every code read; the same code seen again within 3 seconds is ignored.
 */
export function useQrCamera(onCode: (code: string) => void, initialCameraId = '') {
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraId, setCameraId] = useState(initialCameraId);
  const [cameraError, setCameraError] = useState('');
  const videoRef = useRef<HTMLVideoElement>(null);
  const lastCamCode = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;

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
              onCodeRef.current(code);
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

  return { videoRef, cameras, cameraOn, setCameraOn, cameraId, setCameraId, cameraError, cameraAvailable, cameraUnavailableReason };
}
