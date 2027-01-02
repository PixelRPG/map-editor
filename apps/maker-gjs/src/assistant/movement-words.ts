import { changeBetween, contactSheet, type MovingSpeed, type Picture, sideBySide } from '@pixelrpg/drawing'
import { isReadyMovement, type PictureMovement } from '@pixelrpg/engine'
import { type ChosenMovement, type Moment, readyMoments, waysOf } from '@pixelrpg/gjs/picture-moves'

import { movesInGame } from '../services/moves-in-game.ts'
import { isOwnGrounds } from '../services/own-ground-ids.ts'
import type { PicturePlace, PiecePlace } from '../services/picture-edits.ts'
import type { Pictures } from './tool.ts'
import type { Workbench } from './workbench.ts'

/** So many steps stand beside each other before the next row begins. */
const PER_ROW = 6
/** Of more movements than these a model would see none well. */
const MOST_STRIPS = 4
const LONGEST: Readonly<Record<Exclude<Pictures, 'none'>, number>> = { small: 512, full: 1024 }
const LARGEST_SCALE = 6

/** How a picture moves: each picture once, the one that stands still first, and the order they come in. */
export interface Steps {
  readonly name: string
  readonly pictures: readonly Picture[]
  readonly order: readonly { readonly picture: number; readonly ms: number }[]
}

export function stepsFrom(name: string, picture: Picture, moments: readonly Moment[]): Steps {
  const pictures = [picture]
  const order: { picture: number; ms: number }[] = []
  for (const moment of moments) {
    const known = pictures.findIndex((one) => one === moment.picture || isSame(one, moment.picture))
    const next = known < 0 ? pictures.push(moment.picture) - 1 : known
    const last = order.at(-1)
    if (last?.picture === next) last.ms += moment.ms
    else order.push({ picture: next, ms: moment.ms })
  }
  return { name, pictures, order }
}

const isSame = (one: Picture, other: Picture) => changeBetween(one, other).cells.length === 0

/** How many pixels of it are different in some step. */
export const pixelsMoved = ({ pictures: [still, ...others] }: Steps): number =>
  new Set(others.flatMap((one) => changeBetween(still, one).cells.map(([x, y]) => `${x},${y}`))).size

/** The steps for whoever cannot look at them: what is different in each, when it comes and for how long. */
export function stepWords({ name, pictures, order }: Steps): string {
  const [still, ...others] = pictures
  const each = others.map((picture, i) => `${i + 1} ${differenceIn(still, picture)}`)
  const all = order.reduce((sum, { ms }) => sum + ms, 0)
  return (
    `${name}, one after the other: ${order.map(({ picture, ms }) => `${picture} for ${seconds(ms)}`).join(', ')}; ` +
    `${seconds(all)} for all. 0 is the picture as it is drawn. To that, ${each.join('; ')}.`
  )
}

function differenceIn(still: Picture, step: Picture): string {
  const { cells } = changeBetween(still, step)
  if (cells.length === 0) return 'is the same'
  const [xs, ys] = [cells.map(([x]) => x), cells.map(([, y]) => y)]
  const span = (all: readonly number[]) => [...new Set([Math.min(...all), Math.max(...all)])].join('-')
  return `differs in ${cells.length} ${cells.length === 1 ? 'pixel' : 'pixels'}, row ${span(ys)} column ${span(xs)}`
}

const seconds = (ms: number) => `${Number((ms / 1000).toFixed(1))} s`

/** The steps side by side from 0 on, a strip for each movement. */
export function strips(all: readonly Steps[], pictures: Pictures): readonly Picture[] {
  if (pictures === 'none' || all.length === 0) return []
  const longest = LONGEST[pictures]
  const shown = all.slice(0, MOST_STRIPS).map(({ pictures: steps }) => {
    const rows = Array.from({ length: Math.ceil(steps.length / PER_ROW) }, (_, i) =>
      steps.slice(i * PER_ROW, (i + 1) * PER_ROW),
    )
    const { width } = contactSheet(rows, { scale: 1 })
    return contactSheet(rows, { scale: Math.max(1, Math.min(LARGEST_SCALE, Math.floor(longest / width))) })
  })
  return [sideBySide(shown, longest)]
}

/** What the strips show, for whoever gets them. */
export function stripWords(all: readonly Steps[], pictures: Pictures): string[] {
  if (pictures === 'none' || all.length === 0) return []
  const names = all.slice(0, MOST_STRIPS).map(({ name }) => name)
  return [`In the picture are the steps of ${names.join(', then of ')}, side by side from 0 on.`]
}

const HOW_FAST: Readonly<Record<MovingSpeed, string>> = { slow: ' slowly', usual: '', fast: ' fast' }

export function chosenWords({ way, speed }: ChosenMovement): string {
  if (way === 'still') return 'stands still'
  return way === 'own' ? 'moves in steps somebody drew' : `${way}${HOW_FAST[speed]}`
}

/** The same for what a picture says in the file. */
export function movementWords(moves: PictureMovement | undefined): string {
  if (isReadyMovement(moves)) return chosenWords({ way: moves.way, speed: moves.speed ?? 'usual' })
  return chosenWords({ way: moves ? 'own' : 'still', speed: 'usual' })
}

/** What can be said in `moves` of this picture, the likeliest first, as the cards of the drawing page have it. */
export function couldWords(picture: Picture, spriteSetId?: string): string {
  const ways = waysOf(picture, spriteSetId !== undefined && isOwnGrounds(spriteSetId)).map(({ way }) => way)
  return ways.length > 0 ? ways.join(', ') : 'nothing'
}

/** How a picture of the game moves now, and its steps; `null` for some tiles of a larger one. */
export function movesNow(bench: Workbench, name: string, place: PicturePlace | PiecePlace) {
  const moves = movesInGame(bench.store, place)
  const picture = bench.store.pictures.read(place)
  if (!moves || !picture) return null
  const now = moves.read()
  const isReady = now.way !== 'still' && now.way !== 'own'
  const moments = now.way === 'own' ? moves.own() : isReady ? readyMoments(picture, now.way, now.speed) : []
  return { now, picture, steps: moments.length > 0 ? stepsFrom(name, picture, moments) : null }
}
