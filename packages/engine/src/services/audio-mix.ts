/** The five values a person sets about sound; the same shape on every host. */
export interface AudioSettingsValues {
  /** 0 to 1, multiplied into every channel. */
  readonly volumeMaster: number
  /** 0 to 1, the music decks. */
  readonly volumeMusic: number
  /** 0 to 1, the effects (footsteps, pickups, swings). */
  readonly volumeEffects: number
  /** Master gain 0; sources keep running, so unmuting is instant and music is not restarted. */
  readonly muted: boolean
  /** Show a short caption for every sound that plays. */
  readonly cueVisible: boolean
}

/** What each value is until the person sets it. The GSettings schema repeats these. */
export const AUDIO_SETTING_DEFAULTS: AudioSettingsValues = {
  volumeMaster: 0.8,
  volumeMusic: 0.6,
  volumeEffects: 0.8,
  muted: false,
  cueVisible: false,
}

/** `value` held to 0..1; anything that is not a finite number (NaN, a string from a hand-edited store) is `fallback`. */
export function clampUnit(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || Number.isNaN(value)) return fallback
  return Math.min(1, Math.max(0, value))
}

/** The gain each node of the mix graph is set to. The graph multiplies them: master × channel. */
export interface MixLevels {
  /** The manager's output node; 0 while muted. */
  readonly master: number
  readonly music: number
  readonly effects: number
}

/** Pure: settings in (any value may be out of range), node gains out. */
export function mixLevels(values: AudioSettingsValues): MixLevels {
  const defaults = AUDIO_SETTING_DEFAULTS
  return {
    master: values.muted ? 0 : clampUnit(values.volumeMaster, defaults.volumeMaster),
    music: clampUnit(values.volumeMusic, defaults.volumeMusic),
    effects: clampUnit(values.volumeEffects, defaults.volumeEffects),
  }
}

/** What reaches the speaker for one channel: master × channel, 0 while muted. */
export function effectiveGain(master: number, channel: number, muted: boolean): number {
  if (muted) return 0
  return clampUnit(master, AUDIO_SETTING_DEFAULTS.volumeMaster) * clampUnit(channel, 1)
}
