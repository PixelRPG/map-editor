import { AUDIO_SETTING_DEFAULTS, type AudioSettingsValues, clampUnit } from './audio-mix.ts'

/**
 * What a host hands the engine so sound follows the person's wishes. Device
 * config, never project data: the GJS maker backs it with GSettings, a browser
 * page with `localStorage`, and `AudioService` sees one shape either way.
 *
 * Values are read live (a getter per value) and `onChanged` fires after any of
 * them changed, so a change applies during a run without a restart.
 */
export interface AudioSettings extends AudioSettingsValues {
  /** Call `listener` after any value changed. Returns the function that stops listening. */
  onChanged(listener: () => void): () => void
}

/** The slice of `Storage` the browser implementation needs (a test passes a plain double). */
export interface AudioStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** localStorage keys: the GSettings key names under one prefix. */
export const AUDIO_STORAGE_KEYS = {
  volumeMaster: 'pixelrpg.audio.volume-master',
  volumeMusic: 'pixelrpg.audio.volume-music',
  volumeEffects: 'pixelrpg.audio.volume-effects',
  muted: 'pixelrpg.audio.audio-muted',
  cueVisible: 'pixelrpg.audio.sound-cue-visible',
} as const

function readUnit(storage: AudioStorage, key: string, fallback: number): number {
  const raw = storage.getItem(key)
  if (raw === null || raw.trim() === '') return fallback
  return clampUnit(Number(raw), fallback)
}

function readFlag(storage: AudioStorage, key: string, fallback: boolean): boolean {
  const raw = storage.getItem(key)
  if (raw === 'true') return true
  if (raw === 'false') return false
  return fallback
}

/**
 * {@link AudioSettings} over a `Storage`. Reads are live; `refresh()` is for the
 * page's `storage` event (another tab changed a value).
 */
export class StorageAudioSettings implements AudioSettings {
  private readonly listeners = new Set<() => void>()

  constructor(private readonly storage: AudioStorage) {}

  get volumeMaster(): number {
    return readUnit(this.storage, AUDIO_STORAGE_KEYS.volumeMaster, AUDIO_SETTING_DEFAULTS.volumeMaster)
  }

  get volumeMusic(): number {
    return readUnit(this.storage, AUDIO_STORAGE_KEYS.volumeMusic, AUDIO_SETTING_DEFAULTS.volumeMusic)
  }

  get volumeEffects(): number {
    return readUnit(this.storage, AUDIO_STORAGE_KEYS.volumeEffects, AUDIO_SETTING_DEFAULTS.volumeEffects)
  }

  get muted(): boolean {
    return readFlag(this.storage, AUDIO_STORAGE_KEYS.muted, AUDIO_SETTING_DEFAULTS.muted)
  }

  get cueVisible(): boolean {
    return readFlag(this.storage, AUDIO_STORAGE_KEYS.cueVisible, AUDIO_SETTING_DEFAULTS.cueVisible)
  }

  set(values: Partial<AudioSettingsValues>): void {
    const unit = (key: string, value: number) => this.storage.setItem(key, String(clampUnit(value, 0)))
    if (values.volumeMaster !== undefined) unit(AUDIO_STORAGE_KEYS.volumeMaster, values.volumeMaster)
    if (values.volumeMusic !== undefined) unit(AUDIO_STORAGE_KEYS.volumeMusic, values.volumeMusic)
    if (values.volumeEffects !== undefined) unit(AUDIO_STORAGE_KEYS.volumeEffects, values.volumeEffects)
    if (values.muted !== undefined) this.storage.setItem(AUDIO_STORAGE_KEYS.muted, String(values.muted))
    if (values.cueVisible !== undefined) this.storage.setItem(AUDIO_STORAGE_KEYS.cueVisible, String(values.cueVisible))
    this.refresh()
  }

  /** Tell listeners the stored values may have changed. */
  refresh(): void {
    for (const listener of [...this.listeners]) listener()
  }

  onChanged(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
}
