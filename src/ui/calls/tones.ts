/** Sonneries synthétisées (WebAudio) : aucune ressource audio à charger ni à mettre en cache. */
const PATTERNS = {
  /** Appel entrant : double bip, puis silence. */
  ringtone: { frequencies: [880, 660], volume: 0.12, cycle: 2.4, bursts: [[0, 0.35], [0.5, 0.85]] },
  /** Retour d'appel côté appelant : tonalité continue, puis silence. */
  ringback: { frequencies: [440, 480], volume: 0.06, cycle: 5, bursts: [[0, 1.6]] },
} as const;

export function playTone(kind: keyof typeof PATTERNS): () => void {
  const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Context) return () => {};
  const pattern = PATTERNS[kind];
  const ctx = new Context();
  const gain = ctx.createGain();
  gain.gain.value = 0;
  gain.connect(ctx.destination);
  const oscillators = pattern.frequencies.map((frequency) => {
    const osc = ctx.createOscillator();
    osc.frequency.value = frequency;
    osc.connect(gain);
    osc.start();
    return osc;
  });

  const schedule = () => {
    const t = ctx.currentTime + 0.05;
    for (const [on, off] of pattern.bursts) {
      gain.gain.setValueAtTime(pattern.volume, t + on);
      gain.gain.setValueAtTime(0, t + off);
    }
  };
  void ctx.resume().catch(() => {});
  schedule();
  const timer = setInterval(schedule, pattern.cycle * 1000);

  return () => {
    clearInterval(timer);
    oscillators.forEach((o) => o.stop());
    void ctx.close().catch(() => {});
  };
}
