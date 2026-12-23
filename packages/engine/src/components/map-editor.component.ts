import { Component } from 'excalibur'
import type { SpriteDataBase } from '../types/data/SpriteDataBase.ts'

/**
 * One sprite on one tile of the editor shadow. Order within a cell is
 * NOT stored here: the renderer sorts a cell's refs by the position of
 * `layerId` in `MapData.layers` (`services/layer-order.ts`), so the
 * shadow's insertion order never has to agree with the file.
 *
 * It carries everything the file says about the tile (the
 * `SpriteDataBase` overrides too): the shadow is what gets saved, so a
 * field missing here would be deleted from every map that is edited.
 */
export interface TileSpriteRef extends SpriteDataBase {
  spriteSetId: string
  spriteId: number
  animationId?: string
  layerId: string
}

/**
 * Per-tilemap editor shadow state. Holds the active list of sprite
 * references on each tile so the editor can read + mutate without
 * round-tripping through `mapData.layers[].sprites[]` (which is the
 * JSON-backed source of truth and gets synced on save, not on every
 * paint).
 *
 * Pure data per AGENTS.md ECS doctrine: `sprites` is a flat
 * JSON-serializable `Record` keyed by `"tileX,tileY"`. Read / write
 * verbs live in `services/map-editor-shadow.service.ts` as free
 * functions (`getSpritesAt`, `setSpritesAt`, `setInitialSprites`,
 * `iterateOccupiedCoords`). Callers pass `(tileX, tileY)` numeric
 * coords rather than runtime `ex.Tile` objects, decoupling the
 * shadow state from Excalibur's entity graph.
 *
 * `revision` counts writes to `sprites` (bumped by the write verbs, so
 * every paint / erase / fill / undo / remote op / plane move ticks it).
 * Readers that cache something derived from the shadow — the fill
 * preview's flood-fill region — compare it instead of subscribing to
 * every mutation path: a derived value is valid iff the revision it was
 * computed at is the current one.
 */
export class MapEditorComponent extends Component {
  public sprites: Record<string, TileSpriteRef[]> = {}
  public revision = 0
}
