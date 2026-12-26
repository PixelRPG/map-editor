import GLib from '@girs/glib-2.0'

/**
 * The language of the window the way `Intl` writes it, `de-AT`. English where
 * the system names none: `C` and `POSIX` are no languages, and `Intl` throws
 * on a tag it cannot read, which would take a whole page down.
 */
export function uiLocale(names: readonly string[] = GLib.get_language_names()): string {
  return localeOf(names[0] ?? '') ?? 'en'
}

/** Every language the person reads, the best first, as a browser names them; none where the system names none. */
export function deviceLocales(names: readonly string[] = GLib.get_language_names()): string[] {
  return [...new Set(names.flatMap((name) => localeOf(name) ?? []))]
}

function localeOf(posix: string): string | null {
  const name = posix.split(/[.@]/)[0]
  if (!name || name === 'C' || name === 'POSIX') return null
  try {
    return Intl.getCanonicalLocales(name.replaceAll('_', '-'))[0] ?? null
  } catch {
    return null
  }
}

/** The same without the country, `de`: the texts of a game are filed by it. */
export function uiLanguage(names?: readonly string[]): string {
  return uiLocale(names).split('-')[0]
}
