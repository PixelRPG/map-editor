import type { PausePage } from '../game-systems/game-system-spec.ts'
import { localeLabel } from '../types/data/LocaleNames.ts'
import { effectiveLanguages, listedLocales, type ProjectLanguages } from '../types/data/LocalizedText.ts'
import type { MenuPage, MenuRow } from '../types/MenuPage.ts'
import type { SoundEntry, SoundKind } from '../types/data/SoundEntry.ts'
import { withWayBack } from './menu-build.ts'
import { OPTION_WORDS } from './options-words.ts'
import { chosenLocale, type LanguageWish, type PlayerOptionValues } from './player-options.ts'

/*
 * The options page and the list of languages it leads to, from plain values to
 * plain data, and what a press to the side does to those values. A title
 * screen opens the same pages.
 */

export const OPTIONS_PAGE = 'options'
export const LANGUAGE_ROW = 'language'
export const LANGUAGE_PAGE = 'languages'
const LANGUAGE_PREFIX = 'language-'

/** Few enough to go through with a finger, and the defaults are on a step. */
export const VOLUME_STEPS = 5

const VOLUMES = { volume: 'volumeMaster', music: 'volumeMusic', effects: 'volumeEffects' } as const
type VolumeRow = keyof typeof VOLUMES
const isVolumeRow = (row: string): row is VolumeRow => Object.hasOwn(VOLUMES, row)

/** What the game and the device have that an option would change. */
export interface OptionsInput {
  readonly options: PlayerOptionValues
  readonly languages?: ProjectLanguages
  /** The kinds of sound that can be heard in this game. */
  readonly sounds?: ReadonlySet<SoundKind>
  /** Somebody plays with the buttons on the screen. */
  readonly touch?: boolean
}

/**
 * The kinds of sound that can be heard in a game: those of its sound bank,
 * where an enabled game system fills the `sound` page.
 */
export function audibleSoundKinds(
  pages: readonly PausePage[] = [],
  sounds: readonly SoundEntry[] = [],
): ReadonlySet<SoundKind> {
  return new Set(pages.includes('sound') ? sounds.map(({ kind }) => kind) : [])
}

/** The rows of the options page. A row is there only where it does something. */
export function optionRows({ options, languages, sounds = new Set(), touch }: OptionsInput): MenuRow[] {
  const rows: MenuRow[] = []
  const { on, off } = OPTION_WORDS
  if (listedLocales(languages).length > 1) {
    const text = localeLabel(currentLocale(options, languages))
    rows.push({ id: LANGUAGE_ROW, label: OPTION_WORDS.language, details: [{ text }] })
  }
  rows.push({ id: 'letters', label: OPTION_WORDS.letters, value: { text: options.largeLetters ? on : off } })
  const volume = (id: VolumeRow): MenuRow => ({
    id,
    label: OPTION_WORDS[id],
    value: { level: volumeLevel(options[VOLUMES[id]]), of: VOLUME_STEPS },
  })
  if (sounds.size > 0) rows.push({ id: 'sound', label: OPTION_WORDS.sound, value: { text: options.muted ? off : on } })
  if (sounds.size > 0 && !options.muted) {
    rows.push(volume('volume'))
    if (sounds.has('music')) rows.push(volume('music'))
    if (sounds.has('sfx')) rows.push(volume('effects'))
  }
  if (sounds.has('sfx')) {
    rows.push({ id: 'captions', label: OPTION_WORDS.captions, value: { text: options.cueVisible ? on : off } })
  }
  if (touch) {
    const text = options.handed === 'left' ? OPTION_WORDS.onTheLeft : OPTION_WORDS.onTheRight
    rows.push({ id: 'buttons', label: OPTION_WORDS.buttons, value: { text } })
  }
  return rows
}

export function optionsPage(input: OptionsInput): MenuPage {
  return withWayBack(OPTIONS_PAGE, OPTION_WORDS.options, optionRows(input))
}

/** What one press to the left (-1) or right (1) on `row` changes; `null` = nothing, as at both ends of a volume. */
export function steppedOption(
  options: PlayerOptionValues,
  row: string,
  by: -1 | 1,
): Partial<PlayerOptionValues> | null {
  if (isVolumeRow(row)) {
    const level = volumeLevel(options[VOLUMES[row]])
    const next = Math.min(VOLUME_STEPS, Math.max(0, level + by))
    return next === level ? null : { [VOLUMES[row]]: next / VOLUME_STEPS }
  }
  if (row === 'letters') return { largeLetters: !options.largeLetters }
  if (row === 'sound') return { muted: !options.muted }
  if (row === 'captions') return { cueVisible: !options.cueVisible }
  if (row === 'buttons') return { handed: options.handed === 'left' ? 'right' : 'left' }
  return null
}

/** The nearest step; a host may keep values between two. Only silence is 0, and only all of it is full. */
function volumeLevel(volume: number): number {
  if (volume <= 0) return 0
  if (volume >= 1) return VOLUME_STEPS
  return Math.min(VOLUME_STEPS - 1, Math.max(1, Math.round(volume * VOLUME_STEPS)))
}

/** The languages of the project, each by its own name, so that anybody finds theirs in a language they cannot read. */
export function languagePage(options: LanguageWish, languages: ProjectLanguages | undefined): MenuPage {
  const current = currentLocale(options, languages)
  const { default: own } = effectiveLanguages(languages)
  const rows = listedLocales(languages).map((code): MenuRow => {
    const details = []
    if (code === current) details.push({ text: OPTION_WORDS.chosen })
    if (code === own) details.push({ text: OPTION_WORDS.ownLanguage })
    return { id: LANGUAGE_PREFIX + code, label: localeLabel(code), details }
  })
  return withWayBack(LANGUAGE_PAGE, OPTION_WORDS.language, rows)
}

/**
 * The language a row of {@link languagePage} stands for. The project's default
 * is a choice like any other, so the next game speaks it too.
 */
export function languageOfRow(row: string): Partial<PlayerOptionValues> | null {
  return row.startsWith(LANGUAGE_PREFIX) ? { gameLanguage: row.slice(LANGUAGE_PREFIX.length) } : null
}

function currentLocale(options: LanguageWish, languages: ProjectLanguages | undefined): string {
  return chosenLocale(options, languages) ?? effectiveLanguages(languages).default
}
