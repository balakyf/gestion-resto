// Sounds: a short two-tone chime (kitchen, bar, till) and the waiter's louder ring (tablet alerts).
let audio: AudioContext | null = null;

/** browsers allow sound only after a touch on the page: call this from a touch to unlock it */
export function wakeAudio(): AudioContext | null {
  try { audio ||= new AudioContext(); if (audio.state === 'suspended') void audio.resume(); return audio; } catch { return null; }
}

export function chime(): void {
  const a = wakeAudio();
  if (!a || a.state !== 'running') return;
  [[880, 0], [1320, 0.16]].forEach(([f, t]) => {
    const o = a.createOscillator(), g = a.createGain(), at = a.currentTime + t;
    o.type = 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.35, at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.5);
    o.connect(g).connect(a.destination); o.start(at); o.stop(at + 0.55);
  });
}

/** the waiter's alarm: a louder ring of rising notes, twice, and a vibration where the device has one */
export function ring(): void {
  try { navigator.vibrate?.([500, 200, 500, 200, 500]); } catch { /* no vibration */ }
  const a = wakeAudio();
  if (!a || a.state !== 'running') return;
  for (const rep of [0, 0.9]) [[784, 0], [988, 0.18], [1319, 0.36]].forEach(([f, t]) => {
    const o = a.createOscillator(), g = a.createGain(), at = a.currentTime + rep + t;
    o.type = 'triangle'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.9, at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.4);
    o.connect(g).connect(a.destination); o.start(at); o.stop(at + 0.45);
  });
}
