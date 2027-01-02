import { MOVING_SPEEDS, MOVING_WAYS, type MovingSpeed, type MovingWay } from '@pixelrpg/drawing'
import {
  isDrawnMovement,
  isOwnMovement,
  isReadyMovement,
  type PictureMovement,
  sameJsonValue,
  type SpriteSetResource,
  terrainIndexOf,
} from '@pixelrpg/engine'
import type { ChosenMovement } from '@pixelrpg/gjs/picture-moves'

import { type PicturePlace, type PiecePlace, tilesOf } from '../../services/picture-edits.ts'
import type { ProjectStore } from '../../services/project-store.ts'
import { searchedPictures } from '../../services/starter-names.ts'
import { isOwnGrounds } from '../../services/own-ground-ids.ts'
import { movingAlong, picturesOf } from '../../services/whole-ground.ts'
import type { Asked } from '../asked.ts'
import { chosenWords, couldWords, movementWords, pixelsMoved, type Steps, stepsFrom } from '../movement-words.ts'
import { somebodysSteps } from '../keep-steps.ts'
import { numbersOf } from '../picture-names.ts'
import type { Later } from './difference.ts'
import { eachOf, refuse } from './faults.ts'
import type { Sheets } from './map-canvas.ts'
import { namesLike } from './near-words.ts'
import type { ChangeKind, Work } from './work.ts'

/** What tiles of a sheet say from now on about how they move. */
export interface MoveChange {
  readonly spriteSetId: string
  /** What they are called, "garden:Pond". */
  readonly name: string
  /** Without `before` or `after` it stands still. */
  readonly tiles: readonly {
    readonly id: number
    readonly before?: PictureMovement
    readonly after?: PictureMovement
  }[]
}

/** All pictures somebody meant by one name. */
interface Meant {
  readonly name: string
  readonly sheet: SpriteSetResource
  readonly places: readonly (PicturePlace | PiecePlace)[]
}

/** Lets pictures of the game move by themselves, wherever they are shown. */
export const picture: ChangeKind = {
  itself: '"garden:Sunflower", "garden#180" or a list of them',
  fields: {
    moves: `${MOVING_WAYS.join(', ')}: a ready-made way, worked out from the picture itself, also after somebody drew on it. false and it stands still`,
    speed: `${MOVING_SPEEDS.join(', ')}; without it ${MOVING_SPEEDS[1]}. Alone for what moves already`,
  },
  about: [
    'A name means all that is called so on the sheet, a ground with all its edges: "garden:Pond" is 50 pictures, and one call is enough.',
    'It moves wherever one sees it, on every map. look_at_pictures says what a picture can do; only_try shows the steps before anything is changed.',
  ],
  example: { picture: ['garden:Sunflower', 'forest:Reeds'], moves: 'sways', speed: 'slow' },
  begin(asked, work) {
    const at = asked.nameOf('picture')
    const names = asked.texts('picture') ?? []
    if (names.length === 0) asked.refuse('picture', 'is empty: say which, as "garden:Sunflower"')
    const way = wayAsked(asked)
    const speed = asked.oneOf('speed', MOVING_SPEEDS)
    if (way === undefined && !speed) asked.refuse('moves', `is missing: ${MOVING_WAYS.join(', ')} or false`)
    if (way === 'still' && speed) asked.refuse('speed', 'is for what moves')
    return () => void eachOf(names, (name) => letMove(meantBy(name, at, work), { way, speed }, at, work))
  },
}

function wayAsked(asked: Asked): MovingWay | 'still' | undefined {
  return asked.value('moves') === false ? 'still' : asked.oneOf('moves', MOVING_WAYS)
}

/** `way` is missing where only the speed is another one. */
interface Wanted {
  readonly way?: MovingWay | 'still'
  readonly speed?: MovingSpeed
}

function letMove({ name, sheet, places: meant }: Meant, wanted: Wanted, at: string, work: Work): void {
  const { names, pictures } = work
  const { draft } = names
  const { spriteSetId } = meant[0]
  const said = new Map(sheet.data.sprites.map(({ id, moves }) => [id, moves]))
  const isTheirs = (place: PicturePlace | PiecePlace) =>
    work.hasStepsOfSomebody(place, saidBy(tilesOf(place).map((id) => said.get(id))) ?? null)
  const [theirs, places] = [meant.filter(isTheirs), meant.filter((place) => !isTheirs(place))]
  if (places.length === 0) refuse(at, somebodysSteps(name))
  const taken = new Set(draft.moves.flatMap((one) => (one.spriteSetId === spriteSetId ? one.tiles : [])).map(tileId))
  const seen = pictures(places) ?? refuse(at, `the pictures of "${spriteSetId}" cannot be read`)
  const each = places.map((place, i) => {
    const ids = tilesOf(place)
    if (ids.some((id) => taken.has(id))) return refuse(at, `"${name}" is in this call twice`)
    const moves = ids.map((id) => said.get(id))
    const now = saidBy(moves)
    const movement =
      chosenFor(now, wanted) ??
      refuse(at, `"${name}" ${movementWords(now)}, and a speed is for a ready-made way: say with "moves" which`)
    return { ids, movement, picture: seen[i], ...movingAlong(seen[i], moves, movement, isOwnGrounds(spriteSetId)) }
  })
  const [{ movement }] = each
  const moving = movement.way === 'still' ? each : each.filter(({ moments }) => moments.length > 0)
  if (moving.length === 0) refuse(at, cannotWords(name, movement, couldWords(each[0].picture, spriteSetId)))
  const tiles = each.flatMap(({ ids, after: all }) =>
    all.flatMap((after, i) => {
      const before = said.get(ids[i])
      return sameJsonValue(before, after) ? [] : [{ id: ids[i], ...(before && { before }), ...(after && { after }) }]
    }),
  )
  if (tiles.length > 0) draft.moves.push({ spriteSetId, name, tiles })
  if (theirs.length > 0) {
    const numbers = numbersOf(theirs.map((place) => tilesOf(place)[0]))
    draft.notes.push(`Of "${name}" these stay as they are: ${numbers}. Somebody drew steps for them.`)
  }
  const still = each.filter((one) => !moving.includes(one)).map(({ ids }) => ids[0])
  if (still.length > 0) {
    draft.notes.push(`Of "${name}" nothing ${movement.way} in ${numbersOf(still)}: no such thing is in these pictures.`)
  }
  const most = mostMoved(moving.map((one) => stepsFrom(`${spriteSetId}#${one.ids[0]}`, one.picture, one.moments)))
  if (most) draft.moving.push(most)
}

/** The first tile speaks for a whole picture, unless somebody drew steps for some of them. */
const saidBy = (tiles: readonly (PictureMovement | undefined)[]) =>
  isReadyMovement(tiles[0]) || isOwnMovement(tiles[0]) ? tiles[0] : tiles.find(isDrawnMovement)

const tileId = ({ id }: { readonly id: number }) => id

/** Of a pond the open water says more than one of its corners. */
function mostMoved(all: readonly Steps[]): Steps | undefined {
  const counted = all.map((steps) => ({ steps, moved: steps.order.length > 0 ? pixelsMoved(steps) : 0 }))
  const best = counted.reduce((most, next) => (next.moved > most.moved ? next : most))
  return best.moved > 0 ? best.steps : undefined
}

/** `null` where only the speed was said of something that does not move in a ready-made way. */
function chosenFor(now: PictureMovement | undefined, { way, speed }: Wanted): ChosenMovement | null {
  if (way) return { way, speed: speed ?? 'usual' }
  return isReadyMovement(now) ? { way: now.way, speed: speed ?? 'usual' } : null
}

const cannotWords = (name: string, movement: ChosenMovement, could: string) =>
  `nothing in "${name}" ${chosenWords({ ...movement, speed: 'usual' })}. What it can do: ${could}`

/** `"garden:Pond"`, `"garden#180"`, or a name alone where one sheet has it. */
function meantBy(called: string, at: string, { sheets }: Work): Meant {
  const text = called.trim()
  const all = [...sheets.values()].filter(({ data }) => data && data.kind !== 'character')
  const [, sheetId, sign, rest = ''] = /^([^#:]+)([#:])(.+)$/.exec(text) ?? []
  const word = sign ? rest.trim() : text
  const named = sign ? all.filter(({ data }) => isSame(data.id, sheetId)) : all
  if (named.length === 0) {
    const ids = all.map(({ data }) => data.id)
    return refuse(
      at,
      `there is no sheet "${sheetId}" with pictures. Sheets: ${namesLike(sheetId, ids)}. A figure moves with its walk`,
    )
  }
  const found = named.flatMap((sheet) => {
    const ids =
      sign === '#' ? sheet.data.sprites.map(tileId).filter((id) => id === Number(word)) : calledSo(sheet, word)
    return ids.length > 0 ? [{ sheet, ids }] : []
  })
  const [first, ...others] = found
  if (!first) {
    const known = named.flatMap(({ data, path }) =>
      searchedPictures({ data, path }).sprites.flatMap(({ name }) => name ?? []),
    )
    return refuse(at, `no picture is "${called}". There are: ${namesLike(word, known)}`)
  }
  if (others.length > 0) {
    return refuse(
      at,
      `several sheets have "${called}". Say which: ${found.map(({ sheet }) => `"${sheet.data.id}:${word}"`).join(', ')}`,
    )
  }
  return { name: sign ? text : `${first.sheet.data.id}:${word}`, sheet: first.sheet, places: placesOf(first, at) }
}

/** The tiles of a ground of that name, and every picture that has it. */
function calledSo({ data, path }: SpriteSetResource, word: string): number[] {
  const grounds = terrainIndexOf(data)
  return searchedPictures({ data, path })
    .sprites.filter(({ id, name = '' }) => isSame(name, word) || isSame(grounds.get(id)?.name ?? '', word))
    .map(tileId)
}

/** Each picture once, one of several tiles whole. */
function placesOf({ sheet, ids }: { sheet: SpriteSetResource; ids: readonly number[] }, at: string): Meant['places'] {
  const { places, tooLarge } = picturesOf(sheet, sheet.data.id, ids)
  if (tooLarge.length > 0) {
    return refuse(at, `"${sheet.data.id}#${tooLarge[0]}" is a part of a picture that is too large to move`)
  }
  return places.length > 0 ? places : refuse(at, 'names no picture')
}

const isSame = (one: string, other: string) => one.toLowerCase() === other.toLowerCase()

/** The same in the game, for friends as well. */
export const changeMoves = (store: ProjectStore, { spriteSetId, tiles }: MoveChange): unknown =>
  store.sheets.setMovement(spriteSetId, new Map(tiles.map(({ id, after }) => [id, after])))

/** What takes `change` back. `later` hears of it where somebody chose something else since, or the picture is gone. */
export function movesTakenBack(change: MoveChange, sheets: Sheets, later: Later): MoveChange {
  const sprites = new Map(sheets.get(change.spriteSetId)?.data?.sprites.map((sprite) => [sprite.id, sprite]))
  const isLeft = change.tiles.every(({ id, after }) => sprites.has(id) && sameJsonValue(sprites.get(id)?.moves, after))
  if (!isLeft) later(`how ${change.name} moves`)
  return {
    ...change,
    tiles: change.tiles.map(({ id, before, after }) => ({
      id,
      ...(after && { before: after }),
      ...(before && { after: before }),
    })),
  }
}

/** `garden:Pond flows, 50 pictures`. */
export function movesTold({ name, tiles }: MoveChange): string {
  // The other tiles of a large picture say nothing, for the first one speaks for them.
  const speaking = tiles.filter(({ after }) => after)
  const ways = [
    ...new Set((speaking.length > 0 ? speaking : tiles.slice(0, 1)).map(({ after }) => movementWords(after))),
  ]
  return `${name} ${ways.join(' or ')}${speaking.length > 1 ? `, ${speaking.length} pictures` : ''}`
}
