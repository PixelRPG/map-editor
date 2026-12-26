import type Gio from '@girs/gio-2.0'
import GObject from '@girs/gobject-2.0'
import {
  clampUnit,
  isTouchHand,
  PLAYER_OPTION_DEFAULTS,
  type PlayerOptions,
  type PlayerOptionValues,
  type TouchHand,
} from '@pixelrpg/engine'
import { deviceLocales } from '@pixelrpg/gjs/ui-locale'

const KEYS = {
  volumeMaster: 'volume-master',
  volumeMusic: 'volume-music',
  volumeEffects: 'volume-effects',
  muted: 'audio-muted',
  cueVisible: 'sound-cue-visible',
  gameLanguage: 'game-language',
  largeLetters: 'large-letters',
  handed: 'handed',
  walksByFinger: 'walks-by-finger',
  walksByKeys: 'walks-by-keys',
} as const satisfies Record<keyof PlayerOptionValues, string>

/**
 * Owns how the person at this device plays: master, music and effects volume,
 * mute, the visible sound caption, the language of games, large letters in them, the hand on the
 * on-screen buttons and whether they know how to walk (GSettings keys, see {@link KEYS}). Device config, never
 * project data. Falls back to non-persistent in-memory values when the schema
 * is unavailable (with a warning). Same shape as `EditorDefaultsService`.
 *
 * It is the engine's `PlayerOptions`: the options page of a running game
 * writes through {@link set}, Preferences and "Test in" write here too, and
 * whoever changes one, the others follow through `onChanged`.
 */
export class PlayerOptionsService extends GObject.Object implements PlayerOptions {
  static {
    GObject.registerClass(
      {
        GTypeName: 'PlayerOptionsService',
        Properties: {
          'volume-master': GObject.ParamSpec.double(
            'volume-master',
            'Master volume',
            'How loud everything is, 0 to 1',
            GObject.ParamFlags.READWRITE,
            0,
            1,
            PLAYER_OPTION_DEFAULTS.volumeMaster,
          ),
          'volume-music': GObject.ParamSpec.double(
            'volume-music',
            'Music volume',
            'How loud the music is, 0 to 1',
            GObject.ParamFlags.READWRITE,
            0,
            1,
            PLAYER_OPTION_DEFAULTS.volumeMusic,
          ),
          'volume-effects': GObject.ParamSpec.double(
            'volume-effects',
            'Effects volume',
            'How loud the effects are, 0 to 1',
            GObject.ParamFlags.READWRITE,
            0,
            1,
            PLAYER_OPTION_DEFAULTS.volumeEffects,
          ),
          muted: GObject.ParamSpec.boolean(
            'muted',
            'Muted',
            'Whether all sound is silenced',
            GObject.ParamFlags.READWRITE,
            PLAYER_OPTION_DEFAULTS.muted,
          ),
          'cue-visible': GObject.ParamSpec.boolean(
            'cue-visible',
            'Sound captions',
            'Whether every played sound shows a caption',
            GObject.ParamFlags.READWRITE,
            PLAYER_OPTION_DEFAULTS.cueVisible,
          ),
        },
      },
      PlayerOptionsService,
    )
  }

  /** As in a browser: a test run begins in the language the finished game would. */
  readonly deviceLanguages: readonly string[] = deviceLocales()
  private settings: Gio.Settings | null = null
  private readonly listeners = new Set<() => void>()
  private fallback: { -readonly [K in keyof PlayerOptionValues]: PlayerOptionValues[K] } = { ...PLAYER_OPTION_DEFAULTS }

  /** Call once from Application startup with the app's shared `Gio.Settings` (or `null`). */
  init(settings: Gio.Settings | null): void {
    this.settings = settings
    if (settings) {
      settings.connect('changed', (_s: Gio.Settings, key: string) => this.changed(key))
    } else {
      console.warn('[PlayerOptionsService] GSettings schema not found — player options will not persist')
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

  /** Empty = never chosen. */
  get gameLanguage(): string {
    return this.settings ? this.settings.get_string(KEYS.gameLanguage) : this.fallback.gameLanguage
  }

  get handed(): TouchHand {
    const raw = this.settings ? this.settings.get_string(KEYS.handed) : this.fallback.handed
    return isTouchHand(raw) ? raw : PLAYER_OPTION_DEFAULTS.handed
  }

  get walksByFinger(): boolean {
    return this.readFlag(KEYS.walksByFinger, 'walksByFinger')
  }

  get walksByKeys(): boolean {
    return this.readFlag(KEYS.walksByKeys, 'walksByKeys')
  }

  get largeLetters(): boolean {
    return this.readFlag(KEYS.largeLetters, 'largeLetters')
  }

  /** "Show tips again": the next game says once more how one walks. */
  forgetWalking(): void {
    this.set({ walksByFinger: false, walksByKeys: false })
  }

  /** Call `listener` for each value that is another one now, before this returns. */
  set(values: Partial<PlayerOptionValues>): void {
    const { gameLanguage, largeLetters, handed, walksByFinger, walksByKeys, ...sound } = values
    Object.assign(this, sound)
    if (largeLetters !== undefined) this.writePlain('largeLetters', largeLetters)
    if (walksByFinger !== undefined) this.writePlain('walksByFinger', walksByFinger)
    if (walksByKeys !== undefined) this.writePlain('walksByKeys', walksByKeys)
    if (gameLanguage !== undefined) this.writeText('gameLanguage', gameLanguage)
    if (handed !== undefined) this.writeText('handed', handed)
  }

  private writeText<K extends 'gameLanguage' | 'handed'>(field: K, value: PlayerOptionValues[K]): void {
    if (value === this[field]) return
    if (this.settings) {
      this.settings.set_string(KEYS[field], value)
      return
    }
    this.fallback = { ...this.fallback, [field]: value }
    this.fire()
  }

  private writePlain(field: 'largeLetters' | 'walksByFinger' | 'walksByKeys', value: boolean): void {
    if (value === this[field]) return
    if (this.settings) {
      this.settings.set_boolean(KEYS[field], value)
      return
    }
    this.fallback[field] = value
    this.fire()
  }

  private readUnit(key: string, field: 'volumeMaster' | 'volumeMusic' | 'volumeEffects'): number {
    const raw = this.settings ? this.settings.get_double(key) : this.fallback[field]
    return clampUnit(raw, PLAYER_OPTION_DEFAULTS[field])
  }

  private writeUnit(
    key: string,
    field: 'volumeMaster' | 'volumeMusic' | 'volumeEffects',
    property: string,
    value: number,
  ): void {
    const next = clampUnit(value, PLAYER_OPTION_DEFAULTS[field])
    if (next === this.readUnit(key, field)) return
    if (this.settings) {
      this.settings.set_double(key, next)
      return
    }
    this.fallback[field] = next
    this.notify(property)
    this.fire()
  }

  private readFlag(
    key: string,
    field: 'muted' | 'cueVisible' | 'largeLetters' | 'walksByFinger' | 'walksByKeys',
  ): boolean {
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
      case KEYS.gameLanguage:
      case KEYS.largeLetters:
      case KEYS.handed:
      case KEYS.walksByFinger:
      case KEYS.walksByKeys:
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
