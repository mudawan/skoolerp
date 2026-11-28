// Short sounds (Web Audio, no files). The context is created on first use, after a click.
let audioCtx: AudioContext | null = null;
export function beep(kind: 'ok' | 'error') {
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

