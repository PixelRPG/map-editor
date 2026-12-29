/**
 * Authored game text: a plain string (one language, see
 * {@link TextLanguages.plain}; passes through unchanged) or a map from
 * locale code to the text in that language.
 * EVERY player-visible string in game data uses this type from its first
 * commit — it is about the game's own content, not the editor's gettext UI.
 */
export type LocalizedText = string | Readonly<Record<string, string>>

/** The languages a project is written in. `default` is the fallback for a missing translation. */
export interface ProjectLanguages {
  default: string
  others: string[]
}

/**
 * A project's languages together with the one its plain strings are in.
 * Only {@link textLanguages} makes one, and everything that counts or
 * writes texts asks for one, so none of them can take a plain string for
 * the default language.
 */
export interface TextLanguages extends ProjectLanguages {
  /** The language of every plain string. It may be missing from the project's list. */
  plain: string
}

/** What a project without a `languages` block means. */
export const DEFAULT_LANGUAGES: Readonly<ProjectLanguages> = { default: 'en', others: [] }

/** Short BCP-47-ish code: `en`, `de`, `pt-BR`, `zh-Hant-TW`. */
const LOCALE_PATTERN = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}$/

export function isLocaleCode(value: unknown): value is string {
  return typeof value === 'string' && LOCALE_PATTERN.test(value)
}

/** Why `value` is not a valid {@link ProjectLanguages}, or `null` when it is. */
export function languagesError(value: unknown): string | null {
  if (value == null || typeof value !== 'object') return 'not an object'
  const v = value as Record<string, unknown>
  if (!isLocaleCode(v.default)) return `invalid default locale "${String(v.default)}"`
  if (!Array.isArray(v.others)) return 'others must be an array'
  const seen = new Set<string>()
  for (const code of v.others) {
    if (!isLocaleCode(code)) return `invalid locale "${String(code)}"`
    if (code === v.default) return `default locale "${code}" must not be in others`
    if (seen.has(code)) return `duplicate locale "${code}"`
    seen.add(code)
  }
  return null
}

/** The project's languages, treating an absent block as English only. */
export function effectiveLanguages(languages: ProjectLanguages | undefined): ProjectLanguages {
  return languages ?? { default: DEFAULT_LANGUAGES.default, others: [] }
}

/** The project's languages with the one of its plain strings: the recorded one, else the default. */
export function textLanguages(
  project: { languages?: ProjectLanguages; plainTextLanguage?: string } | null | undefined,
): TextLanguages {
  const { default: first, others } = effectiveLanguages(project?.languages)
  return { default: first, others, plain: project?.plainTextLanguage ?? first }
}

/** Every locale the project lists, default first. */
export function listedLocales(languages: ProjectLanguages | undefined): string[] {
  const l = effectiveLanguages(languages)
  return [l.default, ...l.others]
}

/** True for a string or a record of strings. */
export function isLocalizedText(value: unknown): value is LocalizedText {
  if (typeof value === 'string') return true
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return false
  return Object.values(value).every((v) => typeof v === 'string')
}

/**
 * The text to show for `locale`. A plain string passes through; for a
 * map: exact locale, then its bare language (`de-AT` → `de`), then
 * `fallback` (the project default), then the first entry, else `''`.
 */
export function resolveText(text: LocalizedText | undefined, locale: string, fallback: string): string {
  if (text === undefined) return ''
  if (typeof text === 'string') return text
  const language = locale.split('-')[0]
  for (const key of [locale, language, fallback]) {
    const hit = Object.hasOwn(text, key) ? text[key] : undefined
    if (hit !== undefined) return hit
  }
  return Object.values(text)[0] ?? ''
}

/** `text` as somebody reads it who plays a game in `languages` in `locale`; absent = the game's first language. */
export function playedText(
  text: LocalizedText | undefined,
  languages: ProjectLanguages | undefined,
  locale: string | undefined,
): string {
  const fallback = effectiveLanguages(languages).default
  return resolveText(text, locale ?? fallback, fallback)
}

/**
 * A text the game puts together while it runs, in every language somebody may
 * read it in: those of the project and those `parts` have words in. `make` gets
 * one of them at a time. Everybody who plays along reads it in their own.
 */
export function inEveryLanguage(
  make: (locale: string) => string,
  languages: ProjectLanguages | undefined,
  parts: readonly (LocalizedText | undefined)[] = [],
): LocalizedText {
  const written = parts.flatMap((part) => (typeof part === 'object' ? Object.keys(part) : []))
  const said = [...new Set([...listedLocales(languages), ...written])].map((locale) => [locale, make(locale)] as const)
  const [first] = said
  return said.every(([, words]) => words === first[1]) ? first[1] : Object.fromEntries(said)
}

/** What `text` says in exactly `locale`, without any fallback; `undefined` when it has no entry for it. */
export function ownText(text: LocalizedText | undefined, locale: string, languages: TextLanguages): string | undefined {
  if (typeof text === 'string') return locale === languages.plain ? text : undefined
  return text && Object.hasOwn(text, locale) ? text[locale] : undefined
}

/**
 * `text` with `value` set for `locale`. It is a plain string only while
 * nothing but the language of plain strings is written, and that is the
 * default; otherwise a map that keeps the old words under their language.
 */
export function withLocaleText(
  text: LocalizedText | undefined,
  locale: string,
  value: string,
  languages: TextLanguages,
): LocalizedText {
  const { plain } = languages
  if (locale === plain && typeof text !== 'object') return value
  if (typeof text === 'object') return { ...text, [locale]: value }
  // An empty line nobody wrote anything on is no wording: kept as an entry it would show as a blank.
  const written = text !== undefined && (text !== '' || plain === languages.default)
  return written ? { [plain]: text, [locale]: value } : { [locale]: value }
}

/** A new text, written in the default language. */
export function newText(value: string, languages: TextLanguages): LocalizedText {
  return withLocaleText(undefined, languages.default, value, languages)
}

/** The locale codes a text has words in; an empty plain string has none. */
export function localesOfText(text: LocalizedText | undefined, languages: TextLanguages): string[] {
  if (typeof text === 'string') return text === '' ? [] : [languages.plain]
  return Object.keys(text ?? {})
}
