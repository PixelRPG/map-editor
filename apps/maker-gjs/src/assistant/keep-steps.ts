import { changeBetween, isSamePicture, type Picture, pictureOf, stepPixelsOf, stepRemarks } from '@pixelrpg/drawing'
import { isDrawnMovement, isReadyMovement, isSmallEnough, MOST_OWN_STEPS, type PictureMovement } from '@pixelrpg/engine'

import { readDeed } from '../services/figure-door.ts'
import { ownMovementOf, STEP_MS } from '../services/steps-in-game.ts'
import { hasDrawnSteps, isAsLeft, isStepsStep, movementAt } from '../services/steps-step.ts'
import { groundOf } from '../services/whole-ground.ts'
import type { Asked } from './asked.ts'
import { doneForFigure } from './keep-for-figure.ts'
import { type DrawnOver, gone, placeCalled, readOf, seenAt } from './keep-instead.ts'
import { movementWords, type Steps, stepWords, strips, stripWords } from './movement-words.ts'
import type { Paper } from './papers.ts'
import { type Answer, Refusal } from './tool.ts'
import type { Workbench } from './workbench.ts'

const LEAST_MS = 100
const MOST_MS = 10_000

/** Lets the picture `called` of the game move in the views of `paper`. */
export async function keptSteps(bench: Workbench, paper: Paper, called: string, asked: Asked): Promise<Answer> {
  const drawn = stepsOn(paper)
  const { name, place } = await placeCalled(bench, called, 'steps_of')
  const picture = readOf(bench, place) ?? gone(name)
  const before = movementAt(bench.store, place)
  if (before === undefined) {
    throw new Refusal(`"${name}" is a part of a larger picture, and that one moves as a whole.`)
  }
  // Steps that are pictures of the sheet are never the assistant's.
  if (hasStepsOfSomebody(bench, place, before) || isDrawnMovement(before)) throw new Refusal(`${somebodysSteps(name)}.`)
  checkFits(paper.name, drawn, name, picture)
  const all = [picture, ...drawn]
  const times = timesAsked(asked, all.length)
  const steps = all.map((one, at) => ({
    ms: times[at],
    pixels: stepPixelsOf(changeBetween(picture, one).cells, picture),
  }))
  const why = `"${name}" moves in the steps of the paper "${paper.name}", ${seenAt(bench, place)}`
  const moves = { before, after: ownMovementOf(steps, [before ?? undefined]) }
  const { said } = await doneForFigure(bench, why, { do: 'steps', place, moves })
  const shown: Steps = { name, pictures: all, order: all.map((_one, at) => ({ picture: at, ms: times[at] })) }
  return {
    text: [
      said,
      ...(isReadyMovement(before)
        ? [`They take the place of the ready-made "${movementWords(before)}"; undo brings it back.`]
        : []),
      ...onlyThisTile(bench, place),
      stepWords(shown),
      ...stepRemarks(all.map((one, at) => ({ picture: one, ms: times[at] }))).map((text) => `Look again: ${text}`),
      ...stripWords([shown], bench.pictures),
    ].join('\n'),
    pictures: strips([shown], bench.pictures),
  }
}

/** Whether a person drew the steps of a picture that moves like that `now`. What the assistant drew and nobody changed since is not theirs. */
export function hasStepsOfSomebody(
  { kept }: Workbench,
  place: DrawnOver['place'],
  now: PictureMovement | null,
): boolean {
  if (!hasDrawnSteps(now)) return false
  return !kept.names().some((name) => {
    const one = kept.find(name)
    const deed = 'back' in one ? readDeed(one.back) : null
    return deed?.do === 'take-back' && isStepsStep(deed.step) && isAsLeft(deed.step, place, now)
  })
}

/** Without the dot at its end. */
export const somebodysSteps = (name: string): string =>
  `Somebody drew steps for "${name}". Ask the person: if they choose "Stands still" for it on its drawing page, call again`

/** The views "1", "2", "3" of a paper, in their order. */
function stepsOn({ name, kind, views }: Paper): Picture[] {
  const names = Object.keys(views)
  const wanted = names.map((_one, at) => `${at + 1}`)
  const most = MOST_OWN_STEPS - 1
  if (kind !== 'picture' || names.length > most || wanted.some((one) => !Object.hasOwn(views, one))) {
    throw new Refusal(
      `steps_of takes a paper with the views "1", "2" and so on up to "${most}", one for each step, and "${name}" ` +
        `${kind === 'picture' ? `has ${names.join(', ')}` : `is a ${kind}`}. The picture itself is step 0 and needs none.`,
    )
  }
  return wanted.map((one) => pictureOf(views[one]))
}

function checkFits(paper: string, steps: readonly Picture[], name: string, picture: Picture): void {
  const sizeIn = ({ width, height }: { width: number; height: number }) => `${width}x${height}`
  const other = steps.findIndex((step) => sizeIn(step) !== sizeIn(picture))
  if (other >= 0) {
    throw new Refusal(
      `"${name}" is ${sizeIn(picture)}, and step ${other + 1} on "${paper}" is ${sizeIn(steps[other])}. ` +
        `Begin each with draw "from": "${name}".`,
    )
  }
  if (!isSmallEnough(picture)) throw new Refusal(`"${name}" is ${sizeIn(picture)}, and that is too large to move.`)
  if (steps.every((step) => isSamePicture(step, picture))) {
    throw new Refusal(`All steps on "${paper}" look as "${name}" does, so nothing would move.`)
  }
}

/** How long each step stays, the picture itself first. */
function timesAsked(asked: Asked, count: number): readonly number[] {
  const value = asked.has('ms') ? asked.value('ms') : STEP_MS
  const times: readonly unknown[] = Array.isArray(value) ? value : Array<unknown>(count).fill(value)
  const isTime = (ms: unknown): ms is number => Number.isInteger(ms) && Number(ms) >= LEAST_MS && Number(ms) <= MOST_MS
  if (times.length === count && times.every(isTime)) return times
  return asked.refuse(
    'ms',
    `has to be a whole number from ${LEAST_MS} to ${MOST_MS}, or a list of ${count} of them: for the picture itself, then ` +
      `for each step of the paper. It is ${JSON.stringify(value)}`,
  )
}

/** Of a ground the others stay as they are. */
function onlyThisTile({ store }: Workbench, place: DrawnOver['place']): string[] {
  const sheet = store.resource?.spriteSets.get(place.spriteSetId)
  const ground = sheet?.data && groundOf(sheet, place)
  return ground
    ? [`Only this tile of "${ground.name}" moves like that, as with "Only this tile" on its drawing page.`]
    : []
}
