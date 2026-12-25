import {
  chosenHudSlots,
  EDITOR_CONSTANTS,
  effectiveGameSystems,
  type GameProjectData,
  HUD_ANCHORS,
  type HudAnchor,
  type HudSlotSpec,
  resolveUiScreen,
  UI_RESOLUTIONS,
  type UiHud,
  type UiHudSlot,
  uiHudErrors,
  type UiResolutionId,
  type UiScreen,
  uiScreenErrors,
} from '@pixelrpg/engine'

/** One picture size in the project's own tiles. */
export interface PictureSize {
  readonly id: UiResolutionId
  readonly columns: number
  readonly rows: number
  /** The size is no whole number of tiles, `columns` and `rows` are the nearest. */
  readonly about: boolean
}

/** Where a display can be: at an edge, or beside what on the map it speaks of. */
export type DisplayPlace = HudAnchor | 'near'

/** One thing the game shows at the edge of the screen. */
export interface DisplayRow {
  readonly id: string
  readonly shown: boolean
  readonly place: DisplayPlace
  readonly places: readonly DisplayPlace[]
}

/** What the rows for the screen show. */
export interface LookScreenModel {
  /** `fill`, a size, or `unknown` for a size of a newer build. */
  readonly picture: UiResolutionId | 'fill' | 'unknown'
  readonly sizes: readonly PictureSize[]
  readonly displays: readonly DisplayRow[]
  /** The project says something about a display the page lists. */
  readonly ownDisplays: boolean
  /** What a run draws from it: the picture's size in game pixels, `null` = all of the screen, and the slots. */
  readonly drawn: { readonly size: { width: number; height: number } | null; readonly slots: readonly HudSlotSpec[] }
  readonly tileSize: number
}

/** One choice of the author's. */
export type LookScreenEdit =
  | { readonly kind: 'picture'; readonly size: UiResolutionId | 'fill' }
  | { readonly kind: 'display'; readonly id: string; readonly shown?: boolean; readonly place?: DisplayPlace }
  | { readonly kind: 'default-displays' }

type Carrier = Pick<GameProjectData, 'gameSystems' | 'ui'>

/** What the project's game systems show, from the top of the screen to the bottom. */
export function offeredSlots(project: Pick<GameProjectData, 'gameSystems'>): HudSlotSpec[] {
  const slots = effectiveGameSystems(project).flatMap((system) => system.hud ?? [])
  return slots.sort((a, b) => HUD_ANCHORS.indexOf(a.anchor) - HUD_ANCHORS.indexOf(b.anchor))
}

export function lookScreenModel(project: Carrier, defaultTileSize: number): LookScreenModel {
  // Out of a file or from a peer. The preview draws tile by tile, so a tiny size would never end.
  const usable = Number.isInteger(defaultTileSize) && defaultTileSize >= 1
  const tileSize = usable ? defaultTileSize : EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
  const { screen } = project.ui ?? {}
  const hud = usableHud(project.ui?.hud)
  const slots = offeredSlots(project)
  const size = resolveUiScreen(screen)
  return {
    picture: size === null ? 'fill' : sizeId(screen),
    sizes: Object.entries(UI_RESOLUTIONS).map(([id, { width, height }]) => ({
      id: id as UiResolutionId,
      columns: Math.round(width / tileSize),
      rows: Math.round(height / tileSize),
      about: width % tileSize !== 0 || height % tileSize !== 0,
    })),
    displays: slots.map((slot) => ({
      id: slot.id,
      shown: hud[slot.id]?.hidden !== true,
      place: hud[slot.id]?.anchor ?? ownPlace(slot),
      places: slot.near ? ['near', ...HUD_ANCHORS] : HUD_ANCHORS,
    })),
    ownDisplays: slots.some(({ id }) => Object.hasOwn(hud, id)),
    drawn: {
      size,
      slots: chosenHudSlots(
        effectiveGameSystems(project).flatMap((s) => s.hud ?? []),
        hud,
      ),
    },
    tileSize,
  }
}

function sizeId(screen: UiScreen | undefined): UiResolutionId | 'unknown' {
  const id = screen?.resolution
  if (id === undefined) return sizeIdOf(resolveUiScreen(screen))
  return Object.hasOwn(UI_RESOLUTIONS, id) ? (id as UiResolutionId) : 'unknown'
}

function sizeIdOf(size: object | null): UiResolutionId | 'unknown' {
  return (Object.keys(UI_RESOLUTIONS) as UiResolutionId[]).find((id) => UI_RESOLUTIONS[id] === size) ?? 'unknown'
}

/** `screen` if an edit may hold it, otherwise nothing: it is drawn as nothing. */
export function usableScreen(screen: UiScreen | undefined): UiScreen | null {
  return screen !== undefined && uiScreenErrors(screen).length === 0 ? screen : null
}

/** `hud` without what is malformed in it. A run ignores that, and an edit that still held it would be refused. */
export function usableHud(hud: UiHud | undefined): UiHud {
  if (typeof hud !== 'object' || hud === null || Array.isArray(hud)) return {}
  return Object.fromEntries(Object.entries(hud).filter(([id, slot]) => uiHudErrors({ [id]: slot }).length === 0))
}

/** Where `slot` is as long as the project says nothing. */
const ownPlace = ({ near, anchor }: HudSlotSpec): DisplayPlace => (near ? 'near' : anchor)

/** What the project says about `slot` after `change`; `undefined` once that is what the game does anyway. */
export function withDisplay(
  slot: HudSlotSpec,
  before: UiHudSlot | undefined,
  change: { shown?: boolean; place?: DisplayPlace },
): UiHudSlot | undefined {
  const { hidden, anchor, ...rest } = before ?? {}
  const shown = change.shown ?? hidden !== true
  const place = change.place ?? anchor ?? ownPlace(slot)
  const after = {
    ...rest,
    ...(shown ? {} : { hidden: true }),
    ...(place === ownPlace(slot) || place === 'near' ? {} : { anchor: place }),
  }
  return Object.keys(after).length > 0 ? after : undefined
}
