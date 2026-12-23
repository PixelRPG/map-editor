import type { AudioSettingsValues } from './audio-mix.ts'

/**
 * The sound half of `PlayerOptions`, as much of it as `AudioService` needs.
 *
 * Values are read live (a getter per value) and `onChanged` fires after any of
 * them changed, so a change applies during a run without a restart.
 */
export interface AudioSettings extends AudioSettingsValues {
  /** Call `listener` after any value changed. Returns the function that stops listening. */
  onChanged(listener: () => void): () => void
}
