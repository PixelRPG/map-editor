import type { TileProperties } from '../types/data/TileProperties.ts'

/** The surfaces the engine names; any other string is a project's own. */
export type NamedSurface = 'grass' | 'water' | 'stone' | 'sand' | 'wood' | 'snow' | 'dirt'

/** Bank id of the shipped footstep (`builtin:step`) — the only footstep sound there is. */
export const DEFAULT_FOOTSTEP_SOUND = 'step'

/**
 * Which bank sound a surface walks with. The starter bank holds ONE footstep,
 * so every surface points at it and {@link SURFACE_TUNING} tells them apart by
 * pitch and loudness. A project that adds sounds to its bank can point a
 * surface at its own through a tile's `footstepSound`.
 */
export const SURFACE_SOUNDS: Readonly<Record<NamedSurface, string>> = {
  grass: DEFAULT_FOOTSTEP_SOUND,
  water: DEFAULT_FOOTSTEP_SOUND,
  stone: DEFAULT_FOOTSTEP_SOUND,
  sand: DEFAULT_FOOTSTEP_SOUND,
  wood: DEFAULT_FOOTSTEP_SOUND,
  snow: DEFAULT_FOOTSTEP_SOUND,
  dirt: DEFAULT_FOOTSTEP_SOUND,
}

/** How one surface bends the shared footstep: pitch in cents, loudness as a factor of {@link FOOTSTEP_VOLUME}. */
export interface SurfaceTuning {
  readonly cents: number
  readonly gain: number
}

/** Hard, bright surfaces sit above the recording, soft or wet ones below and quieter. */
export const SURFACE_TUNING: Readonly<Record<NamedSurface, SurfaceTuning>> = {
  grass: { cents: 0, gain: 1 },
  dirt: { cents: -150, gain: 1 },
  stone: { cents: 200, gain: 1 },
  wood: { cents: 100, gain: 1 },
  sand: { cents: -300, gain: 0.7 },
  snow: { cents: -450, gain: 0.6 },
  water: { cents: -600, gain: 0.8 },
}

/** Volume of a step on the `sfx` channel: low enough never to cover a voice or a pickup. */
export const FOOTSTEP_VOLUME = 0.4

/** Loudness of somebody else's step right beside the hero, as a factor of the hero's own. */
export const PEOPLE_STEP_GAIN = 0.4
/** From how many tiles away no step is heard any more. */
export const PEOPLE_STEP_TILES = 5
/**
 * How long after one person's step no other is heard. A line of friends steps
 * at once, and three of them are not to be three times as loud.
 */
export const PEOPLE_STEP_GAP_MS = 150

/** How loud a step `tiles` away from the hero is, as a factor of the hero's own; 0 = out of hearing. */
export function peopleStepGain(tiles: number): number {
  return PEOPLE_STEP_GAIN * Math.min(1, Math.max(0, (PEOPLE_STEP_TILES - tiles) / (PEOPLE_STEP_TILES - 1)))
}

/** Largest pitch shift of the per-step jitter, in cents either way. */
export const FOOTSTEP_JITTER_CENTS = 80

/**
 * One cycle of jitter, in cents. A fixed walk through ±80 that never repeats
 * a value twice in a row, so twenty steps do not sound like one sample played
 * twenty times — and a test can name the exact pitch.
 */
const JITTER_CYCLE: readonly number[] = [0, 55, -30, 80, -65, 20, -80, 40, -10, 70, -45, 30]

/** The jitter of step number `step` (0-based), deterministic, within ±{@link FOOTSTEP_JITTER_CENTS}. */
export function footstepJitterCents(step: number): number {
  return JITTER_CYCLE[step % JITTER_CYCLE.length] ?? 0
}

/** What to play for one step; a caller keeps one and lets {@link resolveFootstep} refill it. */
export interface FootstepVoice {
  /** Bank id of the sound. */
  sound: string
  /** Pitch shift in cents, jitter excluded. */
  cents: number
  /** Loudness factor of {@link FOOTSTEP_VOLUME}. */
  gain: number
}

/** A fresh voice for {@link resolveFootstep} to fill. */
export function createFootstepVoice(): FootstepVoice {
  return { sound: DEFAULT_FOOTSTEP_SOUND, cents: 0, gain: 1 }
}

function isNamedSurface(surface: string): surface is NamedSurface {
  return Object.hasOwn(SURFACE_SOUNDS, surface)
}

/**
 * What a tile sounds like, written into `out` (no allocation). In order:
 * the tile's own `footstepSound` (plain, untuned), then its `surface`, then
 * nothing. A surface the engine does not name (`'magma'`) walks with the
 * default step, untuned: a custom surface is never silent.
 *
 * @returns `false` when the tile makes no sound (no override, no surface).
 */
export function resolveFootstep(properties: Readonly<Record<string, unknown>>, out: FootstepVoice): boolean {
  const override = properties.footstepSound
  if (typeof override === 'string' && override.length > 0) {
    out.sound = override
    out.cents = 0
    out.gain = 1
    return true
  }
  const surface: TileProperties['surface'] = typeof properties.surface === 'string' ? properties.surface : undefined
  if (surface === undefined || surface.length === 0) return false
  if (isNamedSurface(surface)) {
    const tuning = SURFACE_TUNING[surface]
    out.sound = SURFACE_SOUNDS[surface]
    out.cents = tuning.cents
    out.gain = tuning.gain
  } else {
    out.sound = DEFAULT_FOOTSTEP_SOUND
    out.cents = 0
    out.gain = 1
  }
  return true
}
