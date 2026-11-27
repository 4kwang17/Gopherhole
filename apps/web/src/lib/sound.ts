/**
 * Small terminal sounds made with the Web Audio API (no audio files).
 * Off by default; the header has a visible toggle.
 */

export type SoundKind = 'move' | 'open' | 'back' | 'error';

let context: AudioContext | null = null;

const VOICES: Readonly<Record<SoundKind, readonly { freq: number; at: number; length: number; gain: number }[]>> = {
  move: [{ freq: 2400, at: 0, length: 0.012, gain: 0.025 }],
  open: [
    { freq: 1700, at: 0, length: 0.018, gain: 0.05 },
    { freq: 900, at: 0.03, length: 0.02, gain: 0.035 },
  ],
  back: [{ freq: 1100, at: 0, length: 0.02, gain: 0.04 }],
  error: [
    { freq: 330, at: 0, length: 0.09, gain: 0.05 },
    { freq: 247, at: 0.12, length: 0.12, gain: 0.05 },
  ],
};

export function playSound(kind: SoundKind): void {
  try {
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume();
    const now = context.currentTime;
    for (const voice of VOICES[kind]) {
      const osc = context.createOscillator();
      const gain = context.createGain();
      osc.type = 'square';
      osc.frequency.value = voice.freq;
      gain.gain.setValueAtTime(voice.gain, now + voice.at);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + voice.at + voice.length);
      osc.connect(gain).connect(context.destination);
      osc.start(now + voice.at);
      osc.stop(now + voice.at + voice.length + 0.01);
    }
  } catch {
    // No audio available; sound is decoration only.
  }
}
