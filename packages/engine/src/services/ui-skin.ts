import type { ProjectUi, UiPalette, UiSkin, UiSkinEdges } from '../types/data/ProjectUi.ts'
import { isProjectRelativePath } from '../types/data/SoundEntry.ts'
import type { ImageReference } from '../types/reference/index.ts'
import { uiHudErrors } from './hud-choices.ts'
import { NIGHT_ART, PAPER_ART, PLAIN_ART, type SkinArt, WOOD_ART } from './skin-art.ts'
import { SKIN_PIECE_SIZE } from './skin-sheet.ts'
import { uiScreenWarnings } from './ui-screen.ts'

const DEFAULT_SKIN = 'plain'
const DEFAULT_INSETS = 8
const EDGES: readonly unknown[] = ['tile', 'stretch'] satisfies UiSkinEdges[]

/** The skins that ship with the engine, by id. A new one is one entry here. */
const BUILT_IN_SKINS: Readonly<Record<string, { art: SkinArt; palette: UiPalette }>> = {
  [DEFAULT_SKIN]: {
    art: PLAIN_ART,
    palette: { text: '#fff8e6', dim: '#b8b3a8', accent: '#f2e8cf', shadow: '#15192b' },
  },
  paper: { art: PAPER_ART, palette: { text: '#3a2214', dim: '#70502f', accent: '#8a3324', shadow: '#fff6df' } },
  wood: { art: WOOD_ART, palette: { text: '#fff1d6', dim: '#d8b98c', accent: '#ffd166', shadow: '#24130a' } },
  night: { art: NIGHT_ART, palette: { text: '#f0f0ff', dim: '#aab0e6', accent: '#ffd98a', shadow: '#17143f' } },
}

/** Ids a skin's `base` can name in this build. */
export const BUILT_IN_SKIN_IDS: readonly string[] = Object.keys(BUILT_IN_SKINS)

/** The picture of a built-in skin, by an id out of {@link BUILT_IN_SKIN_IDS}. */
export function builtInSkinArt(id: string): SkinArt {
  return BUILT_IN_SKINS[id].art
}

/** A skin with nothing left open; `null` means the base picture as it is. */
export interface ResolvedUiSkin {
  base: string
  tint: string | null
  image: ImageReference | null
  insets: number
  edges: UiSkinEdges
  palette: UiPalette
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isColour(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
}

function isBuiltInSkin(id: unknown): id is string {
  return typeof id === 'string' && BUILT_IN_SKIN_IDS.includes(id)
}

function isSkinImage(value: unknown): value is ImageReference {
  return isRecord(value) && value.type === 'image' && typeof value.id === 'string' && isProjectRelativePath(value.path)
}

/** Two corners must leave at least one pixel of edge between them. */
function isInsets(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) * 2 < SKIN_PIECE_SIZE
}

function isEdges(value: unknown): value is UiSkinEdges {
  return EDGES.includes(value)
}

/**
 * The skin to draw with: every default filled in, and every value that is
 * not usable replaced by its default. The one place that knows the defaults.
 * Never throws, whatever the file holds.
 */
export function resolveUiSkin(skin: UiSkin | undefined): ResolvedUiSkin {
  const given: Record<string, unknown> = isRecord(skin) ? skin : {}
  const colours = isRecord(given.palette) ? given.palette : {}
  const base = isBuiltInSkin(given.base) ? given.base : DEFAULT_SKIN
  const defaults = BUILT_IN_SKINS[base].palette
  const colour = (key: keyof UiPalette) => {
    const own = colours[key]
    return isColour(own) ? own : defaults[key]
  }
  return {
    base,
    tint: isColour(given.tint) ? given.tint : null,
    image: isSkinImage(given.image) ? given.image : null,
    insets: isInsets(given.insets) ? given.insets : DEFAULT_INSETS,
    edges: isEdges(given.edges) ? given.edges : 'tile',
    palette: { text: colour('text'), dim: colour('dim'), accent: colour('accent'), shadow: colour('shadow') },
  }
}

/**
 * What is malformed in a stored skin, one line each. An unknown `base` is not:
 * it may be a skin of a newer build (see {@link projectUiWarnings}).
 */
export function uiSkinErrors(value: unknown): string[] {
  if (!isRecord(value)) return ['skin is not an object']
  const errors: string[] = []
  if (typeof value.base !== 'string') errors.push('skin.base must be the id of a skin')
  if (value.tint !== undefined && !isColour(value.tint)) errors.push('skin.tint must be a #rrggbb colour')
  if (value.image !== undefined && !isSkinImage(value.image)) {
    errors.push('skin.image must be an image reference inside the project directory')
  }
  if (value.insets !== undefined && !isInsets(value.insets)) {
    errors.push(`skin.insets must be a whole number of at least 1 and under ${SKIN_PIECE_SIZE / 2}`)
  }
  if (value.edges !== undefined && !isEdges(value.edges)) errors.push('skin.edges must be "tile" or "stretch"')
  if (value.palette !== undefined && !isRecord(value.palette)) errors.push('skin.palette is not an object')
  if (isRecord(value.palette)) {
    for (const key of Object.keys(BUILT_IN_SKINS[DEFAULT_SKIN].palette)) {
      const own = value.palette[key]
      if (own !== undefined && !isColour(own)) errors.push(`skin.palette.${key} must be a #rrggbb colour`)
    }
  }
  return errors
}

/** What a load reports about a project's `ui`. Nothing here stops the project from opening. */
export function projectUiWarnings(ui: ProjectUi | undefined): string[] {
  if (ui === undefined) return []
  if (!isRecord(ui)) return ['not an object']
  const warnings = ui.screen === undefined ? [] : uiScreenWarnings(ui.screen)
  if (ui.hud !== undefined) warnings.push(...uiHudErrors(ui.hud))
  if (ui.skin === undefined) return warnings
  warnings.push(...uiSkinErrors(ui.skin))
  const base = isRecord(ui.skin) ? ui.skin.base : undefined
  if (typeof base === 'string' && !isBuiltInSkin(base)) {
    warnings.push(`skin.base "${base}" is not a skin this build has, "${DEFAULT_SKIN}" is used`)
  }
  return warnings
}
