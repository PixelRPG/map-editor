/** Project ops of sprite sheets and their pictures, and of the files friends give each other. */

import { keepingUnreadPieces } from '../../format/unread-pieces.ts'
import { editedPieces, isSheetPiece } from '../../resource/sheet-piece.ts'
import { withRoom } from '../../services/grown-sheet.ts'
import { editedPoints } from '../../services/set-points.ts'
import type { GameProjectData, SpriteSetData, SpriteSetReference } from '../../types/index.ts'
import { editedById, editedEntries, editedLike, type OnOverruled, sameJsonValue } from '../../utils/json-edit.ts'
import type { SheetMoves } from '../../utils/picture-movement.ts'
import { CHUNK_SIZE_BYTES } from '../chunking.ts'
import { buildChunks, OpChunkReassembler } from './chunks.ts'
import { upsert } from './edits.ts'
import {
  FILE_PART_KIND,
  FILE_WANTED_KIND,
  SPRITESET_ADD_CHUNK_KIND,
  SPRITESET_MOVES_KIND,
  SPRITESET_PIXELS_KIND,
  SPRITESET_REMOVE_KIND,
  SPRITESET_UPDATE_KIND,
} from './kinds.ts'

/** How many bytes of a file go into one {@link FilePartOp}; as base64 they are as large as any other chunk. */
export const FILE_PART_BYTES = (CHUNK_SIZE_BYTES / 4) * 3

/**
 * How many parts answer one {@link FileWantedOp}. The channel is ordered, so
 * this is what an edit may have to wait for on a slow line.
 */
export const FILE_PARTS_PER_ANSWER = 16

/**
 * The data a sprite-set import carries to peers: the descriptor plus
 * the image bytes (base64). The receiver writes the image to
 * `data.image.path` (relative, sibling of the descriptor JSON) and
 * registers the set under `data.id` — keeping the id verbatim so a
 * character that references it resolves on the peer too.
 */
export interface SpriteSetAddPayload {
  /** As in {@link ProjectOp}: who brought it, when the host passes it on. */
  by?: string
  data: SpriteSetData
  imageBase64: string
  /** The game had it before it was deleted: it goes back on the maps it was on. */
  isBack?: boolean
  marks?: FileMarks
  /** Who drew what on its pictures, for the undos to come: see `ProjectSnapshot.drawn`. */
  drawn?: unknown
}

/**
 * Peer → peers: one chunk of a sprite-set-add transfer. The sender
 * JSON-serialises a {@link SpriteSetAddPayload}, slices it into
 * {@link SPRITESET_CHUNK_SIZE} pieces, and sends one op per slice;
 * the receiver reassembles by `transferId` (see
 * {@link SpriteSetAddReassembler}). Chunked because the image bytes
 * can exceed the SCTP single-send ceiling.
 */
export interface SpriteSetAddChunkOp {
  kind: typeof SPRITESET_ADD_CHUNK_KIND
  payload: {
    /** Stable id grouping the chunks of one transfer (`<peerId>:<n>`). */
    transferId: string
    chunkIndex: number
    totalChunks: number
    /** Slice of the JSON-serialised {@link SpriteSetAddPayload}. */
    data: string
  }
  peerId: string
  seq: number
}

/** "Send me this file, from byte `from` on." Asked by whoever has a game that names a file and not the file. */
export interface FileWantedOp {
  kind: typeof FILE_WANTED_KIND
  payload: { path: string; from: number }
  peerId: string
  seq: number
}

/**
 * What is in files an edit names, by path: the mark `contentMark` makes. Only for those whose name has none in it.
 * Who has a file of that name can tell whether it is the same one. An older app does not say it.
 */
export type FileMarks = Readonly<Record<string, string>>

/** The next bytes of a file somebody wanted. No `base64`: the file cannot be had. */
export interface FilePartOp {
  kind: typeof FILE_PART_KIND
  payload: { path: string; from: number; size: number; base64?: string }
  peerId: string
  seq: number
}

/** A picture that is new on a sheet: a PNG that fits the cell of the sprite `id`. */
export interface NewSheetPicture {
  readonly id: number
  readonly imageBase64: string
}

/**
 * Peer → peers: the descriptor of a sheet changed: a rename, an animation, a
 * ground brush, what a tile is. `before` is the descriptor the edit started
 * from; the receiver takes over what differs ({@link applySpriteSetUpdate}).
 * An update for a sheet the receiver does not have is passed over. Everybody
 * has the picture from the add, so only pictures that are new on the sheet
 * come along, each alone: two people can add one in the same moment.
 */
export interface SpriteSetUpdateOp {
  kind: typeof SPRITESET_UPDATE_KIND
  payload: { data: SpriteSetData; before?: SpriteSetData; pictures?: readonly NewSheetPicture[] }
  marks?: FileMarks
  peerId: string
  seq: number
}

/**
 * Peer → peers: a sprite-set (tileset) was deleted from the project;
 * drop its reference by id. The image + descriptor files are removed
 * on each peer by the maker's CollabSession ↔ controller wiring — this
 * op carries only the id (the inverse of the chunked
 * {@link SpriteSetAddChunkOp} add). Coarse + idempotent like the
 * character ops: applying twice leaves the same state.
 */
export interface SpriteSetRemoveOp {
  kind: typeof SPRITESET_REMOVE_KIND
  /** `sheetsSeen`: how many whole sheets of the receiver the sender had got. An older app does not say it. */
  payload: { spriteSetId: string; sheetsSeen?: number }
  peerId: string
  seq: number
}

/**
 * Peer → peers: somebody drew on a picture of a sheet: the pixels of one edit,
 * or with `isOn` alone that this edit is undone or done again. Only the pixels
 * travel, so two people can draw on one picture in the same moment and both keep
 * theirs. `edit` is the name of the edit and `turn` its place in the order all
 * work out alone (`PixelHistory` in `@pixelrpg/drawing`), so nothing here has
 * to be counted. `pixels` is what `packedChange` there makes; read it with
 * `unpackedChange`, it comes from somebody else. Columns count from the middle
 * of the picture, because a cell can get wider on both sides.
 * With `step` it is a step somebody drew for the picture (`OwnMovement`):
 * `spriteId` is the first tile of the picture, the columns count from its middle,
 * and a pixel can be `AS_PICTURE`.
 */
export interface SpriteSetPixelsOp {
  kind: typeof SPRITESET_PIXELS_KIND
  payload: { spriteSetId: string; spriteId: number; step?: string; edit: string } & (
    | { turn: number; pixels: unknown; isOn?: undefined }
    | { isOn: boolean; turn?: undefined; pixels?: undefined }
  )
  peerId: string
  seq: number
}

/**
 * Peer → peers: tiles of a sheet move in another way from now on, or stand
 * still. A whole ground is one edit, and yet each tile counts by itself: a
 * friend who chose for one of them in that moment keeps it. Of steps somebody
 * drew it says which there are, in which order and for how long, and what is
 * drawn only in those that are new: two who each add one both keep theirs, and
 * strokes cross on their own ({@link SpriteSetPixelsOp}).
 */
export interface SpriteSetMovesOp {
  kind: typeof SPRITESET_MOVES_KIND
  payload: {
    spriteSetId: string
    moves: SheetMoves
    before: SheetMoves
  }
  peerId: string
  seq: number
}

/** Build a sprite-set-remove envelope. */
export function createSpriteSetRemoveOp(args: { peerId: string; seq: number; spriteSetId: string }): SpriteSetRemoveOp {
  return {
    kind: SPRITESET_REMOVE_KIND,
    payload: { spriteSetId: args.spriteSetId },
    peerId: args.peerId,
    seq: args.seq,
  }
}

/** Build the envelope for one edit of a picture, or for its undo. */
export function createSpriteSetPixelsOp({
  peerId,
  seq,
  ...payload
}: { peerId: string; seq: number } & SpriteSetPixelsOp['payload']): SpriteSetPixelsOp {
  return { kind: SPRITESET_PIXELS_KIND, payload, peerId, seq }
}

export function createSpriteSetMovesOp(
  args: { peerId: string; seq: number } & SpriteSetMovesOp['payload'],
): SpriteSetMovesOp {
  const { peerId, seq, ...payload } = args
  return { kind: SPRITESET_MOVES_KIND, payload, peerId, seq }
}

/**
 * Remove a sprite-set reference from project data IN PLACE by id.
 * Idempotent — a no-op when the id isn't present. Does not touch the
 * on-disk image/descriptor files; the caller deletes those (the engine
 * layer is filesystem-agnostic).
 */
export function applySpriteSetRemove(data: GameProjectData, spriteSetId: string): void {
  if (!data.spriteSets) return
  data.spriteSets = data.spriteSets.filter((s) => s.id !== spriteSetId)
}

/**
 * Slice a {@link SpriteSetAddPayload} into ordered chunk-op bodies.
 * See {@link buildChunks}.
 */
export function chunkSpriteSetAdd(args: {
  transferId: string
  payload: SpriteSetAddPayload
}): Array<Omit<SpriteSetAddChunkOp, 'peerId' | 'seq'>> {
  return buildChunks(SPRITESET_ADD_CHUNK_KIND, args.transferId, JSON.stringify(args.payload))
}

/** Build a sheet-update envelope; `before` as in {@link SpriteSetUpdateOp}. */
export function createSpriteSetUpdateOp(args: {
  peerId: string
  seq: number
  data: SpriteSetData
  before?: SpriteSetData
  pictures?: readonly NewSheetPicture[]
}): SpriteSetUpdateOp {
  const { data, before, pictures = [] } = args
  return {
    kind: SPRITESET_UPDATE_KIND,
    payload: upsert({ data, ...(pictures.length > 0 ? { pictures } : {}) }, before),
    peerId: args.peerId,
    seq: args.seq,
  }
}

export function createFileWantedOp(args: { peerId: string; seq: number; path: string; from: number }): FileWantedOp {
  const { peerId, seq, path, from } = args
  return { kind: FILE_WANTED_KIND, payload: { path, from }, peerId, seq }
}

export function createFilePartOp(args: { peerId: string; seq: number } & FilePartOp['payload']): FilePartOp {
  const { peerId, seq, ...payload } = args
  return { kind: FILE_PART_KIND, payload, peerId, seq }
}

/**
 * Reassembles {@link SpriteSetAddChunkOp}s into a {@link SpriteSetAddPayload}.
 * Thin alias over {@link OpChunkReassembler} kept for call-site clarity at
 * the sprite-set add path.
 */
export class SpriteSetAddReassembler extends OpChunkReassembler<SpriteSetAddPayload> {}

/**
 * Add or replace a sprite-set reference in project data IN PLACE,
 * keyed by id (so re-applying is idempotent). The id is kept verbatim
 * so characters that reference the set still resolve on the peer.
 */
export function applySpriteSetReference(data: GameProjectData, reference: SpriteSetReference): void {
  data.spriteSets ??= []
  const sets = data.spriteSets
  const idx = sets.findIndex((s) => s.id === reference.id)
  if (idx >= 0) sets[idx] = reference
  else sets.push(reference)
}

/** The lists of a sheet whose entries have a name of their own. */
const SHEET_LISTS = ['animations', 'characterAnimations', 'terrains', 'buildings'] as const

/**
 * The descriptor `local` with a peer's edit in it. With `before` only what
 * differs between the two is changed, so a rename and a new animation both
 * stay; without, the peer's data counts whole. Our picture stays ours either
 * way, also when there is none: an update brings no picture, and a peer must
 * not be able to point ours somewhere else. So does the id: the edit carries the
 * one the project knows the sheet by, the file may have another. Pure and idempotent.
 */
export function applySpriteSetUpdate(
  local: SpriteSetData,
  { data, before }: SpriteSetUpdateOp['payload'],
  tell?: OnOverruled,
): SpriteSetData {
  const { image: _theirs, ...merged } = before ? editedSheet(local, before, data, tell) : data
  // The ones a file with them would not open with stay out.
  const next = {
    ...merged,
    id: local.id,
    ...(merged.pieces && { pieces: merged.pieces.filter(isSheetPiece) }),
  }
  return keepingUnreadPieces(local, local.image ? { ...next, image: local.image } : next)
}

function editedSheet(now: SpriteSetData, from: SpriteSetData, to: SpriteSetData, tell?: OnOverruled): SpriteSetData {
  // A copy: with no other change it is `now` itself, and that is not ours to write in.
  const result = { ...editedLike(now, withoutLists(from), withoutLists(to), tell) }
  const isGrown = [from, to].some(({ sprites }) => sprites.length !== now.sprites.length)
  if (!isGrown) result.sprites = editedLike(now.sprites, from.sprites, to.sprites, tell)
  for (const list of SHEET_LISTS) {
    if (sameJsonValue(from[list] ?? [], to[list] ?? [])) continue
    const merged = editedEntries(now[list], from[list], to[list], tell)
    if (merged.length > 0) Object.assign(result, { [list]: merged })
    else delete result[list]
  }
  if (!sameJsonValue(from.points, to.points)) {
    const points = editedPoints(now.points, from.points, to.points, tell)
    if (points) result.points = points
    else delete result.points
  }
  // An empty list is what somebody said, none at all is a sheet nobody was asked about.
  if (!sameJsonValue(from.pieces, to.pieces)) {
    const pieces = editedPieces(now.pieces ?? [], from.pieces ?? [], to.pieces ?? [], tell)
    if (pieces.length > 0 || to.pieces) result.pieces = pieces
    else delete result.pieces
  }
  if (!isGrown) return result
  // Pictures came or went, maybe on both sides: all of them stay, and the cells are as wide as the widest needs.
  const sprites = editedById(now.sprites, from.sprites, to.sprites, tell)
  return withRoom({ ...result, sprites, spriteWidth: Math.max(now.spriteWidth, result.spriteWidth) })
}

function withoutLists(sheet: SpriteSetData): SpriteSetData {
  const { pieces: _pieces, points: _points, ...rest } = { ...sheet, sprites: [] }
  for (const list of SHEET_LISTS) delete rest[list]
  return rest
}
