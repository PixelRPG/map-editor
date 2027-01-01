import { changeBetween, isClear, isSamePicture, joinedPicture, type Picture, tilesOfPicture } from '@pixelrpg/drawing'
import { buildingsIn, pieceOfSprite, type SheetBuilding, type SpriteDataSet } from '@pixelrpg/engine'
import { pngOf, textureOf } from '@pixelrpg/gjs/drawing-picture'

import type { PiecePlace } from './picture-edits.ts'
import { type PieceOnSheet, pieceOnSheet, sayBuilding } from './piece-on-sheet.ts'
import type { ProjectStore } from './project-store.ts'
import {
  arePiecesOfApp,
  buildingOfPull,
  getsLarger,
  isPlainPull,
  piecesOf,
  type PulledPicture,
  pullOf,
  redrawn,
  trimmed,
} from './pulled-picture.ts'
import { isUsed, pictureUsers } from './sheet-users.ts'

/** What a picture that is pulled larger is on its sheet, beside itself: the picture never changes here. */
export type PullOnSheet = Pick<PieceOnSheet, 'building' | 'more'>

export type PullStore = Pick<ProjectStore, 'resource' | 'pictures' | 'sheets' | 'data' | 'mapDatas' | 'liveEngine'>

/** The picture of several tiles `place` is, as it is now; `null` once it is gone or is another one. */
export function pictureAt(store: Pick<ProjectStore, 'resource' | 'pictures'>, place: PiecePlace): PieceOnSheet | null {
  const sheet = store.resource?.spriteSets.get(place.spriteSetId)?.data
  const cell = pieceOfSprite(sheet, place.spriteIds[0])
  const { piece } = cell ?? {}
  const isIt = piece?.columns === place.columns && piece.columns * piece.rows === place.spriteIds.length
  const now = isIt && cell?.x === 0 && cell.y === 0 ? pieceOnSheet(store, place.spriteSetId, piece) : null
  return now?.sprites.every(({ id }, at) => id === place.spriteIds[at]) ? now : null
}

const tilesOf = ({ piece, picture }: PieceOnSheet) =>
  tilesOfPicture(picture, { width: picture.width / piece.columns, height: picture.height / piece.rows })

/** How it is pulled larger already; `null` where it is not, or in a way the page cannot show. */
export function pullNow(on: PieceOnSheet): PulledPicture | null {
  const { building, sprites, more } = on
  if (!building || !isPlainPull(building)) return null
  const tiles = tilesOf(on)
  const [{ width, height }] = tiles
  const others = more ? tilesOfPicture(more.picture, { width, height }) : []
  return pullOf(
    building,
    new Map([
      ...sprites.map(({ id }, at) => [id, tiles[at]] as const),
      ...(more?.sprites ?? []).map(({ id }, at) => [id, others[at]] as const),
    ]),
  )
}

/** A building is known by its picture, so two people who say it of the same one have made one and not two. */
const idOf = ({ building, sprites }: PieceOnSheet) => building?.id ?? `picture-${sprites[0].id}`

/** `pulled` as its sheet has it: a piece that is there already and looks the same keeps its number, the others get new ones. */
function onSheet(store: PullStore, on: PieceOnSheet, pulled: PulledPicture, name: string): PullOnSheet {
  const kept = trimmed(pulled)
  const own = on.sprites.length
  const pieces = kept.tiles.slice(own)
  const [tile] = kept.tiles
  const there = on.more ? tilesOfPicture(on.more.picture, tile) : []
  const free = new Set(there.keys())
  const known = pieces.map((piece) => {
    const at = [...free].find((i) => isSamePicture(there[i], piece))
    if (at !== undefined) free.delete(at)
    return at === undefined ? undefined : on.more?.sprites[at]
  })
  const fresh = [...store.sheets.freeIds(on.spriteSetId, known.filter((one) => !one).length)]
  const columns = piecesOf(kept).all
  const shown = kept.plan.tiles[0]
  const like = (at: number) => {
    const row = shown.findIndex((tiles) => tiles.includes(own + at))
    const column = columns.find((x) => shown[row][x] === own + at) ?? 0
    // Nobody walks through it where nobody walks through the picture beside it.
    const beside = shown[row].slice(0, column).findLast((one) => one < own) ?? shown[row][column + 1]
    return on.sprites[beside]?.solid ? { solid: true } : {}
  }
  const sprites = known.map((sprite, at): SpriteDataSet => {
    if (sprite) return sprite
    const id = fresh.shift() ?? 0
    return { ...like(at), id, col: id % on.across, row: Math.floor(id / on.across) }
  })
  const ids = [...on.sprites, ...sprites].map(({ id }) => id)
  return {
    building: buildingOfPull(kept, name, idOf(on), ids),
    ...(sprites.length > 0 && { more: { sprites, picture: joinedPicture(pieces, 1) } }),
  }
}

/** What takes a change back. */
export interface PullKept {
  undo(): Promise<boolean>
  /** What the sheet says of it now, for whoever asks whether that is still so. */
  left(): string
}

/**
 * Keep how `place` is pulled larger, `null` for not at all any more, in one step. A house that stands on a map stays
 * as it is: a piece it shows is not taken off the sheet. Answers `null` where nothing was stored.
 */
export async function keepPull(
  store: PullStore,
  place: PiecePlace,
  pulled: PulledPicture | null,
  name: string,
): Promise<PullKept | null> {
  const on = pictureAt(store, place)
  if (!on) return null
  const next = pulled && getsLarger(pulled) ? onSheet(store, on, pulled, name) : {}
  if (!(await change(store, on, next))) return null
  const left = () => JSON.stringify(entryOf(store, place.spriteSetId, idOf(on)) ?? null)
  const now = left()
  return {
    left,
    async undo() {
      const there = left() === now ? pictureAt(store, place) : null
      return !!there && change(store, there, on)
    },
  }
}

const entryOf = ({ resource }: PullStore, spriteSetId: string, id: string): SheetBuilding | undefined => {
  const sheet = resource?.spriteSets.get(spriteSetId)?.data
  return sheet && buildingsIn(sheet).find((one) => one.id === id)
}

async function change(store: PullStore, on: PieceOnSheet, next: PullOnSheet): Promise<boolean> {
  const { spriteSetId } = on
  const before = new Set(on.more?.sprites.map(({ id }) => id))
  const wanted = new Set(next.more?.sprites.map(({ id }) => id))
  const added = next.more ? pngsOf(next.more).filter(({ sprite }) => !before.has(sprite.id)) : []
  const say = (draft: Parameters<typeof sayBuilding>[0]) => sayBuilding(draft, on.building, next.building)
  if (added.length > 0) {
    const kept = await store.sheets.addPictures(
      spriteSetId,
      added.map(({ sprite, png }) => ({ id: sprite.id, png })),
      (draft) => {
        const sprites = new Map(added.map(({ sprite }) => [sprite.id, sprite]))
        draft.sprites = draft.sprites.map((one) => sprites.get(one.id) ?? one)
        say(draft)
      },
      added.map(({ sprite }) => sprite.id),
    )
    if (!kept) return false
  } else if (!store.sheets.setBuilding(spriteSetId, say)) return false
  const gone = [...before].filter((id) => !wanted.has(id))
  const free = gone.filter((id) => !isShown(store, spriteSetId, id))
  if (free.length > 0) store.sheets.takeOutPictures(spriteSetId, free, () => {})
  return true
}

function pngsOf({ sprites, picture }: NonNullable<PullOnSheet['more']>) {
  const tile = { width: picture.width, height: picture.height / sprites.length }
  return tilesOfPicture(picture, tile).flatMap((one, at) => {
    const png = pngOf(textureOf(one))
    return png ? [{ sprite: sprites[at], png }] : []
  })
}

function isShown(store: PullStore, spriteSetId: string, id: number): boolean {
  // What was painted on the open map counts as well.
  const engine = store.liveEngine()
  if (engine?.currentMapId) engine.releaseMap(engine.currentMapId)
  return isUsed(pictureUsers({ spriteSetId, ids: [id], animations: [] }, store.data ?? {}, store.mapDatas()))
}

/**
 * Keeps the pieces the app painted beside a picture like it, while somebody draws on that picture: they are made of a
 * line of it. A piece somebody drew on is theirs and stays.
 */
export class PiecesBeside {
  /** The picture the pieces there are made of. */
  private _made: Picture | null = null

  constructor(
    private readonly _store: PullStore,
    private readonly _place: PiecePlace,
  ) {
    this.look()
  }

  /** Something on the sheet changed. A friend may have made them anew. */
  look(): void {
    const on = pictureAt(this._store, this._place)
    const pulled = on && pullNow(on)
    if (on && pulled && arePiecesOfApp(pulled)) this._made = on.picture
  }

  /** Make them like the picture is now. */
  keepUp(): void {
    const on = pictureAt(this._store, this._place)
    if (!on?.more || !this._made || isClear(on.picture)) return
    const pulled = pullNow({ ...on, picture: this._made })
    if (!pulled) return
    const next = redrawn(pulled, on.picture).tiles.slice(on.sprites.length)
    const now = tilesOfPicture(on.more.picture, pulled.tiles[0])
    // As strokes, which a friend who draws in the same moment gets one by one.
    const changes = on.more.sprites.map(({ id }, at) => [id, changeBetween(now[at], next[at])] as const)
    this._store.pictures.changeAll(on.spriteSetId, new Map(changes))
  }
}
