import type { LocalizedText } from '../types/data/index.ts'
import { isLocalizedText, type Named, type TextLanguages, withNameText } from '../types/data/index.ts'
import type { TextPath, TextPlace } from './project-texts.ts'

/** The text at `path` inside `holder`, or `undefined` when there is none any more. */
export function textAt(holder: unknown, path: TextPath): LocalizedText | undefined {
  let at = holder
  for (const key of path) {
    if (at === null || typeof at !== 'object' || !Object.hasOwn(at, key)) return undefined
    at = (at as Record<string | number, unknown>)[key]
  }
  return isLocalizedText(at) ? at : undefined
}

/**
 * `holder` with `text` at `path`; everything beside the path is the very same
 * object as before, `holder` itself is left alone. `null` when no text stands there.
 */
export function withTextAt<T extends object>(holder: T, path: TextPath, text: LocalizedText): T | null {
  if (path.length === 0 || textAt(holder, path) === undefined) return null
  return replaced(holder, path, text) as T
}

/** {@link withTextAt} for a place of `textPlaces`, whose text may be a name with its languages beside it. */
export function withPlaceText<T extends object>(
  holder: T,
  { path, isName }: Pick<TextPlace, 'path' | 'isName'>,
  text: LocalizedText,
  languages: TextLanguages,
): T | null {
  if (!isName) return withTextAt(holder, path, text)
  if (textAt(holder, path) === undefined) return null
  const [part] = path.length > 1 ? path : []
  if (part === undefined) return withNameText(holder as T & Named, text, languages)
  const named = (holder as Record<string | number, unknown>)[part] as Named
  return { ...holder, [part]: withNameText(named, text, languages) }
}

function replaced(value: unknown, [key, ...rest]: TextPath, text: LocalizedText): unknown {
  if (key === undefined) return text
  const copy = (Array.isArray(value) ? [...value] : { ...(value as object) }) as Record<string | number, unknown>
  copy[key] = replaced(copy[key], rest, text)
  return copy
}
