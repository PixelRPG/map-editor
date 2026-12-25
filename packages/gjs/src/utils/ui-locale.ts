import GLib from '@girs/glib-2.0'

/**
 * The language of the window the way `Intl` writes it, `de-AT`. English where
 * the system names none: `C` and `POSIX` are no languages, and `Intl` throws
 * on a tag it cannot read, which would take a whole page down.
 */
export function uiLocale(names: readonly string[] = GLib.get_language_names()): string {
  const name = names[0]?.split(/[.@]/)[0]
  if (!name || name === 'C' || name === 'POSIX') return 'en'
  try {
    return Intl.getCanonicalLocales(name.replaceAll('_', '-'))[0] ?? 'en'
  } catch {
    return 'en'
  }
}

/** The same without the country, `de`: the texts of a game are filed by it. */
export function uiLanguage(names?: readonly string[]): string {
  return uiLocale(names).split('-')[0]
}
