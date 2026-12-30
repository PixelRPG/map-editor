import type { Engine as ExcaliburEngine } from 'excalibur'
import { listedLocales, type ProjectLanguages } from '../types/data/LocalizedText.ts'
import { AUDIO_SETTING_DEFAULTS, type AudioSettingsValues, clampUnit } from './audio-mix.ts'
import type { AudioSettings } from './audio-settings.ts'
import type { TouchHand } from './touch-layout.ts'

/** How the person at this device plays, whatever the game. */
export interface PlayerOptionValues extends AudioSettingsValues {
  /** The language they read, as a locale code. Empty = never chosen, see {@link chosenLocale}. */
  readonly gameLanguage: string
  /** The words and pictures over the game are drawn larger. */
  readonly largeLetters: boolean
  /** The hand on the on-screen buttons. */
  readonly handed: TouchHand
  /** They have walked with the stick on the screen: no game explains it to them again. */
  readonly walksByFinger: boolean
  /** The same for the arrow keys. */
  readonly walksByKeys: boolean
}

/**
 * The options of the person at this device, which the host keeps: GSettings in
 * the maker, `localStorage` in a page. Never project data, never in a save and
 * never sent. The one place for them, for the options page of a game and for
 * whatever else the host shows them in.
 */
export interface PlayerOptions extends PlayerOptionValues, AudioSettings {
  /** The languages this device is set to, the best first. None = each game speaks its default until one is chosen. */
  readonly deviceLanguages?: readonly string[]
  /** Change some of them. Listeners hear of it before this returns, and only if one is another value now. */
  set(values: Partial<PlayerOptionValues>): void
}

export const PLAYER_OPTION_DEFAULTS: PlayerOptionValues = {
  ...AUDIO_SETTING_DEFAULTS,
  gameLanguage: '',
  largeLetters: false,
  handed: 'right',
  walksByFinger: false,
  walksByKeys: false,
}

export function isTouchHand(value: unknown): value is TouchHand {
  return value === 'right' || value === 'left'
}

/** What decides the language of a game. */
export type LanguageWish = Pick<PlayerOptions, 'gameLanguage' | 'deviceLanguages'>

/**
 * The language a game is played in: the one the player chose, else the first
 * of their device that the game has. `undefined` = the game's default.
 */
export function chosenLocale(
  { gameLanguage, deviceLanguages = [] }: LanguageWish,
  languages: ProjectLanguages | undefined,
): string | undefined {
  const listed = listedLocales(languages)
  if (listed.includes(gameLanguage)) return gameLanguage
  for (const wanted of deviceLanguages) {
    const found = localeFor(wanted, listed)
    if (found) return found
  }
  return undefined
}

/** `de-AT` finds itself, then `de`, then any other German. */
function localeFor(wanted: string, listed: readonly string[]): string | undefined {
  const parts = wanted.split('-')
  for (let length = parts.length; length > 0; length--) {
    const code = parts.slice(0, length).join('-')
    if (listed.includes(code)) return code
  }
  return listed.find((code) => code.split('-')[0] === parts[0])
}

/** The slice of `Storage` that {@link StoragePlayerOptions} needs. */
export interface OptionStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** The GSettings key names of the maker under one prefix. */
export const OPTION_STORAGE_KEYS: Readonly<Record<keyof PlayerOptionValues, string>> = {
  volumeMaster: 'pixelrpg.audio.volume-master',
  volumeMusic: 'pixelrpg.audio.volume-music',
  volumeEffects: 'pixelrpg.audio.volume-effects',
  muted: 'pixelrpg.audio.audio-muted',
  cueVisible: 'pixelrpg.audio.sound-cue-visible',
  gameLanguage: 'pixelrpg.game-language',
  largeLetters: 'pixelrpg.large-letters',
  handed: 'pixelrpg.handed',
  walksByFinger: 'pixelrpg.walks-by-finger',
  walksByKeys: 'pixelrpg.walks-by-keys',
}

/** Forgets everything with the page or the app. */
function memoryStorage(): OptionStorage {
  const data = new Map<string, string>()
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => void data.set(key, value) }
}

/**
 * {@link PlayerOptions} over a `Storage`, by default one in memory. Reads are
 * live; `refresh()` is for the page's `storage` event (another tab changed a
 * value). `unchosen`: what counts on this device as long as nobody has chosen.
 */
export class StoragePlayerOptions implements PlayerOptions {
  private readonly listeners = new Set<() => void>()

  constructor(
    private readonly storage: OptionStorage = memoryStorage(),
    readonly deviceLanguages: readonly string[] = [],
    private readonly unchosen: Partial<Pick<PlayerOptionValues, 'largeLetters'>> = {},
  ) {}

  get volumeMaster(): number {
    return this.unit('volumeMaster')
  }

  get volumeMusic(): number {
    return this.unit('volumeMusic')
  }

  get volumeEffects(): number {
    return this.unit('volumeEffects')
  }

  get muted(): boolean {
    return this.flag('muted')
  }

  get cueVisible(): boolean {
    return this.flag('cueVisible')
  }

  get gameLanguage(): string {
    return this.storage.getItem(OPTION_STORAGE_KEYS.gameLanguage) ?? PLAYER_OPTION_DEFAULTS.gameLanguage
  }

  get largeLetters(): boolean {
    return this.flag('largeLetters')
  }

  get handed(): TouchHand {
    const raw = this.storage.getItem(OPTION_STORAGE_KEYS.handed)
    return isTouchHand(raw) ? raw : PLAYER_OPTION_DEFAULTS.handed
  }

  get walksByFinger(): boolean {
    return this.flag('walksByFinger')
  }

  get walksByKeys(): boolean {
    return this.flag('walksByKeys')
  }

  set(values: Partial<PlayerOptionValues>): void {
    let changed = false
    for (const key of Object.keys(OPTION_STORAGE_KEYS) as (keyof PlayerOptionValues)[]) {
      const value = values[key]
      if (value === undefined) continue
      const next = typeof value === 'number' ? clampUnit(value, 0) : value
      if (next === this[key]) continue
      this.storage.setItem(OPTION_STORAGE_KEYS[key], String(next))
      changed = true
    }
    if (changed) this.refresh()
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

  private unit(key: 'volumeMaster' | 'volumeMusic' | 'volumeEffects'): number {
    const raw = this.storage.getItem(OPTION_STORAGE_KEYS[key])
    const fallback = PLAYER_OPTION_DEFAULTS[key]
    return raw === null || raw.trim() === '' ? fallback : clampUnit(Number(raw), fallback)
  }

  private flag(key: 'muted' | 'cueVisible' | 'largeLetters' | 'walksByFinger' | 'walksByKeys'): boolean {
    const raw = this.storage.getItem(OPTION_STORAGE_KEYS[key])
    return raw === 'true' || (raw !== 'false' && { ...PLAYER_OPTION_DEFAULTS, ...this.unchosen }[key])
  }
}

const options = new WeakMap<ExcaliburEngine, PlayerOptions>()

/** Say whose options count on this engine. `Engine.setPlayerOptions` is the way in for a host. */
export function setPlayerOptions(engine: ExcaliburEngine, next: PlayerOptions): void {
  options.set(engine, next)
}

/** What {@link setPlayerOptions} said last; before that, options in memory. */
export function playerOptions(engine: ExcaliburEngine): PlayerOptions {
  let current = options.get(engine)
  if (!current) {
    current = new StoragePlayerOptions()
    options.set(engine, current)
  }
  return current
}
