// A short two-tone chime: the kitchen and the bar for a new ticket, the till for a new online order.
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
