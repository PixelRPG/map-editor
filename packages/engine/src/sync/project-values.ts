import { withOwnPlaces } from '../services/sprite-info.resolver.ts'
import type { PictureMovement, SpriteSetData } from '../types/data/index.ts'
import type { SpriteSetReference } from '../types/reference/SpriteSetReference.ts'
import { editedById, editedLike, type OnOverruled, sameJsonValue } from '../utils/json-edit.ts'
import {
  isDrawnMovement,
  isOwnMovement,
  isReadyMovement,
  type SheetMoves,
  withMoves,
} from '../utils/picture-movement.ts'
import { stableText } from './map-digest.ts'
import {
  applySpriteSetUpdate,
  MAP_MOOD_SET_KIND,
  MAP_MUSIC_SET_KIND,
  MAP_RENAME_KIND,
  MAP_SPRITESETS_SET_KIND,
  safeSheetReferences,
  type MapName,
  type MapRenameOp,
  type MapSpriteSetsSetOp,
  type ProjectOp,
  SPRITESET_MOVES_KIND,
  type SpriteSetMovesOp,
  SPRITESET_UPDATE_KIND,
  STARTUP_SET_KIND,
  TITLE_SET_KIND,
} from './project-operations.ts'

const KINDS = [
  MAP_RENAME_KIND,
  MAP_MUSIC_SET_KIND,
  MAP_MOOD_SET_KIND,
  MAP_SPRITESETS_SET_KIND,
  SPRITESET_UPDATE_KIND,
  SPRITESET_MOVES_KIND,
  STARTUP_SET_KIND,
  TITLE_SET_KIND,
] as const

/** An edit of one value beside the project record: it lives in a file of its own, or points at one. */
export type ValueOp = Extract<ProjectOp, { kind: (typeof KINDS)[number] }>

/**
 * Which value a {@link ValueOp} edits. `id` is the map's or the sheet's; the
 * game has one start map and one title page. `moves` is how all tiles of a
 * sheet move, and an edit of it names those it is about.
 */
export interface ValueRef {
  readonly what: 'map-name' | 'map-music' | 'map-mood' | 'map-sheets' | 'sheet' | 'moves' | 'start-map' | 'title'
  readonly id: string
}

export function isValueOp(op: ProjectOp): op is ValueOp {
  return (KINDS as readonly string[]).includes(op.kind)
}

/** The sheet a value is in, `null` for one that is in none. */
export function sheetOfValue({ what, id }: ValueRef): string | null {
  return what === 'sheet' || what === 'moves' ? id : null
}

export function valueRefOf(op: ValueOp): ValueRef {
  switch (op.kind) {
    case MAP_RENAME_KIND:
      return { what: 'map-name', id: op.payload.mapId }
    case MAP_MUSIC_SET_KIND:
      return { what: 'map-music', id: op.payload.mapId }
    case MAP_MOOD_SET_KIND:
      return { what: 'map-mood', id: op.payload.mapId }
    case MAP_SPRITESETS_SET_KIND:
      return { what: 'map-sheets', id: op.payload.mapId }
    case SPRITESET_UPDATE_KIND:
      return { what: 'sheet', id: op.payload.data.id }
    case SPRITESET_MOVES_KIND:
      return { what: 'moves', id: op.payload.spriteSetId }
    case STARTUP_SET_KIND:
      return { what: 'start-map', id: '' }
    case TITLE_SET_KIND:
      return { what: 'title', id: '' }
  }
}

/** The value as it was `before` the edit; nothing from a sender that does not say. */
function beforeOf(op: ValueOp): unknown {
  if (op.kind === MAP_RENAME_KIND) return { name: op.payload.before, names: op.payload.beforeNames }
  return op.payload.before
}

/** What `now` becomes when `op` is done to it. */
export function editedValue(now: unknown, op: ValueOp, tell?: OnOverruled): unknown {
  switch (op.kind) {
    case MAP_RENAME_KIND:
      return renamed(now as Partial<MapName> | undefined, op.payload, tell)
    case MAP_MUSIC_SET_KIND:
      return replaced('music', now, op.payload.before, op.payload.music, tell)
    case MAP_MOOD_SET_KIND:
      return replaced('mood', now, op.payload.before, op.payload.mood, tell)
    case MAP_SPRITESETS_SET_KIND:
      return withSheets(now, op.payload)
    case SPRITESET_UPDATE_KIND:
      return now ? applySpriteSetUpdate(now as SpriteSetData, op.payload, tell) : now
    case SPRITESET_MOVES_KIND:
      return editedMoves(now as SheetMoves | undefined, op.payload, tell)
    case STARTUP_SET_KIND:
      return replaced('start', now, op.payload.before, op.payload.initialMapId, tell)
    case TITLE_SET_KIND:
      // No title is an empty one: a first picture and a first switch are two edits, not one value.
      return replaced(
        'title',
        now ?? {},
        op.payload.before === null ? {} : op.payload.before,
        op.payload.title ?? {},
        tell,
      )
  }
}

/** The name of a map, each language by itself. An op without other languages, as of an older app, leaves them alone. */
function renamed(
  now: Partial<MapName> = {},
  { name, names, before, beforeNames = {} }: MapRenameOp['payload'],
  tell?: OnOverruled,
): Partial<MapName> {
  const from = { name: before, names: beforeNames }
  const to = { name, names: names ?? beforeNames }
  if (before === undefined) return { ...now, name, ...(names && { names }) }
  const next = editedLike<Partial<MapName>>({ ...now, names: now.names ?? {} }, from, to, tell)
  return next.names && Object.keys(next.names).length > 0 ? next : { name: next.name }
}

/** The sheets of a map, one by one: two people who each put one on it both keep theirs. */
function withSheets(now: unknown, { spriteSets, before }: MapSpriteSetsSetOp['payload']): SpriteSetReference[] {
  const next = safeSheetReferences(spriteSets)
  if (before === undefined) return next
  return withOwnPlaces(editedById(safeSheetReferences(now), safeSheetReferences(before), next))
}

/** Each tile by itself: how one moves is one value, whoever chose for its neighbours in the same moment. */
function editedMoves(
  now: SheetMoves = {},
  { moves, before }: Partial<SpriteSetMovesOp['payload']>,
  tell?: OnOverruled,
): SheetMoves {
  const edited = Object.entries(moves ?? {}).map(([id, next]) => [
    id,
    theirMoves(replaced('moves', now[id] ?? null, before?.[id], next, tell)),
  ])
  return { ...now, ...Object.fromEntries(edited) }
}

/** What comes from a friend and is no movement we know is none. */
const theirMoves = (moves: unknown): PictureMovement | null =>
  isReadyMovement(moves) || isDrawnMovement(moves) || isOwnMovement(moves) ? moves : null

function replaced(field: string, now: unknown, before: unknown, next: unknown, tell?: OnOverruled): unknown {
  if (before === undefined) return next
  return editedLike<Record<string, unknown>>({ [field]: now }, { [field]: before }, { [field]: next }, tell)[field]
}

/** A value with edits of ours that the host has not confirmed. */
interface Open {
  /** The value as the host has it. Of how a sheet moves only the tiles in `own`: the others are as they are here. */
  theirs: unknown
  own: ValueOp[]
}

/**
 * Gives the edits of single values the order the host saw them in, as
 * `RecordOrder` does for the record. A value is only kept twice while an edit
 * of ours is on its way: before that and after it, both sides have the same.
 */
export class ValueOrder {
  private readonly open = new Map<string, Open>()
  private readonly edited = new Map<string, ValueRef>()

  constructor(private readonly isGuest: boolean) {}

  /** An edit of ours, already done here. */
  sent(op: ValueOp): void {
    const key = this.touch(op)
    if (!this.isGuest) return
    const open = this.open.get(key) ?? { theirs: undefined, own: [] }
    if (open.own.length === 0) open.theirs = beforeOf(op)
    else if (op.kind === SPRITESET_MOVES_KIND) open.theirs = besideTiles(beforeOf(op), open.theirs)
    open.own.push(op)
    this.open.set(key, open)
  }

  /** An edit of the peer, `now` being the value as it is here. Answers what it has to be. */
  receive(now: unknown, op: ValueOp, tell?: OnOverruled): unknown {
    const key = this.touch(op)
    if (!this.isGuest) return editedValue(now, op, tell)
    if (op.seen === undefined) this.open.clear()
    else this.confirm(op.seen)
    const open = this.open.get(key)
    if (!open) return editedValue(now, op, tell)
    const isMoves = op.kind === SPRITESET_MOVES_KIND
    const theirs = editedValue(isMoves ? besideTiles(now, open.theirs) : open.theirs, op, tell)
    open.theirs = isMoves ? sameTiles(theirs, open.theirs) : theirs
    const next = open.own.reduce((value, own) => editedValue(value, own), theirs)
    return op.kind === SPRITESET_UPDATE_KIND ? besideOwn(next, now) : next
  }

  /** The host has all our edits below `seen`. */
  confirm(seen: number): void {
    for (const [key, open] of [...this.open]) {
      while (open.own.length > 0 && open.own[0].seq < seen)
        open.theirs = editedValue(open.theirs, open.own.shift() as ValueOp)
      if (open.own.length === 0) this.open.delete(key)
    }
  }

  /** From here on both have the same values: the project was opened, or copied for the guest. */
  restart(): void {
    this.open.clear()
    this.edited.clear()
  }

  /**
   * What the edited values are, as text for a fingerprint. Only those that were
   * edited: a map or a sheet nobody touched may still be loading on one side.
   */
  text(read: (ref: ValueRef) => unknown): string {
    return [...this.edited]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, ref]) => `${key}:${stableText(comparable(ref, read(ref)))}`)
      .join('\n')
  }

  private touch(op: ValueOp): string {
    const ref = valueRefOf(op)
    const key = `${ref.what}:${ref.id}`
    this.edited.set(key, ref)
    return key
  }
}

/** How all tiles move: `some` as they say, the others as in `all`. */
const besideTiles = (all: unknown, some: unknown): SheetMoves => ({ ...(all as SheetMoves), ...(some as SheetMoves) })

/** Of `all` only the tiles that `some` is about. */
const sameTiles = (all: unknown, some: unknown): SheetMoves =>
  Object.fromEntries(Object.keys(some as SheetMoves).map((id) => [id, (all as SheetMoves)[id]]))

/**
 * An edit of a sheet, done once more on the one the host had, without what such an edit says nothing about: the id its
 * file has here, for our own edits carry the one the project knows it by, and how each of its pictures moves. That has
 * an order of its own (`SPRITESET_MOVES_KIND`), and the host's may be from before it.
 */
function besideOwn(sheet: unknown, now: unknown): unknown {
  if (!sheet || !now) return sheet
  const [next, { id, sprites }] = [sheet as SpriteSetData, now as SpriteSetData]
  const known = new Map(sprites.map((sprite) => [sprite.id, sprite.moves]))
  return { ...withMoves(next, known), id }
}

/** Without what each side has its own way of a sheet: where the picture is, whose licence file is named, and the name in its own file. */
function comparable({ what, id }: ValueRef, value: unknown): unknown {
  // An older app knows no other languages of it, and is right about the rest.
  if (what === 'map-name') return (value as Partial<MapName> | undefined)?.name ?? null
  if (what !== 'sheet' || !value) return value ?? null
  const { image: _image, properties: _properties, ...sheet } = value as SpriteSetData
  return { ...sheet, id }
}

/** Whether an edit left a value as it was. */
export function isSameValue(a: unknown, b: unknown): boolean {
  return sameJsonValue(a ?? null, b ?? null)
}
