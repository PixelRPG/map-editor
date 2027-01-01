import {
  isPlainFilename,
  movementOf,
  type tileOfMoves,
  withMoves,
  withoutPixels,
  type ColliderShape,
  receivedFile,
  CollisionPreset,
  type GameProjectResource,
  type SpriteSetUpdateOp,
  type PictureMovement,
  type PictureTurn,
  type SpriteSetData,
  type SheetPiece,
  type SheetPoints,
  type TerrainData,
  writableCollisionPreset,
  base64ToBytes,
  bytesToBase64,
  editedPoints,
  freePictureIds,
  grownSheet,
  pngSize,
  sameJsonValue,
  withoutUnusedPictures,
} from '@pixelrpg/engine'
import type { NewPicture } from '@pixelrpg/gjs'
import { broadcastSpriteSetMoves, broadcastSpriteSetUpdate, type ProjectOpSender } from './project-store-broadcast.ts'
import type { ProjectStoreEvents } from './project-store-events.ts'
import { type ProjectStoreIo, type SpriteSetPaths, writeSpriteSetDescriptor } from './project-store-persistence.ts'
import {
  draftSpriteSetData,
  type TerrainTileWrite,
  writeTileBridge,
  writeTileCollision,
  writeTerrainTiles,
  writeTileShapes,
  writeTileSurface,
} from './project-store-sprite-sets.ts'
import type { StepEdits } from './step-edits.ts'
import { blocksOtherwise, changedFacts, isAsLeft, takeBack, type TileChange } from './tile-change.ts'
import type { TypedEmitter } from './typed-emitter.ts'
import type { UndoOffer } from './undo-toasts.ts'

/** What {@link SheetEdits} needs of the open project. */
export interface SheetEditsHost {
  io(): ProjectStoreIo
  resource(): GameProjectResource | null
  /** Where the files of a sheet lie, `null` for an id that is no plain name. */
  paths(id: string): SpriteSetPaths | null
  /** The way out to the friends, `null` without a session. */
  out(): ProjectOpSender | null
  /** Which numbers new pictures get here; `null` alone. */
  pictureTurn(): PictureTurn | null
  /** These places of a sheet have new pictures. */
  replaced(id: string, pictures: readonly number[]): void
  settled: StepEdits['settled']
}

/** Where the picture of a sheet is kept. */
export interface PictureFile {
  read(): Uint8Array | null
  write(bytes: Uint8Array): boolean
}

/**
 * Every edit of a sheet that is there: its descriptor (`spritesets/<id>.json`:
 * name, animations, tiles, ground brushes) and the picture that goes with it.
 *
 * It keeps the two in step on disk. The picture is written before the
 * descriptor that names its cells, and put back when that one is refused; a
 * descriptor is written first and only then the live one. So an edit that is
 * rejected or cannot be written persists nothing, broadcasts nothing and
 * emits nothing: a descriptor we could not save would put peers and disk
 * permanently out of step, and this is reachable from an inbound peer chunk,
 * not just from local UI.
 *
 * Every descriptor write path goes through {@link _commitSpriteSet}, and the
 * table in `project-store.spec.ts` guards that family: extend it with the path.
 * Which sheets the project has is the store's business.
 */
export class SheetEdits {
  constructor(
    private readonly host: SheetEditsHost,
    private readonly _events: Pick<TypedEmitter<ProjectStoreEvents>, 'emit'>,
  ) {}

  /** The last change made here of each tile, by sheet and number. A friend's is not among them. */
  private readonly _lastChange = new Map<string, object>()

  private get io(): ProjectStoreIo {
    return this.host.io()
  }

  private get resource(): GameProjectResource | null {
    return this.host.resource()
  }

  private get _out(): ProjectOpSender | null {
    return this.host.out()
  }

  /**
   * Rename a sprite set's display name (the `name` in its
   * `spritesets/<id>.json`). Works for both a character sheet and a
   * world tileset — the single owner of the file write + collab
   * broadcast. Persists, broadcasts a descriptor update so peers rename
   * too, and notifies so every view re-hydrates. No-op on a blank name,
   * an unchanged name, an unknown id, or a failed write.
   */
  renameSpriteSet(id: string, name: string): void {
    const trimmed = name.trim()
    if (!trimmed) return
    const renamed = this._editSpriteSet(id, (current) =>
      current.name === trimmed ? null : { ...current, name: trimmed },
    )
    if (!renamed) return
    this._events.emit('sprite-sets-changed', { spriteSetId: id })
  }

  /**
   * Apply a closure to a DRAFT of a sprite set's descriptor data, then
   * persist the descriptor JSON + broadcast
   * `__project/spriteset.update` so peers pick the change up. The
   * one write+broadcast path for descriptor content edits (animations).
   * Deliberately does NOT emit `sprite-sets-changed` — the initiating
   * lens refreshes itself; the set LIST didn't change.
   *
   * `mutator` receives a detached copy and returns `false` to REJECT the
   * edit. A rejected edit persists nothing and broadcasts nothing — a
   * local no-op must never ship a full-sheet upsert that clobbers a
   * peer's concurrent edit with stale data. Returns whether the
   * descriptor actually changed (`false` for an unknown id, a rejected
   * mutation, or a failed write).
   */
  // biome-ignore lint/suspicious/noConfusingVoidType: the everyday mutator is a void-returning block (`(d) => { d.name = x }`), which `boolean | undefined` would reject; only an explicit `false` means "rejected"
  mutateSpriteSetData(spriteSetId: string, mutator: (data: SpriteSetData) => boolean | void): boolean {
    return this._editSpriteSet(spriteSetId, (current) => {
      const draft = draftSpriteSetData(current)
      return mutator(draft) === false ? null : draft
    })
  }

  /** Say how tall the pictures of a sheet stand in the game, in map pixels. */
  setWorldHeight(spriteSetId: string, worldHeight: number): boolean {
    const changed = this.mutateSpriteSetData(spriteSetId, (data) => {
      if (data.worldHeight === worldHeight) return false
      data.worldHeight = worldHeight
    })
    if (changed) this._events.emit('sprite-sets-changed', { spriteSetId })
    return changed
  }

  /** What a sheet says of a picture that gets larger as one pulls it. */
  setBuilding(spriteSetId: string, edit: (data: SpriteSetData) => boolean | void): boolean {
    const changed = this.mutateSpriteSetData(spriteSetId, edit)
    if (changed) this._events.emit('sprite-sets-changed', { spriteSetId })
    return changed
  }

  /** Say how pictures of a sheet move by themselves, by their number; `undefined` for one that stands still. */
  setMovement(spriteSetId: string, moves: ReadonlyMap<number, PictureMovement | undefined>): boolean {
    // Which tiles are one picture is borrowed as well, and the first of them speaks for all.
    this.keepBorrowed(spriteSetId)
    const before = this.resource?.spriteSets.get(spriteSetId)?.data
    const others = (before?.sprites ?? []).filter(
      ({ id, moves: now }) => moves.has(id) && !sameJsonValue(withoutPixels(now), withoutPixels(moves.get(id))),
    )
    const wanted = new Map(others.map(({ id }) => [id, moves.get(id)]))
    if (others.length === 0 || !this._commitSpriteSet(spriteSetId, (data) => withMoves(data, wanted))) return false
    const now = this.resource?.spriteSets.get(spriteSetId)?.data
    for (const { id, moves: was } of others) {
      broadcastSpriteSetMoves(this._out, { spriteSetId, spriteId: id }, was, movementOf(now, id))
    }
    this._events.emit('sprite-sets-changed', { spriteSetId })
    return true
  }

  /** The same from a friend. */
  putTheirMoves({ spriteSetId, spriteId }: ReturnType<typeof tileOfMoves>, moves: PictureMovement | null): boolean {
    if (!this._commitSpriteSet(spriteSetId, (data) => withMoves(data, new Map([[spriteId, moves]])))) return false
    this._events.emit('sprite-sets-changed', { spriteSetId })
    return true
  }

  /** Somebody drew on a step of a picture, here or at a friend's: `data` is the sheet with it. */
  putStep(spriteSetId: string, data: SpriteSetData): boolean {
    if (!this._commitSpriteSet(spriteSetId, () => data, true)) return false
    this._events.emit('picture-changed', { spriteSetId })
    return true
  }

  /** What of the hand and the head of a figure somebody put right, from `from` to `to`; what a friend did since stays. */
  changePoints(spriteSetId: string, from: SheetPoints | undefined, to: SheetPoints | undefined): boolean {
    const changed = this.mutateSpriteSetData(spriteSetId, (data) => {
      const points = editedPoints(data.points, from, to)
      if (sameJsonValue(points, data.points)) return false
      if (points) data.points = points
      else delete data.points
    })
    if (changed) this._events.emit('sprite-sets-changed', { spriteSetId })
    return changed
  }

  /**
   * Define a terrain brush on a sprite set, or replace the one that
   * already carries `terrain.id` (TERRAIN.md §5) — persist, broadcast
   * and `terrains-changed`.
   *
   * Replace-by-id rather than add-or-fail, because the definition
   * dialog reopens on an existing brush to fix a frame: the second save
   * is the same brush, not a second one.
   *
   * Rejected (`false`, nothing written) when the id is unusable or the
   * table is empty. An empty table is the case worth naming: it would
   * put a chip on the Ground row that paints nothing at all, and the
   * only way to find out would be to try it.
   *
   * `tiles` is what saving the brush says about its tiles (walkable, and
   * "What is it?"). It goes into the same write, so one Save costs one
   * persist and peers get one update with the brush and its tiles.
   * `onWalls` hears which tiles block in another way now, with the way back
   * for these alone: the brush stays, and what its tiles are.
   */
  setTerrain(
    spriteSetId: string,
    terrain: TerrainData,
    tiles?: TerrainTileWrite,
    onWalls?: (change: TileChange) => void,
  ): boolean {
    const id = terrain.id?.trim()
    if (!id || Object.keys(terrain.tiles ?? {}).length === 0) return false
    const written: TerrainData = { ...terrain, id }
    let changed = false
    const save = () => {
      changed = this.mutateSpriteSetData(spriteSetId, (data) => {
        const terrains = data.terrains ?? []
        const at = terrains.findIndex((existing) => existing.id === id)
        data.terrains = at < 0 ? [...terrains, written] : terrains.map((existing, i) => (i === at ? written : existing))
        if (tiles) writeTerrainTiles(data, tiles)
      })
    }
    const walls = this._withWayBack(spriteSetId, tiles?.spriteIds ?? [], save, ({ key }) => key !== 'surface')
    if (!changed) return false
    this._events.emit('terrains-changed', { spriteSetId })
    if (tiles) this._events.emit('tile-properties-changed', { spriteSetId })
    if (walls) onWalls?.(walls)
    return true
  }

  /**
   * Drop a terrain brush from a sprite set — `false` when the set has no
   * such brush, so a double-confirm writes the descriptor once.
   *
   * The maps keep their pictures: a cell "is Path" because of the sprite
   * sitting in it (§3.2), so removing the brush removes the way to paint
   * more of it, never the painted tiles. The last brush takes `terrains`
   * with it rather than leaving `[]`, which keeps a sheet that has none
   * indistinguishable from one that never had any.
   */
  removeTerrain(spriteSetId: string, terrainId: string): boolean {
    const changed = this.mutateSpriteSetData(spriteSetId, (data) => {
      const terrains = data.terrains ?? []
      const kept = terrains.filter((existing) => existing.id !== terrainId)
      if (kept.length === terrains.length) return false
      if (kept.length === 0) data.terrains = undefined
      else data.terrains = kept
    })
    if (!changed) return false
    this._events.emit('terrains-changed', { spriteSetId })
    return true
  }

  /**
   * Set a tile's collision from a pictogram preset — the sprite-set
   * `solid` flag plus the preset's shapes (persist + broadcast + notify
   * collision).
   *
   * An unknown preset name and `custom` are both ignored: a hand-made
   * shape is edited in the shape editor, and no picture may silently
   * replace it. The shapes are sized from the sheet's own grid, so a
   * half-tile box is 8 px on a 16 px sheet and 16 px on a 32 px one.
   */
  setTileCollision(spriteSetId: string, spriteId: number, preset: string): TileChange | null {
    return this.setTileCollisions(spriteSetId, [spriteId], preset)
  }

  /**
   * Set the same preset on MANY tiles at once — the Wall brush's write
   * (REDESIGN.md § 6.4), where a single drag can cross a hundred tiles
   * of a 1024-tile set.
   *
   * One descriptor write, one broadcast and one `tile-properties-changed`
   * for the whole stroke: per-tile calls would re-serialise the sprite
   * set once per tile and hand peers a hundred chunks for one gesture.
   */
  setTileCollisions(spriteSetId: string, spriteIds: readonly number[], preset: string): TileChange | null {
    const chosen = writableCollisionPreset(preset)
    if (!chosen || spriteIds.length === 0) return null
    return this.changeTiles(spriteSetId, spriteIds, (def, data) => {
      writeTileCollision(def, chosen, data.spriteWidth, data.spriteHeight)
    })
  }

  /**
   * Replace a tile's hand-drawn collision shapes — what the Full-view
   * shape editor saves (REDESIGN.md § 6.4).
   *
   * Unlike {@link setTileCollisions} there is no preset to validate
   * against: the shapes come from the editor's own draft, already
   * snapped to the tile grid.
   */
  setTileShapes(spriteSetId: string, spriteId: number, shapes: readonly ColliderShape[]): TileChange | null {
    return this.changeTiles(spriteSetId, [spriteId], (def) => writeTileShapes(def, shapes))
  }

  /** Set / clear a tile's surface kind (`tileProperties.surface`) on a sprite-set descriptor. */
  setTileSurface(spriteSetId: string, spriteId: number, surface: string | null): void {
    this._mutateSpriteTiles(spriteSetId, [spriteId], (def) => writeTileSurface(def, surface))
  }

  /**
   * Say what tiles are: the `tags` the search finds each of them by. `null`
   * when nothing changed. The Undo takes back these tags and nothing else.
   */
  setTileTags(spriteSetId: string, tags: ReadonlyMap<number, readonly string[]>): UndoOffer | null {
    const resource = this.resource
    const read = () => {
      const sprites = resource?.spriteSets.get(spriteSetId)?.data?.sprites ?? []
      return new Map(sprites.filter(({ id }) => tags.has(id)).map((sprite) => [sprite.id, sprite.tags]))
    }
    const before = read()
    // Taken back when the picture is another one, a word that was borrowed would be gone.
    const borrowed = new Map(this._withBorrowed(spriteSetId)?.sprites.map((sprite) => [sprite.id, sprite.tags]))
    const write = (next: ReadonlyMap<number, readonly string[] | undefined>) =>
      this._mutateSpriteTiles(spriteSetId, [...next.keys()], (def) => {
        const given = next.get(def.id)
        if (given) def.tags = [...given]
        else delete def.tags
      })
    if ([...before].every(([id, own]) => JSON.stringify(own ?? []) === JSON.stringify(tags.get(id)))) return null
    write(tags)
    return {
      left: () => this.resource === resource && JSON.stringify([...read()]),
      undo: () => write(new Map([...before].map(([id, own]) => [id, own ?? borrowed.get(id)]))),
    }
  }

  /** Make tiles bridges, or no bridges any more. `null` when nothing changed. */
  setTileBridges(spriteSetId: string, spriteIds: readonly number[], on: boolean): TileChange | null {
    return this.changeTiles(spriteSetId, spriteIds, (def) => writeTileBridge(def, on))
  }

  /**
   * Change what tiles block or carry: one step with one Undo. `null` when
   * nothing changed. The Undo takes the change back where a tile still reads as
   * it was left, and says which ones a friend has changed since. It is gone once
   * every tile was changed again here: then the newer change has an Undo.
   */
  changeTiles(
    spriteSetId: string,
    spriteIds: readonly number[],
    change: (def: SpriteSetData['sprites'][number], data: SpriteSetData) => void,
  ): TileChange | null {
    return this._withWayBack(spriteSetId, spriteIds, () => this._mutateSpriteTiles(spriteSetId, spriteIds, change))
  }

  /** What `write` made of the tiles, as far as it `counts`. */
  private _withWayBack(
    spriteSetId: string,
    spriteIds: readonly number[],
    write: () => void,
    counts: (fact: ReturnType<typeof changedFacts>[number]) => boolean = () => true,
  ): TileChange | null {
    const resource = this.resource
    const tiles = () =>
      new Map((resource?.spriteSets.get(spriteSetId)?.data?.sprites ?? []).map((def) => [def.id, def]))
    const before = tiles()
    write()
    const after = tiles()
    const changed = [...new Set(spriteIds)].flatMap((id) => {
      const [old, now] = [before.get(id), after.get(id)]
      const facts = old && now ? changedFacts(old, now).filter(counts) : []
      return old && now && facts.length > 0
        ? [{ id, key: `${spriteSetId}/${id}`, facts, isMet: blocksOtherwise(old, now) }]
        : []
    })
    if (changed.length === 0) return null

    const mine = {}
    const earlier = new Map(changed.map(({ key }) => [key, this._lastChange.get(key)]))
    for (const { key } of changed) this._lastChange.set(key, mine)
    const newest = () => changed.filter(({ id, key }) => this._lastChange.get(key) === mine && tiles().has(id))
    return {
      count: changed.filter(({ isMet }) => isMet).length,
      left: () => this.resource === resource && newest().length > 0,
      undo: () => {
        const now = tiles()
        const own = newest()
        const back = new Map(own.filter(({ id, facts }) => isAsLeft(now.get(id)!, facts)).map((one) => [one.id, one]))
        for (const { key } of own) {
          const older = earlier.get(key)
          if (older) this._lastChange.set(key, older)
          else this._lastChange.delete(key)
        }
        if (back.size > 0)
          this._mutateSpriteTiles(spriteSetId, [...back.keys()], (def) => takeBack(def, back.get(def.id)!.facts))
        const kept = own.length - back.size
        if (kept > 0) this._events.emit('notice', { kind: 'tiles-kept', count: kept, isAll: back.size === 0 })
      },
    }
  }

  /**
   * Say which tiles of a sheet are one picture. `walls` are tiles that stop the
   * hero from now on, like the trunk of a tree: one step with one Undo, which
   * takes back just that. `change` gets `undefined` from a sheet nobody was asked
   * about yet. `null` when nothing changed.
   */
  changePieces(
    spriteSetId: string,
    change: (pieces: readonly SheetPiece[] | undefined) => readonly SheetPiece[],
    walls: readonly number[] = [],
  ): UndoOffer | null {
    const resource = this.resource
    const sheet = () => resource?.spriteSets.get(spriteSetId)?.data
    const isWall = new Set(walls)
    const read = () => {
      const { pieces, sprites = [] } = sheet() ?? {}
      const blocking = sprites.filter(({ id }) => isWall.has(id))
      return { pieces, tiles: blocking.map(({ id, solid, colliders }) => ({ id, solid, colliders })) }
    }
    const before = read()
    // As with words: they are not there to be borrowed again once the picture is another one.
    const pieces = this._withBorrowed(spriteSetId)?.pieces
    const state = () => JSON.stringify(read())
    const was = state()
    const write = (edit: (draft: SpriteSetData) => void) => {
      if (this.mutateSpriteSetData(spriteSetId, edit)) this._events.emit('tile-properties-changed', { spriteSetId })
    }
    const next = change(before.pieces)
    if (walls.length === 0 && JSON.stringify(next) === JSON.stringify(before.pieces)) return null
    write((draft) => {
      draft.pieces = [...next]
      for (const def of draft.sprites) {
        if (isWall.has(def.id)) writeTileCollision(def, CollisionPreset.Wall, draft.spriteWidth, draft.spriteHeight)
      }
    })
    if (state() === was) return null
    return {
      left: () => this.resource === resource && state(),
      undo: () =>
        write((draft) => {
          draft.pieces = pieces && [...pieces]
          for (const { id, ...own } of before.tiles)
            Object.assign(draft.sprites.find((def) => def.id === id) ?? {}, own)
        }),
    }
  }

  /**
   * Apply a closure to each named sprite definition in a sprite set, then
   * persist the descriptor JSON, broadcast the descriptor update, and
   * emit `tile-properties-changed` so live engine collision refreshes
   * (when a scene is open). One write+broadcast path for every
   * tile-property editor. Unknown sprite ids are skipped; the whole call
   * is a no-op for an unknown set, an empty id list or a failed write.
   */
  private _mutateSpriteTiles(
    spriteSetId: string,
    spriteIds: readonly number[],
    mutator: (def: SpriteSetData['sprites'][number], data: SpriteSetData) => void,
  ): void {
    const changed = this._editSpriteSet(spriteSetId, (current) => {
      const draft = draftSpriteSetData(current)
      const wanted = new Set(spriteIds)
      const targets = draft.sprites.filter((s) => wanted.has(s.id))
      if (targets.length === 0) return null
      for (const def of targets) mutator(def, draft)
      return draft
    })
    if (!changed) return
    this._events.emit('tile-properties-changed', { spriteSetId })
  }

  /**
   * A game made before the starter's sheet had words and pictures of several
   * tiles borrows them, but only as long as its picture is the starter's
   * ({@link ProjectStoreIo.searchedPictures}). Before that picture becomes
   * another one, the game gets them for its own. It is no part of an Undo: what
   * a tile is stays true whatever is drawn on it.
   */
  keepBorrowed(spriteSetId: string): void {
    this._editSpriteSet(spriteSetId, (current) => {
      const own = this._withBorrowed(spriteSetId)
      return own && own !== current ? draftSpriteSetData(own) : null
    })
  }

  /**
   * The sheet with what it borrows from the starter, itself where that is
   * nothing. The crown of a borrowed tree is not above the hero: the engine goes
   * by the file, and in an older map it would be a wall no more.
   */
  private _withBorrowed(spriteSetId: string): SpriteSetData | null {
    const [data, paths] = [this.resource?.spriteSets.get(spriteSetId)?.data, this.host.paths(spriteSetId)]
    if (!data || !paths) return null
    const own = this.io.searchedPictures({ data, path: paths.descriptor })
    if (data.pieces || !own.pieces) return own
    return { ...own, pieces: own.pieces.map(({ above: _, ...block }) => block) }
  }

  /**
   * Put more pictures on a sheet, with the edit that shows them: one step for
   * who does it, and one op for the friend. `edit` gets the numbers they have
   * now by those they came with; `at` says which where they have to be side by
   * side. Answers these numbers, `null` when nothing was stored.
   */
  async addPictures(
    spriteSetId: string,
    pictures: readonly NewPicture[],
    edit: (draft: SpriteSetData, ids: ReadonlyMap<number, number>) => boolean | void,
    at?: readonly number[],
  ): Promise<readonly number[] | null> {
    const before = this.resource?.spriteSets.get(spriteSetId)?.data
    const own = this._withBorrowed(spriteSetId)
    if (!before || !own) return null
    const ids = at ?? this.freeIds(spriteSetId, pictures.length)
    const width = Math.max(...pictures.map(({ png }) => pngSize(png)?.width ?? 0))
    const next = draftSpriteSetData(grownSheet(own, ids, width))
    if (edit(next, new Map(pictures.map(({ id }, i) => [id, ids[i]]))) === false) return null
    const added = pictures.map(({ png }, i) => ({ id: ids[i], png }))
    const oldPicture = this._regrow(spriteSetId, before, next, added)
    if (!oldPicture) {
      this._events.emit('notice', { kind: 'image-copy-failed' })
      return null
    }
    if (!this._commitSpriteSet(spriteSetId, () => next)) {
      this.putPictureBack(spriteSetId, oldPicture)
      return null
    }
    const sent = added.map(({ id, png }) => ({ id, imageBase64: bytesToBase64(png) }))
    broadcastSpriteSetUpdate(this._out, spriteSetId, { data: next, before, pictures: sent })
    await this.reloadPictures(spriteSetId)
    return ids
  }

  /** The numbers the next pictures of a sheet get here, none that a friend may take in the same moment. */
  freeIds(spriteSetId: string, count: number): readonly number[] {
    const sheet = this.resource?.spriteSets.get(spriteSetId)?.data
    return sheet ? freePictureIds(sheet, count, this.pictureTurn, this.unnamedIn(spriteSetId)) : []
  }

  /** The places of a sheet that have something drawn in them and no number: nothing new may go there. */
  unnamedIn(spriteSetId: string): ReadonlySet<number> {
    const sheet = this.resource?.spriteSets.get(spriteSetId)?.data
    const image = this.pictureFile(spriteSetId)?.read()
    return sheet && image ? this.io.unnamedPictures(image, sheet) : new Set()
  }

  /** Whose pictures these are among several people, `null` alone. */
  get pictureTurn(): PictureTurn | null {
    return this.host.pictureTurn()
  }

  /**
   * Take the pictures `ids` off a sheet again, with the edit after which nothing
   * shows them; those an animation still shows stay. Their places are cleared for
   * the next ones. Answers whether anything was stored.
   */
  takeOutPictures(
    spriteSetId: string,
    ids: readonly number[],
    edit: (draft: SpriteSetData) => boolean | void,
  ): boolean {
    const before = this.resource?.spriteSets.get(spriteSetId)?.data
    const own = this._withBorrowed(spriteSetId)
    if (!before || !own) return false
    const draft = draftSpriteSetData(own)
    if (edit(draft) === false) return false
    const next = withoutUnusedPictures(draft, ids)
    const cleared = clearedPlaces(before, next)
    const oldPicture = cleared.length > 0 ? this._regrow(spriteSetId, before, next, cleared) : null
    if (!this._commitSpriteSet(spriteSetId, () => next)) {
      if (oldPicture) this.putPictureBack(spriteSetId, oldPicture)
      return false
    }
    broadcastSpriteSetUpdate(this._out, spriteSetId, { data: next, before })
    void this.reloadPictures(spriteSetId)
    return true
  }

  /**
   * Put the pictures a peer added into our picture of the sheet, before the
   * descriptor names them, and clear the places of those that are gone. Answers what the picture was when it is another one now.
   * `file`: where that picture is, if the sheet is deleted and only remembered.
   */
  takeTheirPictures(
    // The project's name for the sheet: the one in its file can be another.
    { data: { id }, pictures = [] }: Pick<SpriteSetUpdateOp['payload'], 'data' | 'pictures'>,
    now: unknown,
    next: unknown,
    file?: PictureFile,
  ): Uint8Array | null {
    const [from, to] = [now, next] as [SpriteSetData | undefined, SpriteSetData]
    if (!from) return null
    const isSameGrid = from.rows === to.rows && from.spriteWidth === to.spriteWidth
    const cleared = clearedPlaces(from, to)
    if (pictures.length === 0 && cleared.length === 0 && isSameGrid) return null
    const places = new Set(to.sprites.map(({ id }) => id))
    const added = pictures.flatMap((picture) => {
      const png = places.has(picture.id) ? receivedFile('picture.png', 'picture', picture.imageBase64) : null
      return png ? [{ id: picture.id, png }] : []
    })
    const old = this._regrow(id, from, to, [...added, ...cleared], file)
    if (!old || added.length < pictures.length) {
      this._events.emit('notice', { kind: 'files-left-out', names: [from.name || id] })
    }
    // One that cannot be read must not shift the others: the cells may be wider now.
    return old ?? this._regrow(id, from, to, cleared, file)
  }

  /** Write the picture of a sheet anew, for the cells of `to` and with `pictures` in it. Answers what it was, `null` when nothing was written. */
  private _regrow(
    id: string,
    from: SpriteSetData,
    to: SpriteSetData,
    pictures: readonly NewPicture[],
    file = this.pictureFile(id),
  ): Uint8Array | null {
    const image = file?.read()
    const grown = image && this.io.regrownSheet(image, from, to, pictures)
    if (!grown || !file?.write(grown)) return null
    // The number of a picture that was undone is given out again.
    this.host.replaced(
      id,
      pictures.map((picture) => picture.id),
    )
    return image
  }

  /** Where the picture of a sheet of this game is, `null` for an id that is no plain name. */
  pictureFile(id: string): PictureFile | null {
    const paths = this.host.paths(id)
    return (
      paths && {
        read: () => this.io.readBinary(paths.image),
        write: (bytes) => this.io.writeBinary(paths.image, bytes),
      }
    )
  }

  /** The descriptor was not stored: the picture has to fit the one that stays. */
  putPictureBack(id: string, image: Uint8Array): void {
    const paths = this.host.paths(id)
    if (paths) this.io.writeBinary(paths.image, image)
  }

  /** The file of a sheet has more pictures: read it again, and tell everybody who draws from it. */
  async reloadPictures(id: string): Promise<void> {
    if (await this._readAgain(id)) this._events.emit('sprite-sets-changed', { spriteSetId: id })
  }

  /** Sheets somebody draws on, and whether there is more since they were read. */
  private readonly _reading = new Map<string, { isOld: boolean }>()

  /**
   * Somebody drew on a picture of the sheet. A stroke can come before the last
   * one has been read, so all that came meanwhile are read together.
   */
  async rereadPicture(id: string): Promise<void> {
    const reading = this._reading.get(id)
    if (reading) {
      reading.isOld = true
      return
    }
    const now = { isOld: true }
    this._reading.set(id, now)
    while (now.isOld) {
      now.isOld = false
      if (await this._readAgain(id)) this._events.emit('picture-changed', { spriteSetId: id })
    }
    this._reading.delete(id)
  }

  /** Read the picture of a sheet anew. `false` when there is no such sheet. */
  private async _readAgain(id: string): Promise<boolean> {
    const sheet = this.resource?.spriteSets.get(id)
    if (!sheet?.data) return false
    try {
      await sheet.takePictures()
    } catch (error) {
      console.warn('[ProjectStore] The picture of a sheet cannot be read again:', error)
    }
    return true
  }

  /**
   * Store the descriptor a peer's edit makes and tell everybody who draws from
   * the sheet. Rides {@link _commitSpriteSet}, so one this project cannot
   * serialise or write leaves ours untouched.
   */
  putTheirSheet(id: string, data: SpriteSetData): boolean {
    if (!isPlainFilename(id) || !this._commitSpriteSet(id, () => data)) return false
    this._events.emit('tile-properties-changed', { spriteSetId: id })
    this._events.emit('terrains-changed', { spriteSetId: id })
    this._events.emit('sprite-sets-changed', { spriteSetId: id })
    return true
  }

  /**
   * An edit of ours on a sheet: store it as {@link _commitSpriteSet} does, then
   * broadcast it with what the sheet was before.
   */
  private _editSpriteSet(spriteSetId: string, next: (current: SpriteSetData) => SpriteSetData | null): boolean {
    const engineSet = this.resource?.spriteSets.get(spriteSetId)
    const before = engineSet?.data
    if (!before || !this._commitSpriteSet(spriteSetId, next)) return false
    broadcastSpriteSetUpdate(this._out, spriteSetId, { data: engineSet.data ?? before, before })
    return true
  }

  /**
   * The ONE write+commit step for a sprite-set descriptor
   * (`spritesets/<id>.json`) — every content edit goes through here.
   *
   * `next` receives the live descriptor and returns the DETACHED next
   * one, or `null` to reject the edit (unknown target, no-op, protected
   * role). The returned descriptor is serialised + written FIRST and
   * only then replaces `engineSet.data`, so neither a rejected edit nor
   * a `SpriteSetFormat.serialize` throw can leave the in-memory
   * descriptor ahead of the disk — the shape a per-call-site persist
   * kept getting wrong (and the throw escaped straight out of the
   * inbound-peer sink).
   *
   * Returns whether the descriptor changed. `false` means: persisted
   * nothing — so the caller must not broadcast and must not emit.
   *
   * What is drawn in the steps of a picture stays as it is, unless this
   * `isStroke`: see `StepEdits.settled`.
   */
  private _commitSpriteSet(
    spriteSetId: string,
    next: (current: SpriteSetData) => SpriteSetData | null,
    isStroke = false,
  ): boolean {
    const engineSet = this.resource?.spriteSets.get(spriteSetId)
    if (!engineSet?.data) return false
    const paths = this.host.paths(spriteSetId)
    if (!paths) return false
    const wanted = next(engineSet.data)
    if (!wanted) return false
    const committed = isStroke ? wanted : this.host.settled(spriteSetId, engineSet.data, wanted)
    if (!writeSpriteSetDescriptor(this.io, paths.descriptor, committed)) {
      this._events.emit('notice', { kind: 'sprite-set-save-failed' })
      return false
    }
    // Whoever shows the sheet in a list cuts nothing out of it anew, so its pictures are told here.
    engineSet.takeMovement(committed.sprites)
    engineSet.data = committed
    return true
  }
}

/** A picture of one clear pixel. */
const NOTHING = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNgAAIAAAUAAen63NgAAAAASUVORK5CYII='

/** Nothing, for each place that `from` has a picture in and `to` has not. Left as it was, a place would never be free again. */
function clearedPlaces(from: SpriteSetData, to: SpriteSetData): NewPicture[] {
  const left = new Set(to.sprites.map(({ id }) => id))
  return from.sprites.filter(({ id }) => !left.has(id)).map(({ id }) => ({ id, png: base64ToBytes(NOTHING) }))
}
