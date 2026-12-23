import type { HudAnchor } from '../../game-systems/hud-slot-spec.ts'
import type { ImageReference } from '../reference/index'

/**
 * Text colours of a skin, each `#rrggbb`. `text`, `dim` and `accent` are read
 * on its windows, plates and buttons; `shadow`, the opposite of `text`, on the
 * filled `tab` and `cursor`.
 */
export interface UiPalette {
  text: string
  dim: string
  accent: string
  shadow: string
}

/** What a skin does with a window's edges between the corners. */
export type UiSkinEdges = 'tile' | 'stretch'

/** The look of the in-game windows. `resolveUiSkin` fills in whatever is absent. */
export interface UiSkin {
  /** Id of a built-in skin. An id this build does not know is drawn as `plain` and kept in the file. */
  base: string
  /** `#rrggbb`, recolours the base picture. */
  tint?: string
  /** The project's own sheet in the layout of `services/skin-sheet.ts`; replaces the base picture. */
  image?: ImageReference
  /** Corner size in sheet pixels. */
  insets?: number
  edges?: UiSkinEdges
  palette?: Partial<UiPalette>
}

/** What the project says about one HUD slot; whatever is absent stays as the slot's game system declares it. */
export interface UiHudSlot {
  hidden?: boolean
  anchor?: HudAnchor
}

/** By slot id. An id no enabled game system declares does nothing and is kept in the file. */
export type UiHud = Record<string, UiHudSlot>

/**
 * How much of the map a run shows. `dynamic` fills the screen; `fixed` shows
 * the same number of game pixels everywhere, with a border around them.
 */
export interface UiScreen {
  zoom: 'dynamic' | 'fixed'
  /** Id out of `UI_RESOLUTIONS`, read in `fixed`. An id this build does not know is drawn as the preset and kept. */
  resolution?: string
}

/**
 * How the running game presents itself, one optional section per topic. A
 * newer editor may have written sections this type does not list; they stay
 * in the data untouched.
 */
export interface ProjectUi {
  skin?: UiSkin
  screen?: UiScreen
  hud?: UiHud
}
