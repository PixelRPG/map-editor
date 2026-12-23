import { BUILT_IN_SKIN_IDS, resolveUiSkin, type UiPalette, type UiSkin, uiSkinErrors } from '@pixelrpg/engine'

/** The colours the Look page offers for the windows. `resolveUiSkin` takes any other one as well. */
export const LOOK_TINTS = [
  { id: 'red', colour: '#e01b24' },
  { id: 'orange', colour: '#ff7800' },
  { id: 'yellow', colour: '#f6d32d' },
  { id: 'green', colour: '#33d17a' },
  { id: 'turquoise', colour: '#1fb5b5' },
  { id: 'blue', colour: '#3584e4' },
  { id: 'purple', colour: '#9141ac' },
  { id: 'pink', colour: '#ff6fae' },
] as const

export type LookTintId = (typeof LOOK_TINTS)[number]['id']

/** What the page marks as chosen. */
export interface LookChoices {
  /** A built-in skin, or what stands in its place: the project's own picture, or a skin this build does not know. */
  readonly base: { readonly kind: 'built-in'; readonly id: string } | { readonly kind: 'own-picture' | 'unknown' }
  readonly tint: { readonly kind: 'none' | 'own'; readonly colour: string | null } | LookTint
  /** The project set text colours itself. */
  readonly ownTextColours: boolean
}

interface LookTint {
  readonly kind: 'offered'
  readonly id: LookTintId
  readonly colour: string
}

const isObject = <T>(value: T | undefined): value is T & object =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * `skin` without what is malformed in it. Such a value is drawn as its default,
 * so nobody sees it go, and an edit that still held it would be refused.
 */
export function usableSkin(skin: UiSkin | undefined): UiSkin {
  const { base, palette, ...rest } = isObject(skin) ? skin : ({} as UiSkin)
  const fine = (part: object) => uiSkinErrors({ base: '', ...part }).length === 0
  const kept = <T extends object>(from: T, wrap: (one: object) => object) =>
    Object.fromEntries(Object.entries(from).filter(([key, value]) => fine(wrap({ [key]: value })))) as Partial<T>
  const colours =
    fine({ palette }) || typeof palette === 'object' ? kept(palette ?? {}, (one) => ({ palette: one })) : {}
  return {
    base: typeof base === 'string' ? base : resolveUiSkin(undefined).base,
    ...kept(rest, (one) => one),
    ...(Object.keys(colours).length > 0 ? { palette: colours as Partial<UiPalette> } : {}),
  }
}

/** What to mark for a project's skin. */
export function lookChoices(stored: UiSkin | undefined): LookChoices {
  const skin = usableSkin(stored)
  const { tint } = resolveUiSkin(skin)
  const offered = LOOK_TINTS.find(({ colour }) => colour === tint?.toLowerCase())
  return {
    base: skin.image
      ? { kind: 'own-picture' }
      : BUILT_IN_SKIN_IDS.includes(skin.base)
        ? { kind: 'built-in', id: skin.base }
        : { kind: 'unknown' },
    tint: offered ? { kind: 'offered', ...offered } : { kind: tint ? 'own' : 'none', colour: tint },
    ownTextColours: skin.palette !== undefined,
  }
}

/**
 * `skin` after a tap on the picture of the built-in skin `id`. A picture of
 * the project's own goes, with the corners and edges that were set for it.
 */
export function withSkin(skin: UiSkin, id: string): UiSkin {
  if (!skin.image) return { ...skin, base: id }
  const { image: _image, insets: _insets, edges: _edges, ...rest } = skin
  return { ...rest, base: id }
}

/** `skin` after a tap on a colour; `null` is "No colour". */
export function withTint(skin: UiSkin, colour: string | null): UiSkin {
  const { tint: _tint, ...rest } = skin
  return colour ? { ...rest, tint: colour } : rest
}

/** `skin` without text colours of its own. */
export function withDefaultColours(skin: UiSkin): UiSkin {
  const { palette: _palette, ...rest } = skin
  return rest
}
