import { changeBetween, isClear, isSamePicture, type Picture, tilesOfPicture } from '@pixelrpg/drawing'
import { buildingsIn, pieceOfSprite, type SheetBuilding } from '@pixelrpg/engine'
import { pngOf, textureOf } from '@pixelrpg/gjs/drawing-picture'

import type { PiecePlace } from './picture-edits.ts'
import { type PieceOnSheet, pieceOnSheet, sayBuilding } from './piece-on-sheet.ts'
import type { ProjectStore } from './project-store.ts'
import {
  idOfPull,
  lookIds,
  picturesBeside,
  picturesOfPull,
  pullNow,
  type PullOnSheet,
  pullOnSheet,
} from './pull-on-sheet.ts'
import { arePiecesOfApp, getsLarger, type PulledPicture, redrawn } from './pulled-picture.ts'
import { isUsed, pictureUsers, type SheetUsers } from './sheet-users.ts'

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
  const freeIds = (count: number) => store.sheets.freeIds(place.spriteSetId, count)
  const next = pulled && getsLarger(pulled) ? pullOnSheet(on, withLooksInUse(store, on, pulled), name, freeIds) : {}
  if (!(await change(store, on, next))) return null
  const left = () => JSON.stringify(entryOf(store, place.spriteSetId, idOfPull(on)) ?? null)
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
  const before = picturesBeside(on)
  const wanted = new Set(next.more?.sprites.map(({ id }) => id))
  const added = next.more ? pngsOf(next.more, before) : []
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
  const gone = [...before.keys()].filter((id) => !wanted.has(id))
  const free = gone.filter((id) => !isShown(store, spriteSetId, id))
  if (free.length > 0) store.sheets.takeOutPictures(spriteSetId, free, () => {})
  return true
}

/** Those that are not there yet, or look different. */
function pngsOf({ sprites, picture }: NonNullable<PullOnSheet['more']>, before: ReadonlyMap<number, Picture>) {
  const tile = { width: picture.width, height: picture.height / sprites.length }
  return tilesOfPicture(picture, tile).flatMap((one, at) => {
    const there = before.get(sprites[at].id)
    const png = there && isSamePicture(there, one) ? null : pngOf(textureOf(one))
    return png ? [{ sprite: sprites[at], png }] : []
  })
}

/** Who shows one of these tiles now. */
function usersOf(store: PullStore, spriteSetId: string, ids: readonly number[]): SheetUsers {
  // What was painted on the open map counts as well.
  const engine = store.liveEngine()
  if (engine?.currentMapId) engine.releaseMap(engine.currentMapId)
  return pictureUsers({ spriteSetId, ids, animations: [] }, store.data ?? {}, store.mapDatas())
}

const isShown = (store: PullStore, spriteSetId: string, id: number) => isUsed(usersOf(store, spriteSetId, [id]))

/** The maps with a house on them in the look `name` of `on`. */
export function mapsInLook(store: PullStore, on: PieceOnSheet, name: string): readonly string[] {
  const ids = [...(lookIds(on).get(name)?.values() ?? [])]
  return ids.length > 0 ? usersOf(store, on.spriteSetId, ids).maps : []
}

/** With the looks a map has meanwhile, or a house there would be no house any more. */
function withLooksInUse(store: PullStore, on: PieceOnSheet, pulled: PulledPicture): PulledPicture {
  const there = pullNow(on)?.looks
  const names = new Set(pulled.looks?.all.map(({ name }) => name))
  const missing = there?.all.filter(({ name }) => !names.has(name) && mapsInLook(store, on, name).length > 0) ?? []
  if (!there || missing.length === 0) return pulled
  return { ...pulled, looks: { ...there, all: [...missing, ...(pulled.looks?.all ?? [])] } }
}

/**
 * Keeps what the app made of a picture like it, while somebody draws on that picture: the pieces it painted beside it,
 * which are made of a line of it, and its other colours. What somebody drew there themselves is theirs and stays.
 */
export class MadeOfPicture {
  /** The picture all of it is made of. */
  private _picture: Picture | null

  constructor(
    private readonly _store: PullStore,
    private readonly _place: PiecePlace,
  ) {
    this._picture = pictureAt(_store, _place)?.picture ?? null
  }

  /** Something on the sheet changed. A friend may have made them anew. */
  look(): void {
    const on = pictureAt(this._store, this._place)
    const pulled = on && pullNow(on)
    const isLike = pulled && arePiecesOfApp(pulled) && !pulled.looks?.all.some(({ own }) => own)
    if (isLike) this._picture = on.picture
  }

  /** Make them like the picture is now. */
  keepUp(): void {
    const on = pictureAt(this._store, this._place)
    if (!on?.building || !on.more || !this._picture || isClear(on.picture)) return
    const before = pullNow({ ...on, picture: this._picture })
    if (!before) return
    const pulled = redrawn(before, on.picture)
    const now = picturesBeside(on)
    // As strokes, which a friend who draws in the same moment gets one by one.
    const changes = [...picturesOfPull(on, pulled)].flatMap(([id, picture]) => {
      const there = now.get(id)
      return there ? [[id, changeBetween(there, picture)] as const] : []
    })
    this._store.pictures.changeAll(on.spriteSetId, new Map(changes))
  }
}
