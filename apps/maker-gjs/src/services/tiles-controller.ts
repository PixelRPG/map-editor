import { type ColliderShape, CollisionPreset, type SheetPiece } from '@pixelrpg/engine'
import type { SpriteSetImportResult, TerrainDraft } from '@pixelrpg/gjs'
import type { TilesView } from '../widgets/tiles-view.ts'
import type { CastController } from './cast-controller.ts'
import type { ProjectStore } from './project-store.ts'
import type { PicturePlace, PiecePlace } from './picture-edits.ts'
import type { SheetUsers } from './sheet-users.ts'
import type { TileChange } from './tile-change.ts'
import type { UndoOffer } from './undo-toasts.ts'
import { presentSheetInUse } from '../widgets/tiles/tiles-dialogs.ts'
import { deleteDrawing } from './delete-drawing.ts'
import { isDrawnSheet, nameOfDrawn } from './drawn-sheets.ts'
import { spriteSetLabel } from './figures.ts'
import { whenCalm } from './when-calm.ts'

/** What changing a sheet says, each with the way back. */
export interface TileReports {
  reportDeleted(name: string, offer: UndoOffer): void
  /** `count` tiles got other words. */
  reportNamed(count: number, offer: UndoOffer): void
  /** `count` tiles became bridges, or are none any more. */
  reportBridges(count: number, on: boolean, offer: UndoOffer): void
  /** `count` tiles stop the hero in another way now: as a whole, in part or not at all. */
  reportWalls(count: number, now: WallKind, offer: UndoOffer): void
  /** Some tiles are one picture now, or are none any more, or another part of it is above the hero. */
  reportPiece(did: PieceEdit['did'], offer: UndoOffer): void
}

/** The window's side of the sheets. */
export interface TilesHost {
  readonly reports: TileReports
  /** Open the drawing page on a picture. */
  drawOn(place: PicturePlace | PiecePlace): void
}

/** What tiles are for the hero after a change. */
export type WallKind = 'wall' | 'part' | 'free'

function wallKindOf(preset: string): WallKind {
  if (preset === CollisionPreset.Free) return 'free'
  return preset === CollisionPreset.Wall ? 'wall' : 'part'
}

/** What somebody said about a picture of more than one tile. */
export interface PieceEdit {
  readonly did: 'made' | 'moved' | 'apart'
  readonly change: (pieces: readonly SheetPiece[] | undefined) => readonly SheetPiece[]
  /** Tiles that stop the hero from now on. */
  readonly walls?: readonly number[]
}

/**
 * Owns the Tiles (Sheets) view's data + read path — a delegating shell:
 * every mutation routes to the {@link ProjectStore} (sprite-set CRUD +
 * tile properties: the single persist + collab-broadcast pipeline).
 * Animation authoring moved to the Cast matrix, so this controller no
 * longer calls the {@link CastController} — it only SUBSCRIBES to it,
 * which is why `cast` is a plain constructor parameter and not a field.
 *
 * Hydration is event-driven: the view re-loads on the store's
 * `project-changed` / `sprite-sets-changed`, and the Appearances
 * section follows the cast controller's `appearances-changed`.
 */
export class TilesController {
  constructor(
    private readonly view: TilesView,
    private readonly store: ProjectStore,
    cast: CastController,
    private readonly host: TilesHost,
  ) {
    view.bindCallbacks(this.callbacks)
    view.idMark = () => this.store.idMark()
    // The Sheets view lists appearances as raw assets (import / delete /
    // glance); animation authoring lives in the Cast matrix now. The cast
    // controller still owns appearance data + pushes the list + shared
    // preview map on every refresh so the gallery + glance stay current.
    view.bindAppearanceCallbacks({
      deleteAppearance: (sheetId) => this._delete([sheetId]),
    })
    cast.on('appearances-changed', ({ sheets, spriteSetsById, isOther }) => {
      this.view.setAppearances(sheets, spriteSetsById, isOther)
    })
    // Sprite-set CRUD from the view's gallery → the store, so the
    // copy/register + collab broadcast live in a single place.
    view.connect('spriteset-imported', (_v: TilesView, result: SpriteSetImportResult) => {
      void this.store.comingSheets.import(result)
    })
    view.connect('spriteset-rename-requested', (_v: TilesView, id: string, name: string) => {
      this.store.sheets.renameSpriteSet(id, name)
    })
    view.connect('spriteset-reorder-requested', (_v: TilesView, orderedIds: string[]) => {
      this.store.reorderSpriteSets(orderedIds)
    })
    view.connect('spriteset-delete-requested', (_v: TilesView, ids: string[]) => {
      this._delete(ids)
    })
    store.on('project-changed', (project) => {
      void this.view.setProject(project?.resource ?? null, true)
    })
    // Sprite-sets are shared project assets shown in BOTH the Cast view
    // (a character's sheet) and this view (a tileset) — re-hydrate on
    // any set change (import / delete / rename / inbound peer op).
    store.on('sprite-sets-changed', () => {
      void this.view.setProject(this.store.resource)
    })
    store.on(
      'picture-changed',
      whenCalm(() => void this.view.setProject(this.store.resource)),
    )
    store.on('maps-changed', ({ added, removed }) => {
      if (added || removed) this.view.refreshMapUsage(this.store.resource)
    })
    // Also after an Undo, which no callback of the view hears of.
    store.on('tile-properties-changed', () => {
      this.view.refreshInspectorForSelection()
      this.view.refreshTileCollision()
    })
    // A brush defined here, or by a peer: only the Ground brushes row's
    // count changes, so re-reading it beats re-hydrating the whole view
    // (which would reload the sheet and drop the palette's selection).
    store.on('terrains-changed', () => {
      this.view.refreshTerrainCount()
    })
  }

  /** More than one where a card stands for several. One Undo brings all of them back. */
  private _delete(ids: readonly string[]): void {
    const sheets = ids.map((id) => ({ id, name: spriteSetLabel(id, this.store.resource?.spriteSets.get(id)?.data) }))
    const name = sheets.some(isDrawnSheet) ? nameOfDrawn(sheets, (sheet) => sheet.name) : sheets[0].name
    const offers = ids.flatMap((id) => {
      const offer = this.store.deleteSpriteSet(id)
      if (offer) this.view.leaveSheet(id)
      return offer ?? []
    })
    if (offers.length === 0) return
    this.host.reports.reportDeleted(name, {
      left: () => JSON.stringify(offers.map((offer) => offer.left())),
      undo: () => {
        for (const offer of offers) offer.undo()
      },
    })
  }

  private _reportWalls(change: TileChange | null, now: WallKind): void {
    if (change && change.count > 0) this.host.reports.reportWalls(change.count, now, change)
  }

  /** Wire once into `TilesView.bindCallbacks`. */
  readonly callbacks = {
    // Tile-property mutations (collision / Surface) delegate to the store —
    // the single owner of sprite-set descriptor writes + collab
    // broadcast — so a local edit persists, broadcasts a
    // `__project/spriteset.update` to peers, and refreshes live
    // engine collision through the host's `tile-properties-changed`
    // subscription. This controller only refreshes the inspector
    // afterwards so the panel reflects the new state.
    setCollision: (spriteSetId: string, spriteId: number, preset: string) => {
      const change = this.store.sheets.setTileCollision(spriteSetId, spriteId, preset)
      this.view.refreshInspectorForSelection()
      // The palette's "Show walls" hatch reads the same descriptors, so
      // it has to be re-described too — the inspector only speaks for
      // the one selected tile.
      this.view.refreshTileCollision()
      this._reportWalls(change, wallKindOf(preset))
    },
    // One Wall-brush stroke: a single batched write, so a 1024-tile set
    // costs one persist + one peer op rather than one per tile. No tile
    // is selected in paint mode, so only the hatch needs refreshing.
    setCollisions: (spriteSetId: string, spriteIds: number[], preset: string) => {
      const change = this.store.sheets.setTileCollisions(spriteSetId, spriteIds, preset)
      this.view.refreshTileCollision()
      this._reportWalls(change, wallKindOf(preset))
    },
    setBridges: (spriteSetId: string, spriteIds: number[], on: boolean) => {
      const offer = this.store.sheets.setTileBridges(spriteSetId, spriteIds, on)
      this.view.refreshInspectorForSelection()
      if (offer) this.host.reports.reportBridges(offer.count, on, offer)
    },
    changePieces: (spriteSetId: string, { did, change, walls }: PieceEdit) => {
      const offer = this.store.sheets.changePieces(spriteSetId, change, walls)
      if (offer) this.host.reports.reportPiece(did, offer)
    },
    // The Full-view shape editor's save. Hand-drawn shapes change which
    // pictogram (if any) matches, so the inspector AND the hatch both
    // have to be re-read.
    setShapes: (spriteSetId: string, spriteId: number, shapes: ColliderShape[]) => {
      const change = this.store.sheets.setTileShapes(spriteSetId, spriteId, shapes)
      this.view.refreshInspectorForSelection()
      this.view.refreshTileCollision()
      this._reportWalls(change, 'part')
    },
    setSurface: (spriteSetId: string, spriteId: number, surface: string | null) => {
      this.store.sheets.setTileSurface(spriteSetId, spriteId, surface)
      this.view.refreshInspectorForSelection()
    },
    setTags: (spriteSetId: string, tags: ReadonlyMap<number, readonly string[]>) => {
      const offer = this.store.sheets.setTileTags(spriteSetId, tags)
      this.view.refreshInspectorForSelection()
      if (offer) this.host.reports.reportNamed(tags.size, offer)
    },
    // A ground brush, defined or re-placed (TERRAIN.md § 5). The
    // walkable switch is a collision write over the block's tiles, not
    // a field on the terrain: "the hero can walk on it" is a property
    // of the tiles, and the Wall brush and the tile inspector must
    // agree with it afterwards. "What is it?" is the same kind of write.
    // Brush and tiles go in one, so one Create costs one persist and one
    // peer op.
    setTerrain: (spriteSetId: string, draft: TerrainDraft) => {
      const { walkable, surface, spriteIds } = draft
      const collision = walkable === undefined ? undefined : walkable ? CollisionPreset.Free : CollisionPreset.Wall
      const tiles = collision === undefined && surface === undefined ? undefined : { spriteIds, collision, surface }
      const walls: TileChange[] = []
      const written = this.store.sheets.setTerrain(spriteSetId, draft.terrain, tiles, (change) => walls.push(change))
      if (!written) return
      this.view.refreshInspectorForSelection()
      this.view.refreshTileCollision()
      for (const change of walls) this._reportWalls(change, walkable ? 'free' : 'wall')
    },
    removeTerrain: (spriteSetId: string, terrainId: string) => {
      this.store.sheets.removeTerrain(spriteSetId, terrainId)
    },
    // Who draws with this sheet: it stays as long as somebody does.
    sheetUsers: (spriteSetId: string): SheetUsers => this.store.sheetUsers(spriteSetId),
    drawOn: (place: PicturePlace | PiecePlace) => this.host.drawOn(place),
    deletePicture: (place: PicturePlace): boolean => {
      const did = deleteDrawing(this.store, place)
      if (did && 'users' in did) presentSheetInUse(this.view, did.name, did.users)
      if (!did || !('offer' in did)) return false
      // As long as there are more drawings the page stays open with them, whichever sheet they are on.
      const left = [...(this.store.resource?.spriteSets.keys() ?? [])].some((id) => isDrawnSheet({ id }))
      if (!left) this.view.leaveSheet(place.spriteSetId)
      this.host.reports.reportDeleted(did.name, did.offer)
      return true
    },
  }
}
