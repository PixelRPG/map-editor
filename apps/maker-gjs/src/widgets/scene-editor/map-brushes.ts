import type { EditorTool, SpriteDataSet, SpriteSetReference, TerrainData, TileStamp } from '@pixelrpg/engine'
import { isPieceStamp, spriteSetCollisionRefs, TERRAIN_PREVIEW_CENTRE, tileNumbers } from '@pixelrpg/engine'
import {
  type BrushPage,
  type Engine,
  GdkSpriteSetResource,
  type GdkSpriteSheet,
  type PickBeside,
  type SceneEditor,
  type SheetStampPick,
  sheetGridOf,
  type TileDescriptor,
} from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import {
  blockBrushKey,
  isPieceKey,
  terrainBrushKey,
  terrainIdOfBrushKey,
  tileBrushKey,
  tileIdOfBrushKey,
} from '../../services/brush-keys.ts'
import { isOwnGrounds } from '../../services/own-ground-ids.ts'
import type { PiecePlace } from '../../services/picture-edits.ts'
import type { LoadedProject } from '../../services/project-loader.ts'
import type { DoorLook } from '../../services/ready-made.ts'
import { type SearchedSet, searchedPictures } from '../../services/starter-names.ts'
import { BrushHand, type GroundBrush } from './brush-hand.ts'
import { type HeldPiece, HeldPieces } from './held-pieces.ts'
import { groundBrush, ownGroundBrushes } from './own-ground-brushes.ts'
import { pictureToPull } from './picture-to-pull.ts'
import { ReadyMadeShelf } from './ready-made-shelf.ts'
import { SheetBlocks } from './sheet-blocks.ts'

/** What the brushes ask the view they are in. */
export interface MapBrushesHost {
  /** It has the strip and the badge. */
  editor(): SceneEditor
  engine(): Engine | null
  project(): LoadedProject | null
  tool(): EditorTool
  /** Whether the open map has the sheet: of another one nothing can be laid. */
  isOnMap(spriteSetId: string): boolean
  /** A zone is painted and no tiles. */
  isZoneArmed(): boolean
  /** Whether the page may show the sheet; `keepPiece` as in {@link MapBrushes.loadTileset}. */
  isWanted(spriteSetId: string, keepPiece: boolean): boolean
  /** Another brush is in the hand: whatever shows it is to be drawn again. */
  brushChanged(): void
  /** The walls of the sheet are others, so the brush may stop elsewhere. */
  wallsChanged(): void
}

/**
 * What there is to paint with on a map: the tiles, grounds and blocks of the
 * sheet on the page, the pieces of a map and the ready-made houses. It puts
 * them into the hand, which is the engine's to keep, and shows that on the
 * page, in the strip and in the badge.
 */
export class MapBrushes {
  private readonly _pieces = new HeldPieces()
  /** The sheet, and the brushes used last with it. */
  readonly hand = new BrushHand(this._pieces)
  readonly readyMade = new ReadyMadeShelf()
  private _ownGrounds: readonly GroundBrush[] = []

  constructor(
    private readonly _page: BrushPage,
    private readonly _host: MapBrushesHost,
  ) {}

  /**
   * Load `spriteSetId` into the Brush page as the sheet being painted
   * from, with the numbers `references`, the sheets of the map, give it: on
   * opening a map, and when somebody taps another of its tilesets.
   *
   * `keepPiece`: another map was opened, and a piece in the hand is there to
   * be laid on it. A tileset that was tapped is what somebody wants to paint with.
   */
  async loadTileset(
    project: LoadedProject,
    spriteSetId: string,
    references: readonly SpriteSetReference[] | undefined,
    keepPiece = false,
  ): Promise<void> {
    try {
      const engineSet = await project.resource.getSpriteSet(spriteSetId)
      if (!engineSet) return
      const gdkSet = await GdkSpriteSetResource.fromEngineResource(engineSet)
      const texture = gdkSet.imageTexture?.texture ?? null
      const layout = gdkSet.data
      if (!gdkSet.spriteSheet || !texture || !layout) return
      const ownGrounds = await ownGroundBrushes(project.resource, spriteSetId)
      if (!this._host.isWanted(spriteSetId, keepPiece)) return
      const tiles = this._sheetToTiles(gdkSet.spriteSheet)
      const grid = sheetGridOf(layout, texture.get_width(), texture.get_height())
      const blocks = new SheetBlocks(grid, tiles, searchedPictures(engineSet).pieces, texture)
      const numbers = tileNumbers(spriteSetId, references)
      this.hand.takeSheet({ projectPath: project.projectPath, spriteSetId, numbers, tiles, blocks })
      this._page.setSheet(texture, grid, spriteSetCollisionRefs(layout.sprites))
      this._page.selectTileset(spriteSetId)
      this._ownGrounds = ownGrounds
      this._loadTerrains(layout.terrains ?? [], layout.spriteWidth)
      this._takeUp(keepPiece)
    } catch (error) {
      console.warn('[MapBrushes] Failed to load sprite set for Brush page:', error)
    }
  }

  /** Take up the brushes last used with the sheet on the page, the newest in the hand. */
  private _takeUp(keepPiece: boolean): void {
    this.hand.takeUp(keepPiece)
    // Opening a map puts no sheet on it, and without its sheet a ground would not be laid.
    const newest = this.hand.recent.find((key) => this._canLay(key)) ?? null
    this._refreshStrip()
    if (newest === null) return
    if (isPieceKey(newest)) {
      this.armPiece(newest)
      return
    }
    const terrainId = terrainIdOfBrushKey(newest)
    if (terrainId != null) this.setTerrain(terrainId)
    else if (!this.armBlock(newest)) this.setTile(tileIdOfBrushKey(newest) ?? 0)
  }

  private _canLay(key: string): boolean {
    const ground = this.hand.terrains.get(terrainIdOfBrushKey(key) ?? '')
    return !ground?.isOwn || this._host.isOnMap(ground.spriteSetId)
  }

  /** The grounds somebody made are others, or look different, and the page is of another sheet. */
  async readOwnGrounds(): Promise<void> {
    const [project, sheetId] = [this._host.project(), this.hand.sheetId]
    if (!project || !sheetId) return
    const own = await ownGroundBrushes(project.resource, sheetId)
    if (sheetId !== this.hand.sheetId || (own.length === 0 && this._ownGrounds.length === 0)) return
    this._ownGrounds = own
    this._showTerrains([...this.hand.terrains.values()].filter(({ isOwn }) => !isOwn))
  }

  /**
   * Re-derive the Brush sheet's wall hatch from `sprites` after a tile's
   * collision was edited (here, in the Library, or by a peer).
   *
   * The hatch must never describe a different tileset than the picture
   * under it, so a set that is not the open one goes to its own.
   */
  refreshTileCollision(spriteSetId: string, sprites: readonly SpriteDataSet[] | undefined): void {
    const walls = spriteSetCollisionRefs(sprites)
    if (spriteSetId !== this.hand.sheetId) {
      this._page.setCollisionBeside(spriteSetId, walls)
      return
    }
    this._page.setCollision(walls)
    this._host.wallsChanged()
  }

  /** What the tiles of a sheet are called was changed; the search goes by it at once. */
  refreshTileWords(spriteSetId: string, sheet: SearchedSet): void {
    this._page.setPictures(spriteSetId, searchedPictures(sheet))
  }

  /**
   * Rebuild the Ground row after the sheet's terrains were defined,
   * edited or removed (in the Library, or by a peer) — same guard as
   * {@link refreshTileCollision}: ignored unless it is the sheet on
   * screen.
   *
   * An armed brush that survived the edit stays armed, so fixing one
   * frame of the terrain you are painting with does not put the pencil
   * down; one that was removed disarms, because there is no longer a
   * chip to ring.
   */
  refreshTerrains(spriteSetId: string, terrains: readonly TerrainData[] | undefined, tilePx: number): void {
    if (spriteSetId === this.hand.sheetId) this._loadTerrains(terrains ?? [], tilePx)
    else if (isOwnGrounds(spriteSetId)) void this.readOwnGrounds()
  }

  private _sheetToTiles(sheet: GdkSpriteSheet): TileDescriptor[] {
    const name = _('Tile %d')
    return sheet.sprites.map((sprite, idx) => ({
      id: idx,
      name: name.replace('%d', String(idx)),
      paintable: sprite.createPaintable(),
    }))
  }

  /**
   * Build the chip row for the sheet just loaded, and drop whatever the
   * previous sheet's brushes were. Resolved here rather than in
   * the widget, which must stay a pure view with no terrain table.
   */
  private _loadTerrains(terrains: readonly TerrainData[], tilePx: number): void {
    const sheet = { spriteSetId: this.hand.sheetId ?? '', tilePx }
    this._showTerrains(terrains.map((one) => groundBrush(one, sheet, (id) => this.hand.tile(id)?.paintable ?? null)))
  }

  private _showTerrains(ofSheet: readonly GroundBrush[]): void {
    const armed = this.terrainId
    this.hand.takeTerrains([...ofSheet, ...this._ownGrounds])
    this._page.setTerrains([...this.hand.terrains.values()], this.terrainId)
    if (armed !== null && !this.hand.terrains.has(armed)) this.setTerrain(null)
  }

  /**
   * Arm the terrain brush `terrainId` of the loaded tileset, or disarm
   * whatever is armed on `null`.
   *
   * Mirrors {@link setTile} exactly, including that there is no
   * short-circuit on the current value: the engine's component is
   * per-scene and a map switch has to be replayed into it. The engine's
   * setter is what enforces the mutual exclusion with the active tile,
   * so this only has to mirror the result into the surfaces — the chip
   * row, the badge and the recent strip.
   */
  setTerrain(terrainId: string | null): boolean {
    const chip = terrainId == null ? null : this.hand.terrains.get(terrainId)
    if (terrainId != null && (!chip || !this.hand.sheetId)) return false
    this._host.engine()?.setActiveTerrain(chip ? { spriteSetId: chip.spriteSetId, terrainId: chip.terrainId } : null)
    this._page.selectTerrain(chip?.id ?? null)
    // The tile the engine just unset must stop looking armed, or the
    // sheet claims a tile the next stroke will not paint.
    if (chip) this._page.selectTile(null)
    if (chip) this.hand.use(terrainBrushKey(chip.id))
    this._host.brushChanged()
    this._refreshStrip()
    return true
  }

  /** The brush for the armed ground as the page calls it, or `null`: read off the engine. */
  get terrainId(): string | null {
    return this.hand.groundOf(this._host.engine()?.excalibur?.getActiveTerrain() ?? null)?.id ?? null
  }

  /**
   * `tileId` here is the 0-based **sprite index** within the active
   * sheet (what the palette emits). The engine consumes **global**
   * tile IDs, see `tileNumbers`.
   *
   * Always re-syncs both surfaces (inspector palette + context chip)
   * so the user can change selection from either entry point and see
   * it reflected in the other. Also pushes the tile's paintable into
   * the chip so the swatch is a live preview instead of a static icon.
   */
  setTile(tileId: number): void {
    // Engine write first: the chip below reads the value back, and this is
    // the only place it is stored.
    //
    // Never short-circuit on the current value. `ActiveTileComponent` is
    // per-scene, so on a map switch (or re-entry after
    // `EngineController.dispose`) the new scene's session state starts
    // empty and the replay has to reach it, or the engine has no active
    // tile until the user picks a swatch by hand.
    this._host.engine()?.setActiveTile(this.hand.toMap(tileId))
    // The badge mirrors what the current tool consumes — under the Object
    // tool it keeps showing the armed object; tile state still updates.
    this._host.brushChanged()
    // Mirror selection back into every surface that shows it, wherever
    // the change came from: the inspector palette, the brush page, and
    // the phone bar's recent strip.
    this._page.selectTile(tileId)
    // The engine's setter just disarmed any terrain brush (§6.2); the
    // chip row has to say so, or a checked chip claims a stroke it no
    // longer gets.
    this._page.selectTerrain(null)
    this.hand.use(tileBrushKey(tileId))
    this._refreshStrip()
  }

  /**
   * Push a tile id given in **global** form (the engine's
   * `ActiveTileComponent.spriteId` shape)
   * into the editor's active-tile state, syncing palette + context
   * chip in the process.
   *
   * Used by the eyedropper: the engine emits `TILE_PICKED` carrying
   * the global id, and the host funnels it back through the
   * existing local-id flow ({@link setTile}) so there is exactly
   * one place that drives the palette highlight + chip preview +
   * engine write.
   *
   * Returns `true` when the global id mapped to a tile in the
   * currently-loaded sheet; `false` otherwise (cross-sheet picking
   * would need a sheet-switch step first — out of scope for the
   * first iteration).
   */
  selectTileByGlobalId(globalTileId: number): boolean {
    const localId = this.hand.toSheet(globalTileId)
    if (!this.hand.tile(localId)) return false
    this.setTile(localId)
    return true
  }

  /**
   * Widen the brush from the tile {@link setTile} just armed to the
   * whole block the user dragged on the sheet.
   *
   * Runs right after it, never instead of it: the strip then holds the
   * whole block in the place of its first tile, also where that was used alone.
   */
  setStamp({ span, indices }: SheetStampPick): void {
    this.armBlock(blockBrushKey(span), tileBrushKey(indices[0]))
  }

  /** Take a picture of the loaded sheet in the hand, whole. Nothing happens while another sheet is loaded. */
  holdPicture({ spriteSetId, spriteIds, columns }: PiecePlace): void {
    const sheet = this._host.project()?.resource.spriteSets.get(spriteSetId)?.data
    if (!sheet || this.hand.sheetId !== spriteSetId) return
    const [first] = spriteIds
    const [col, row, rows] = [first % sheet.columns, Math.floor(first / sheet.columns), spriteIds.length / columns]
    this._hold({ span: { col, row, columns, rows }, indices: [...spriteIds] })
  }

  /** Somebody tapped a picture on another sheet that is on the page: that one is painted with now. */
  async takeBeside(
    project: LoadedProject,
    references: readonly SpriteSetReference[] | undefined,
    { spriteSetId, ...pick }: PickBeside,
  ): Promise<void> {
    await this.loadTileset(project, spriteSetId, references)
    if (this.hand.sheetId === spriteSetId) this._hold(pick)
  }

  private _hold(pick: SheetStampPick): void {
    this.setTile(pick.indices[0])
    if (pick.indices.length > 1) this.setStamp(pick)
  }

  /** Take the block of `key` in the hand; `false` when it is none of the loaded sheet. */
  armBlock(key: string, instead?: string): boolean {
    const span = this.hand.spanOf(key)
    const stamp = this.hand.stampOf(key)
    if (!span || !stamp) return false
    this._host.engine()?.setActiveStamp(stamp)
    this._page.selectStamp(span)
    this._page.selectTerrain(null)
    this.hand.use(key, instead)
    this._host.brushChanged()
    this._refreshStrip()
    return true
  }

  /** The armed block of the loaded sheet as the strip knows it, or `null`. */
  private get _armedBlockKey(): string | null {
    const stamp = this._host.engine()?.excalibur?.getActiveStamp()
    if (!stamp || isPieceStamp(stamp)) return null
    return this.hand.blockKeyOf(stamp)
  }

  /** Make a piece somebody drew a frame around the brush, as {@link selectTileByGlobalId} does with one tile. */
  adoptPiece(stamp: TileStamp, { instead, name }: { instead?: TileStamp; name?: string } = {}): void {
    const old = this._pieces.keyOf(instead)
    if (old) this.hand.forget(old)
    const key = this._pieces.keyOf(stamp) ?? this._pieces.add(stamp, name)
    this.armPiece(key)
    this._pieces.keep(this.hand.recent)
    const resource = this._host.project()?.resource
    if (!resource) return
    void this._pieces.draw(key, resource).then((drawn) => {
      if (!drawn) return
      this._refreshStrip()
      this._host.brushChanged()
    })
  }

  /** The picture of several tiles in the hand that can be pulled larger, or is already; `null` with any other brush. */
  get pictureToPull(): PiecePlace | null {
    const key = this._armedBlockKey
    const block = key ? this.hand.spanOf(key) : null
    const sheet = this.hand.sheetId
    return pictureToPull(
      this._host.project()?.resource.spriteSets,
      this.pieceToLay?.stamp,
      sheet && block && { sheet, block },
    )
  }

  /** What the shelf calls a building of a sheet, `null` while it is not offered. */
  readyMadeId(spriteSetId: string, building: string): string | null {
    return this.readyMade.idOf(spriteSetId, building)
  }

  /** Take a ready-made house into the hand; `doorOf` says which thing is its door. Answers what was taken, `null` where none is called so. */
  takeReadyMade(id: string, doorOf: (look: DoorLook) => string | null): TileStamp | null {
    const taken = this.readyMade.take(id, doorOf)
    if (!taken) return null
    this.adoptPiece(taken.stamp, { name: taken.name })
    return taken.stamp
  }

  /** The colour of the building in the hand that changes as a whole, counted as its sheet does; 0 for any other. */
  get colourInHand(): number {
    const parts = this.readyMade.held(this.pieceToLay?.stamp)?.parts ?? []
    return parts.length === 1 ? parts[0].chosen : 0
  }

  /** Give all of the building in the hand the colour `look`. */
  colourWhole(look: number): void {
    const parts = this.readyMade.held(this.pieceToLay?.stamp)?.parts ?? []
    if (parts.length === 1) this.colourBuilding(parts[0].id, look)
  }

  /** Give a part of the building in the hand another colour. */
  colourBuilding(part: string, colour: number): void {
    const stamp = this._host.engine()?.excalibur?.getActiveStamp()
    const next = stamp && this.readyMade.recoloured(stamp, part, colour)
    if (next) this.adoptPiece(next.stamp, { instead: stamp, name: next.name })
  }

  armPiece(key: string): void {
    const held = this._pieces.get(key)
    if (!held) return
    this._host.engine()?.setActiveStamp(held.stamp)
    // It is no block of the sheet on the page.
    this._page.selectStamp(null)
    this._page.selectTerrain(null)
    this.hand.use(key)
    this._host.brushChanged()
    this._refreshStrip()
  }

  /** The armed piece as the strip knows it, or `null`. */
  private get _armedPieceKey(): string | null {
    return this._pieces.keyOf(this._host.engine()?.excalibur?.getActiveStamp())
  }

  /** The piece the next stroke lays, `null` with a tool that lays one tile. */
  get pieceToLay(): HeldPiece | null {
    const key = this._host.tool() === 'pencil' ? this._armedPieceKey : null
    return key === null ? null : (this._pieces.get(key) ?? null)
  }

  /** Show the last brushes in the phone bar's strip. */
  private _refreshStrip(): void {
    this._host.editor().recentTiles.setBrushes(this.hand.strip())
    this._host.editor().recentTiles.setActive(this.brushKey)
  }

  /** What the strip rings: the armed piece or terrain if there is one, else the active tile. */
  get brushKey(): string | null {
    if (this._host.isZoneArmed()) return null
    const piece = this._armedPieceKey
    if (piece !== null) return piece
    const block = this._armedBlockKey
    if (block !== null) return block
    const terrainId = this.terrainId
    if (terrainId != null) return terrainBrushKey(terrainId)
    const index = this._tileIndex
    return index == null ? null : tileBrushKey(index)
  }

  /**
   * The active tile as a **local** sheet index, resolved from the engine's
   * per-scene `ActiveTileComponent` (which stores the global id). `null`
   * when no engine is up or the scene has no active tile — the same
   * condition under which {@link setTile}'s write is dropped, so
   * the two never disagree.
   */
  private get _tileIndex(): number | null {
    const globalTileId = this._host.engine()?.excalibur?.getActiveTile()
    return globalTileId == null ? null : this.hand.toSheet(globalTileId)
  }

  /** Show the brush in the badge, and what the page has to say of it. */
  showInBadge(): void {
    const piece = this.pieceToLay
    this._page.setBuilding(this.readyMade.held(piece?.stamp))
    this._page.setCanPull(this.pictureToPull !== null)
    if (piece) {
      this._host.editor().brushBadge.tilePaintable = piece.picture
      this._host.editor().recentTiles.setActive(this.brushKey)
      return
    }
    // A terrain brush shows its centre piece — the tile a stroke lays
    // where it is surrounded by itself, which is the one a person
    // recognises as "the grass".
    const terrainId = this.terrainId
    const chip = terrainId == null ? null : this.hand.terrains.get(terrainId)
    if (chip) {
      this._host.editor().brushBadge.tilePaintable = chip.tiles[TERRAIN_PREVIEW_CENTRE] ?? null
      this._host.editor().recentTiles.setActive(this.brushKey)
      return
    }
    const block = this._armedBlockKey
    if (block !== null) {
      this._host.editor().brushBadge.tilePaintable = this.hand.pictureOf(block) ?? null
      this._host.editor().recentTiles.setActive(block)
      return
    }
    const index = this._tileIndex
    const tile = this.hand.tile(index)
    this._host.editor().brushBadge.tilePaintable = tile?.paintable ?? null
    this._host.editor().recentTiles.setActive(this.brushKey)
  }
}
