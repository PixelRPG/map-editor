import type Gio from '@girs/gio-2.0'
import GObject from '@girs/gobject-2.0'
import { AUDIO_SETTING_DEFAULTS, type AudioSettings, clampUnit } from '@pixelrpg/engine'
import { APPLICATION_ID } from '../constants.ts'

const KEYS = {
  volumeMaster: 'volume-master',
  volumeMusic: 'volume-music',
  volumeEffects: 'volume-effects',
  muted: 'audio-muted',
  cueVisible: 'sound-cue-visible',
} as const

/**
 * Owns the sound wishes of the person at the keyboard — master, music and
 * effects volume, mute, and the visible sound caption (GSettings keys
 * `volume-master`, `volume-music`, `volume-effects`, `audio-muted`,
 * `sound-cue-visible`). Device config, never project data. Falls back to
 * non-persistent in-memory values when the schema is unavailable (with a
 * warning). Same shape as `EditorDefaultsService`.
 *
 * It is also the engine's `AudioSettings`: the engine reads the getters and
 * listens through `onChanged`, so an external write (dconf, a Preferences
 * slider) reaches a run in progress without a restart.
 */
export class AudioSettingsService extends GObject.Object implements AudioSettings {
  static {
    GObject.registerClass(
      {
        GTypeName: 'AudioSettingsService',
        Properties: {
          'volume-master': GObject.ParamSpec.double(
            'volume-master',
            'Master volume',
            'How loud everything is, 0 to 1',
            GObject.ParamFlags.READWRITE,
            0,
            1,
            AUDIO_SETTING_DEFAULTS.volumeMaster,
          ),
          'volume-music': GObject.ParamSpec.double(
            'volume-music',
            'Music volume',
            'How loud the music is, 0 to 1',
            GObject.ParamFlags.READWRITE,
            0,
            1,
            AUDIO_SETTING_DEFAULTS.volumeMusic,
          ),
          'volume-effects': GObject.ParamSpec.double(
            'volume-effects',
            'Effects volume',
            'How loud the effects are, 0 to 1',
            GObject.ParamFlags.READWRITE,
            0,
            1,
            AUDIO_SETTING_DEFAULTS.volumeEffects,
          ),
          muted: GObject.ParamSpec.boolean(
            'muted',
            'Muted',
            'Whether all sound is silenced',
            GObject.ParamFlags.READWRITE,
            AUDIO_SETTING_DEFAULTS.muted,
          ),
          'cue-visible': GObject.ParamSpec.boolean(
            'cue-visible',
            'Sound captions',
            'Whether every played sound shows a caption',
            GObject.ParamFlags.READWRITE,
            AUDIO_SETTING_DEFAULTS.cueVisible,
          ),
        },
      },
      AudioSettingsService,
    )
  }

  private settings: Gio.Settings | null = null
  private readonly listeners = new Set<() => void>()
  private fallback = { ...AUDIO_SETTING_DEFAULTS }

  /** Call once from Application startup with the app's shared `Gio.Settings` (or `null`). */
  init(settings: Gio.Settings | null): void {
    this.settings = settings
    if (settings) {
      settings.connect('changed', (_s: Gio.Settings, key: string) => this.changed(key))
    } else {
      console.warn(
        `[AudioSettingsService] GSettings schema "${APPLICATION_ID}" not found — sound settings will not persist`,
      )
    }
    this.notifyAll()
  }

  /** Call `listener` after any value changed; returns the function that stops listening. */
  onChanged(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  get volumeMaster(): number {
    return this.readUnit(KEYS.volumeMaster, 'volumeMaster')
  }
  set volumeMaster(value: number) {
    this.writeUnit(KEYS.volumeMaster, 'volumeMaster', 'volume-master', value)
  }

  get volumeMusic(): number {
    return this.readUnit(KEYS.volumeMusic, 'volumeMusic')
  }
  set volumeMusic(value: number) {
    this.writeUnit(KEYS.volumeMusic, 'volumeMusic', 'volume-music', value)
  }

  get volumeEffects(): number {
    return this.readUnit(KEYS.volumeEffects, 'volumeEffects')
  }
  set volumeEffects(value: number) {
    this.writeUnit(KEYS.volumeEffects, 'volumeEffects', 'volume-effects', value)
  }

  get muted(): boolean {
    return this.readFlag(KEYS.muted, 'muted')
  }
  set muted(value: boolean) {
    this.writeFlag(KEYS.muted, 'muted', 'muted', value)
  }

  get cueVisible(): boolean {
    return this.readFlag(KEYS.cueVisible, 'cueVisible')
  }
  set cueVisible(value: boolean) {
    this.writeFlag(KEYS.cueVisible, 'cueVisible', 'cue-visible', value)
  }

  private readUnit(key: string, field: 'volumeMaster' | 'volumeMusic' | 'volumeEffects'): number {
    const raw = this.settings ? this.settings.get_double(key) : this.fallback[field]
    return clampUnit(raw, AUDIO_SETTING_DEFAULTS[field])
  }

  private writeUnit(
    key: string,
    field: 'volumeMaster' | 'volumeMusic' | 'volumeEffects',
    property: string,
    value: number,
  ): void {
    const next = clampUnit(value, AUDIO_SETTING_DEFAULTS[field])
    if (next === this.readUnit(key, field)) return
    if (this.settings) {
      this.settings.set_double(key, next)
      return
    }
    this.fallback[field] = next
    this.notify(property)
    this.fire()
  }

  private readFlag(key: string, field: 'muted' | 'cueVisible'): boolean {
    return this.settings ? this.settings.get_boolean(key) : this.fallback[field]
  }

  private writeFlag(key: string, field: 'muted' | 'cueVisible', property: string, value: boolean): void {
    if (value === this.readFlag(key, field)) return
    if (this.settings) {
      this.settings.set_boolean(key, value)
      return
    }
    this.fallback[field] = value
    this.notify(property)
    this.fire()
  }

  /** A settings key changed (ours, from this process or any other writer). */
  private changed(key: string): void {
    switch (key) {
      case KEYS.volumeMaster:
        this.notify('volume-master')
        break
      case KEYS.volumeMusic:
        this.notify('volume-music')
        break
      case KEYS.volumeEffects:
        this.notify('volume-effects')
        break
      case KEYS.muted:
        this.notify('muted')
        break
      case KEYS.cueVisible:
        this.notify('cue-visible')
        break
      default:
        return
    }
    this.fire()
  }

  private notifyAll(): void {
    for (const property of ['volume-master', 'volume-music', 'volume-effects', 'muted', 'cue-visible']) {
      this.notify(property)
    }
    this.fire()
  }

  private fire(): void {
    for (const listener of [...this.listeners]) listener()
  }
}
