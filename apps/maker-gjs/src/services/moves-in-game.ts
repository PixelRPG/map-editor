import { colourAt, joinedPicture, type Picture, withChange, withStep } from '@pixelrpg/drawing'
import {
  isDrawnMovement,
  isOwnMovement,
  isReadyMovement,
  movementOf,
  type OwnMovement,
  pictureStepAt,
  pictureSteps,
  pieceOfSprite,
  sameJsonValue,
  spriteOfPiece,
  terrainIndexOf,
  terrainPreviewSpriteIds,
  untilNextStep,
  withoutPixels,
} from '@pixelrpg/engine'
import type { ChosenMovement, Moment, MovesInGame } from '@pixelrpg/gjs'

import { type PicturePlace, type PiecePlace, tilesOf } from './picture-edits.ts'
import type { ProjectStore } from './project-store.ts'
import { searchedPictures } from './starter-names.ts'
import { groundOf, movingAlong, sayingAll, type TileMoves } from './whole-ground.ts'

type Place = PicturePlace | PiecePlace

export type MovesStore = Pick<ProjectStore, 'pictures' | 'sheets' | 'resource'>

/** Steps of many different lengths would go on for ever until they meet again. */
const MOST_MOMENTS = 64
const HERE = { x: 0, y: 0 }

/**
 * How a picture of the game moves, for the drawing page. `undefined` for some tiles of a larger picture: that one
 * moves as a whole, and its first tile says how.
 */
export function movesInGame(store: MovesStore, place: Place): MovesInGame | undefined {
  const tiles = saidByTiles(store, place)
  if (!tiles) return undefined
  const ground = alongWithGround(store, place, () => tiles.now())
  // Kept for as long as the page is open, so that looking at a ready-made way loses nothing.
  let drawn: TileMoves = []
  const read = (): ChosenMovement => {
    const moves = tiles.now()
    const [first] = moves
    if (isReadyMovement(first)) return { way: first.way, speed: first.speed ?? 'usual' }
    if (!isOwnMovement(first) && !moves.some(isDrawnMovement)) return { way: 'still', speed: 'usual' }
    drawn = moves
    return { way: 'own', speed: 'usual' }
  }
  return {
    read,
    own() {
      read()
      const [first] = drawn
      return isOwnMovement(first) ? momentsOfOwn(store, place, first) : momentsOfDrawn(store, place, drawn)
    },
    choose(movement) {
      const after = movement.way === 'own' ? drawn : sayingAll(tilesOf(place), movement)
      changeMoves(store, place, [{ place, after }, ...(ground?.alsoFor(movement) ?? [])])
    },
    ground: ground && {
      name: ground.name,
      isOwn: ground.isOwn,
      isWhole: ground.isWhole,
      sample: ground.sample,
      standing: ground.standing,
      setWhole: (isWhole) => void changeMoves(store, place, ground.setWhole(isWhole, read())),
    },
  }
}

/** What the tiles of a whole picture say about how it moves, and the one way to say something else. */
export function saidByTiles(store: MovesStore, place: Place) {
  if (!isWhole(store, place)) return null
  return {
    now: () => saidNow(store, place),
    /** Refused once a friend chose something else. */
    change: (after: TileMoves): boolean => changeMoves(store, place, [{ place, after }]),
  }
}

function saidNow({ resource }: MovesStore, place: Place): TileMoves {
  const sheet = resource?.spriteSets.get(place.spriteSetId)?.data
  return tilesOf(place).map((id) => movementOf(sheet, id) ?? undefined)
}

/** What a picture is to say from now on. */
interface Said {
  readonly place: Place
  readonly after: TileMoves
}

/** What is drawn in the steps is no choice. */
const isSaid = (one: TileMoves, other: TileMoves): boolean =>
  sameJsonValue(one.map(withoutPixels), other.map(withoutPixels))

/**
 * Let pictures of a sheet move in another way: one step of the Undo of each of them, and of the one at `page` also
 * where only its neighbours change. It takes back those that are still as one left them, for what a friend chose since
 * is theirs.
 */
function changeMoves(store: MovesStore, page: Place, wanted: readonly Said[]): boolean {
  const { spriteSetId } = page
  const changes = wanted
    .map((one) => ({ ...one, before: saidNow(store, one.place) }))
    .filter(({ before, after }) => !isSaid(before, after))
  const write = (all: readonly Said[]) =>
    store.sheets.setMovement(
      spriteSetId,
      new Map(all.flatMap(({ place, after }) => tilesOf(place).map((id, at) => [id, after[at]] as const))),
    )
  if (changes.length === 0) return false
  const left = new Map(changes.map(({ place, after }) => [place, after]))
  const stillOurs = () => changes.filter(({ place }) => isSaid(saidNow(store, place), left.get(place) ?? []))
  const spriteIds = [...new Set([page, ...changes.map(({ place }) => place)].flatMap(tilesOf))]
  // First the step, for an open page asks for it as soon as it hears of the change. Where nothing is written, it is none.
  store.pictures.addStep(
    { spriteSetId, spriteIds, columns: 1 },
    {
      canSwitch: () => stillOurs().length > 0,
      switch(isOn) {
        const next = stillOurs().map(({ place, before, after }) => ({ place, after: isOn ? after : before }))
        const isDone = write(next)
        if (isDone) for (const { place, after } of next) left.set(place, after)
        return isDone
      },
    },
  )
  return write(changes)
}

/** The rest of the ground that the picture is a piece of, and whether it goes along. */
function alongWithGround(store: MovesStore, page: Place, now: () => TileMoves) {
  const sheet = store.resource?.spriteSets.get(page.spriteSetId)
  const ground = sheet?.data && groundOf(sheet, page)
  if (!ground) return undefined
  const { name, isOwn, others } = ground
  let isWhole = isAsTheRest(
    now(),
    others.map((place) => saidNow(store, place)),
  )
  /** What those that went along said by themselves, and what they say since. */
  const along = new Map<Place, { readonly alone: TileMoves; readonly after: TileMoves }>()
  const all = (movement: ChosenMovement): readonly Said[] => {
    // To stand still is the same for every picture, and steps somebody drew are for the one they were drawn on.
    const pictures = isWhole && movement.way !== 'own' ? (store.pictures.readAll(others) ?? []) : []
    return pictures.map((picture, at) => {
      const place = others[at]
      const said = saidNow(store, place)
      const { after } = movingAlong(picture, said, movement, isOwn)
      const before = along.get(place)
      along.set(place, { alone: before && isSaid(before.after, said) ? before.alone : said, after })
      return { place, after }
    })
  }
  return {
    name,
    isOwn,
    isWhole: () => isWhole,
    sample: () => sampleOf(store, page),
    standing: () => others.filter((place) => !saidNow(store, place).some(Boolean)).length,
    alsoFor: all,
    /** What has to change for it. Left alone, the others are again what they were, except where somebody chose since. */
    setWhole(wanted: boolean, movement: ChosenMovement): readonly Said[] {
      if (wanted === isWhole) return []
      isWhole = wanted
      if (isWhole) return all(movement)
      const back = [...along].filter(([place, { after }]) => isSaid(after, saidNow(store, place)))
      along.clear()
      return back.map(([place, { alone }]) => ({ place, after: alone }))
    },
  }
}

/** Whether a piece of a ground does what the others do. The sand around a pond stands still, and that counts for nothing. */
function isAsTheRest(own: TileMoves, others: readonly TileMoves[]): boolean {
  const moving = others.filter((moves) => moves.some(Boolean))
  if (moving.length === 0) return !own.some(Boolean)
  const same = moving.filter((moves) => isSaid(moves, own))
  return same.length * 2 > moving.length
}

/** Three by three pictures of the ground, as its brush lays them. */
function sampleOf({ resource, pictures }: MovesStore, page: Place): readonly (Picture | null)[] {
  const { spriteSetId } = page
  const sheet = resource?.spriteSets.get(spriteSetId)?.data
  const terrain = sheet && terrainIndexOf(sheet).get(tilesOf(page)[0])
  const ids = terrain ? terrainPreviewSpriteIds(terrain) : []
  const read = pictures.readTiles({ spriteSetId, spriteIds: ids.filter((id) => id !== null), columns: 1 })
  let at = 0
  return read ? ids.map((id) => (id === null ? null : read[at++])) : []
}

function momentsOfOwn({ pictures }: MovesStore, place: Place, { steps }: OwnMovement) {
  const picture = pictures.read(place)
  return picture ? steps.map((step): Moment => ({ picture: withStep(picture, step), ms: step.duration })) : []
}

/** Its very tiles and in their order: what is said for them would otherwise change how another picture moves. */
function isWhole({ resource }: MovesStore, place: Place): boolean {
  const sheet = resource?.spriteSets.get(place.spriteSetId)
  if (!sheet?.data) return false
  const ids = tilesOf(place)
  const data = searchedPictures({ data: sheet.data, path: sheet.path })
  const inPiece = pieceOfSprite(data, ids[0])
  if (!inPiece) return ids.length === 1
  const { piece } = inPiece
  const { columns, rows } = piece
  const own = Array.from({ length: columns * rows }, (_, at) =>
    spriteOfPiece(data, piece, at % columns, Math.floor(at / columns)),
  )
  return sameJsonValue(own, ids) && (!('columns' in place) || place.columns === columns)
}

/** The whole picture each time one of its tiles takes another step. */
export function momentsOfDrawn({ pictures }: MovesStore, place: Place, moves: TileMoves): readonly Moment[] {
  const ids = tilesOf(place)
  const tiles = ids.map((id, at) => {
    const now = moves[at]
    const frames = isDrawnMovement(now) ? now.frames : [{ spriteId: id, duration: Number.POSITIVE_INFINITY }]
    return { frames, steps: pictureSteps(frames, 'together') }
  })
  const moving = tiles.flatMap(({ frames, steps }) => (frames.length > 1 ? [steps] : []))
  const loopMs = Math.max(0, ...moving.map((steps) => steps.loopMs))
  const moments: Moment[] = []
  for (let ms = 0; ms < loopMs && moments.length < MOST_MOMENTS; ) {
    const shown = tiles.map(({ frames, steps }) => frames[pictureStepAt(steps, ms, HERE)])
    const read = pictures.readTiles({
      spriteSetId: place.spriteSetId,
      spriteIds: shown.map(({ spriteId }) => spriteId),
      columns: 1,
    })
    if (!read) return []
    const turned = read.map((tile, at) => (shown[at].mirrored ? turnedRound(tile) : tile))
    const next = Math.min(loopMs - ms, ...moving.map((steps) => untilNextStep(steps, ms)))
    moments.push({ picture: joinedPicture(turned, 'columns' in place ? place.columns : 1), ms: next })
    ms += next
  }
  return moments
}

/** Not by way of letters, of which there may be too few for its colours. */
const turnedRound = (picture: Picture): Picture =>
  withChange(picture, {
    cells: Array.from({ length: picture.width * picture.height }, (_, at) => {
      const [x, y] = [at % picture.width, Math.floor(at / picture.width)]
      return [x, y, colourAt(picture, picture.width - 1 - x, y)]
    }),
  })
