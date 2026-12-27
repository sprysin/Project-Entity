import { getSettings } from './desktop/storage';

const soundUrls = {
  select: new URL('./Sounds/Select.mp3', import.meta.url).href,
  'select-small': new URL('./Sounds/SelectSmall.mp3', import.meta.url).href,
  toggle: new URL('./Sounds/toggle.mp3', import.meta.url).href,
  cancellation: new URL('./Sounds/Cancellation.mp3', import.meta.url).href,
  'minor-card-effect': new URL('./Sounds/MinorCardEffect.mp3', import.meta.url).href,
  'to-the-void': new URL('./Sounds/ToTheVoid.mp3', import.meta.url).href,
  'lp-gain': new URL('./Sounds/LPGain.mp3', import.meta.url).href,
  'lp-loss': new URL('./Sounds/LPDecrease.mp3', import.meta.url).href,
  'turn-change': new URL('./Sounds/TurnChange.mp3', import.meta.url).href,
  'gain-stat': new URL('./Sounds/GainStat.mp3', import.meta.url).href,
  'hide-card': new URL('./Sounds/HideCard.mp3', import.meta.url).href,
  'high-effect': new URL('./Sounds/HighEffect.mp3', import.meta.url).href,
  'card-destruction': new URL('./Sounds/CardDestruction.mp3', import.meta.url).href,
  'draw-tick': new URL('./Sounds/DrawTick.mp3', import.meta.url).href,
  'action-condition-destroyed': new URL('./Sounds/ActionConditionDestroyed.mp3', import.meta.url).href,
  attach: new URL('./Sounds/Attach.mp3', import.meta.url).href,
  defeat: new URL('./Sounds/Defeat.mp3', import.meta.url).href,
} as const;

export type SoundName = keyof typeof soundUrls;

export const isSoundName = (value: string): value is SoundName => value in soundUrls;

export function playSound(name: SoundName, volumePercent = getSettings().volume) {
  const volume = Math.min(100, Math.max(0, volumePercent)) / 100;
  if (volume <= 0 || typeof Audio === 'undefined') return;

  const audio = new Audio(soundUrls[name]);
  audio.volume = volume;
  void audio.play().catch(() => {
    // Browsers can reject playback before the first user interaction.
  });
}

// Do, re, mi, fa, sol, la: semitones above middle C, one per step of the rarity climb.
const SCALE = [0, 2, 4, 5, 7, 9];
// The jingle picks up from the climb's last note: semitones above it, then the final one is held.
const JINGLE = [4, 7, 12, 7, 12];
const JINGLE_BEAT = .085;
let synth: AudioContext | undefined;

/** One chiptune note, `interval` semitones above a rarity step's own. */
function playChip(step: number, { type = 'square', interval = 0, at = 0, length, level }: {
  type?: OscillatorType; interval?: number; at?: number; length: number; level: number;
}) {
  const volume = Math.min(100, Math.max(0, getSettings().volume)) / 100;
  if (volume <= 0 || typeof AudioContext === 'undefined') return;
  synth ??= new AudioContext();
  // Browsers can hold the context until the first user interaction.
  void synth.resume().catch(() => {});
  const start = synth.currentTime + at;
  const tone = synth.createOscillator();
  const gain = synth.createGain();
  tone.type = type;
  tone.frequency.value = 261.63 * 2 ** ((SCALE[step] + interval) / 12);
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(volume * level, start + .005);
  gain.gain.exponentialRampToValueAtTime(volume * level / 100, start + length);
  tone.connect(gain).connect(synth.destination);
  tone.start(start);
  tone.stop(start + length);
}

/** Plays a rarity step's note, so rarer cards sound higher. */
export const playRarityNote = (step: number) => playChip(step, { length: .4, level: .14 });

/** Finishes the climb with the same short jingle for every rarity, in the key of its last note. */
export function playRarityJingle(step: number) {
  const held = JINGLE.length - 1;
  JINGLE.forEach((interval, beat) => playChip(step, { interval, at: beat * JINGLE_BEAT, length: beat === held ? .6 : .12, level: .14 }));
  // A soft bass on the climb's note, joining at the start and again under the held note.
  playChip(step, { type: 'triangle', interval: -12, length: held * JINGLE_BEAT, level: .22 });
  playChip(step, { type: 'triangle', interval: -12, at: held * JINGLE_BEAT, length: .6, level: .22 });
}
