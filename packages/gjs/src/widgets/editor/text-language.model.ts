import {
  listedLocales,
  type LocalizedText,
  ownText,
  resolveText,
  type TextLanguages,
  withLocaleText,
  textLanguages,
} from '@pixelrpg/engine'

// Which language a text row is writing in — GTK-free so the rules are
// unit-testable. The default language is the fallback: a translation
// that is not written yet shows the default wording as a hint.

/** What one text row shows for `locale`: its own wording and the hint behind it. */
export function textShown(
  text: LocalizedText | undefined,
  locale: string,
  languages: TextLanguages,
): { value: string; hint: string } {
  const own = ownText(text, locale, languages)
  // Emptied in the default language is a choice; never written in it is a gap to fill.
  if (locale === languages.default && own !== undefined) return { value: own, hint: '' }
  return { value: own ?? '', hint: resolveText(text, languages.default, languages.default) }
}

/**
 * `text` after the row wrote `value` in `locale`. Emptying a translation
 * removes it (so it counts as missing again); the default language keeps
 * an empty string, as a single-language project always did.
 */
export function textWritten(
  text: LocalizedText | undefined,
  locale: string,
  languages: TextLanguages,
  value: string,
): LocalizedText {
  if (locale === languages.default || value !== '') return withLocaleText(text, locale, value, languages)
  if (typeof text === 'object') {
    const { [locale]: _dropped, ...rest } = text
    return rest
  }
  return locale === languages.plain ? '' : (text ?? '')
}

/**
 * What to keep of a speaker's row that shows `own`, the name the game would say
 * by itself, while nothing is written (`before`). Taken out in one language, it
 * is out in all: the empty text says "no name", nothing at all says `own`.
 */
export function speakerWritten(
  before: LocalizedText | undefined,
  next: LocalizedText,
  own: LocalizedText | undefined,
): LocalizedText | undefined {
  if (own === undefined) return next === '' ? undefined : next
  if (before !== undefined || typeof own === 'string' || typeof next === 'string') return next
  return Object.keys(own).some((locale) => own[locale] && !next[locale]) ? '' : next
}

/**
 * The language the text rows of ONE editor are writing in. Shared by
 * every row of that editor, so switching on one row switches them all.
 * Rows register a refresh callback; the editor clears them when it
 * rebuilds its rows.
 */
export class TextLanguageState {
  languages: TextLanguages = textLanguages(null)
  locale: string = this.languages.default
  private readonly _rows = new Set<() => void>()

  /** More than one language: only then does a text row offer the switch. */
  get multi(): boolean {
    return this.languages.others.length > 0
  }

  get fallback(): string {
    return this.languages.default
  }

  /** What `text` says in the language being written, else in the first one. */
  readonly words = (text: LocalizedText | undefined): string => resolveText(text, this.locale, this.fallback)

  /** A choice made with {@link cycle} is kept until its language goes or another one comes first. */
  setLanguages(languages: TextLanguages | undefined): void {
    const before = this.languages.default
    this.languages = languages ?? textLanguages(null)
    const { default: first } = this.languages
    if (first !== before || !listedLocales(this.languages).includes(this.locale)) this.locale = first
  }

  /** The next language in the list, wrapping round; refreshes every registered row. */
  cycle(): void {
    const all = listedLocales(this.languages)
    this.locale = all[(all.indexOf(this.locale) + 1) % all.length] ?? this.languages.default
    this.refreshAll()
  }

  /** Re-render every registered row (the data changed under them). */
  refreshAll(): void {
    for (const refresh of [...this._rows]) refresh()
  }

  /** Register a row's refresh; returns the way to unregister it. */
  track(refresh: () => void): () => void {
    this._rows.add(refresh)
    return () => this._rows.delete(refresh)
  }

  /** Forget every row (the editor is about to rebuild them). */
  reset(): void {
    this._rows.clear()
  }
}
