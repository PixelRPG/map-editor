import {
  type ColliderShape,
  CollisionPreset,
  getSpriteGidSpan,
  keepingUnreadPieces,
  markedId,
  nextFirstGid,
  REQUIRED_ROLES,
  isSpriteRefSolid,
  type SpriteSetData,
  type SpriteSetReference,
  type SpriteSetResource,
  tileCollisionForPreset,
  writableCollisionPreset,
} from '@pixelrpg/engine'

/**
 * Pure sprite-set data transforms behind `ProjectStore`'s sprite-set
 * CRUD — id allocation, gid allocation, descriptor shaping and
 * reference ordering. gi-free (no GLib, no file IO) so they unit-test
 * under the node target; the store keeps the IO, broadcast and event
 * ordering.
 */

/** Default per-frame duration (ms) seeded into a new character sheet's animations. */
const DEFAULT_ANIMATION_MS = 200
/** Default frame index seeded into every required animation role. */
const DEFAULT_FRAME = 0

/**
 * Lowest unused id derived from `name` (`hero`, `hero-2`, `hero-3`, …).
 * Falls back to `fallback` when the name slugs to nothing.
 */
export function uniqueIdFrom(name: string, taken: ReadonlySet<string>, fallback = 'item', mark?: string): string {
  const slug =
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || fallback
  const base = markedId(slug, mark)
  let id = base
  let n = 2
  while (taken.has(id)) id = `${base}-${n++}`
  return id
}

/**
 * Repoint a descriptor's image at `imageFile` (a descriptor-relative
 * filename), preserving the rest of the image reference. Used on both
 * import and peer-add, where the image lands at a filename WE derive
 * from the vetted set id rather than whatever path the source carried.
 */
export function withImagePath(data: SpriteSetData, imageFile: string): SpriteSetData {
  return { ...data, image: { ...(data.image ?? { id: 'main', type: 'image' as const }), path: imageFile } }
}

/**
 * Finalise a freshly-imported sprite set: take the project-unique `id`,
 * pin the image filename, default the kind to `tileset`, and — for a
 * character sheet — seed the required animation roles with a single
 * placeholder frame so a character using the sheet can animate
 * immediately (the user refines frames in the sheet's editor).
 */
export function buildImportedSpriteSetData(data: SpriteSetData, id: string, imageFile: string): SpriteSetData {
  const kind = data.kind ?? ('tileset' as const)
  return {
    ...withImagePath(data, imageFile),
    id,
    kind,
    characterAnimations:
      kind === 'character'
        ? (data.characterAnimations ??
          REQUIRED_ROLES.map((role) => ({
            id: role,
            frames: [{ spriteId: DEFAULT_FRAME, duration: DEFAULT_ANIMATION_MS }],
          })))
        : kind === 'clothes'
          ? data.characterAnimations
          : undefined,
  }
}

/** Numbers kept free behind a sheet whose file is missing: nobody knows how many tiles it has when it is back. */
const UNREAD_SHEET_SPAN = 4096

type SheetsRead = ReadonlyMap<string, SpriteSetResource>

/** How many numbers the tiles of a sheet take; 0 as long as it is not read. */
export function gidSpanOf(sheets: SheetsRead | undefined, id: string): number {
  const set = sheets?.get(id)
  return set?.data?.sprites ? getSpriteGidSpan(set) : 0
}

/** Next non-overlapping `firstGid` for a new sprite set behind `references`. */
export function nextFreeGid(references: readonly SpriteSetReference[], sheets: SheetsRead): number {
  return nextFirstGid(references, (id) => gidSpanOf(sheets, id) || UNREAD_SHEET_SPAN)
}

/**
 * Reorder `references` to match `orderedIds` (the Sheets gallery's
 * display order after a drag). References whose id isn't in the list
 * keep their relative order at the end (stable). Returns `null` when
 * the order is already current, so the caller can skip the persist.
 */
export function orderSpriteSetReferences(
  references: readonly SpriteSetReference[],
  orderedIds: readonly string[],
): SpriteSetReference[] | null {
  const rank = (id: string): number => {
    const i = orderedIds.indexOf(id)
    return i === -1 ? Number.MAX_SAFE_INTEGER : i
  }
  const sorted = [...references].sort((a, b) => rank(a.id) - rank(b.id))
  return sorted.every((ref, i) => ref === references[i]) ? null : sorted
}

/**
 * Set or clear a sprite's surface kind in place. Clearing drops
 * `tileProperties` entirely once it holds nothing else, so an untouched
 * tile serialises the same as one whose surface was set and unset again.
 */
export function writeTileSurface(def: SpriteSetData['sprites'][number], surface: string | null): void {
  if (surface) {
    def.tileProperties = { ...(def.tileProperties ?? {}), surface }
    return
  }
  if (def.tileProperties?.surface === undefined) return
  const next = { ...def.tileProperties }
  delete next.surface
  def.tileProperties = Object.keys(next).length === 0 ? undefined : next
}

/**
 * Say whether one walks on this picture instead of on what lies below it. A
 * bridge that is a whole wall itself would carry nobody, so it becomes free;
 * railings, which block a part of it, stay.
 */
export function writeTileBridge(def: SpriteSetData['sprites'][number], on: boolean): void {
  const { carries: _carries, ...others } = def.tileProperties ?? {}
  if (on && isSpriteRefSolid(def) && !def.colliders?.length) {
    def.solid = false
    delete others.walkable
    delete others.swimmable
  }
  const next = on ? { ...others, carries: true } : others
  def.tileProperties = Object.keys(next).length === 0 ? undefined : next
}

/** What saving a ground brush writes onto its tiles; an absent answer leaves every tile as it is. */
export interface TerrainTileWrite {
  readonly spriteIds: readonly number[]
  /** A collision pictogram's name. */
  readonly collision?: string
  readonly surface?: string | null
}

/** Apply a {@link TerrainTileWrite} to a descriptor in place; unknown ids are skipped. */
export function writeTerrainTiles(data: SpriteSetData, tiles: TerrainTileWrite): void {
  const preset = tiles.collision === undefined ? null : writableCollisionPreset(tiles.collision)
  const wanted = new Set(tiles.spriteIds)
  for (const def of data.sprites.filter((sprite) => wanted.has(sprite.id))) {
    if (preset) writeTileCollision(def, preset, data.spriteWidth, data.spriteHeight)
    if (tiles.surface !== undefined) writeTileSurface(def, tiles.surface)
  }
}

/**
 * Write a collision pictogram's shapes onto a sprite definition in
 * place. Free and Wall drop `colliders` entirely rather than storing an
 * empty array, so a tile set back to a whole-tile wall serialises the
 * same as one that was never shaped.
 *
 * The geometry itself comes from the engine's {@link tileCollisionForPreset}
 * — the same function `collisionPresetOf` classifies against, so what
 * the panel shows and what the hero bumps into cannot drift.
 */
export function writeTileCollision(
  def: SpriteSetData['sprites'][number],
  preset: CollisionPreset,
  tileWidth: number,
  tileHeight: number,
): void {
  const collision = tileCollisionForPreset(preset, tileWidth, tileHeight)
  if (!collision) return
  def.solid = collision.solid
  // A wall chosen by hand is a wall for a swimmer too.
  delete def.tileProperties?.swimmable
  if (preset === CollisionPreset.Wall) writeTileBridge(def, false)
  if (collision.colliders) def.colliders = collision.colliders
  else delete def.colliders
}

/**
 * Write hand-drawn collision shapes onto a sprite definition in place —
 * the free-form half of § 6.4, where {@link writeTileCollision} is the
 * pictogram half.
 *
 * Shapes imply `solid: true`: a collider the hero passes through is not
 * a collider. An empty list drops `colliders` entirely (same reasoning
 * as Free/Wall above), and leaves `solid` alone — "no shapes" is a
 * question for the pictograms, not an answer this function invents.
 */
export function writeTileShapes(def: SpriteSetData['sprites'][number], shapes: readonly ColliderShape[]): void {
  if (shapes.length === 0) {
    delete def.colliders
    return
  }
  def.solid = true
  delete def.tileProperties?.swimmable
  def.colliders = shapes.map((shape) => ({ ...shape }))
}

/**
 * A detached deep copy of a sprite-set descriptor, for the store's
 * write-then-commit step: the draft is mutated + persisted first and
 * only replaces the live descriptor once the write succeeded, so a
 * rejected or unserialisable edit can never leave the in-memory state
 * ahead of the disk.
 *
 * A JSON round-trip is the right clone here (and works on both the GJS
 * and node targets): `SpriteSetData` is JSON-serialisable by contract —
 * the same contract that lets it ride the collab wire (AGENTS.md §
 * Transport-ready primitives, "transport-friendly schema").
 */
export function draftSpriteSetData(data: SpriteSetData): SpriteSetData {
  return keepingUnreadPieces(data, JSON.parse(JSON.stringify(data)) as SpriteSetData)
}
