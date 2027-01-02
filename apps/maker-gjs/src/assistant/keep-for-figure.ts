import { CLEAR, pictureOf, sizeOf } from '@pixelrpg/drawing'
import {
  type AnimationFrame,
  type CharacterAnimation,
  type Facing,
  pictureKey,
  SHOWN_ANIMATIONS,
} from '@pixelrpg/engine'
import { pngOf, textureOf } from '@pixelrpg/gjs/drawing-picture'

import { listCharacterViewModels } from '../services/cast-controller-view-model.ts'
import {
  type AssistantStep,
  type FigureDeed,
  type FigureOutcome,
  readDeed,
  writtenDeed,
} from '../services/figure-door.ts'
import type { FigurePictures, FigureStep } from '../services/figure-pictures.ts'
import { isPointsStep } from '../services/figure-points-step.ts'
import { isStepsStep } from '../services/steps-step.ts'
import { NumberedFiles } from './numbered-files.ts'
import type { DrawnOver } from './keep-instead.ts'
import type { LargeStep } from './keep-large.ts'
import type { Paper } from './papers.ts'
import { sideNotes, usualFrames, usualSteps } from './raised-arms.ts'
import { stepsProblem } from './steps-problems.ts'
import { type Answer, Refusal } from './tool.ts'
import { cellOf, type SheetOfGame, type Workbench } from './workbench.ts'

/** What one call gave a figure or a picture, or took from it. */
export interface KeptDeed {
  readonly why: string
  /** What takes it back, as {@link writtenDeed} writes it. */
  readonly back: string
}

/** The last pictures the assistant gave a game and can take back, beside the game. */
export class KeptPictures extends NumberedFiles<KeptDeed | DrawnOver | LargeStep> {
  protected readonly letter = 'k'
  protected readonly kind = {
    name: 'step with pictures',
    madeBy: '"keep_picture" with "figure", "instead_of" or "steps_of", or for a picture of several tiles,',
  }
}

const STEP_MS = 200

/** Gives the figure `id` the views of `paper`, which say what they show. */
export async function keptForFigure(bench: Workbench, paper: Paper, id: string): Promise<Answer> {
  const sheet = await figureCalled(bench, id)
  const roles = rolesOn(paper)
  checkPictures(paper, sheet)
  const pictures = picturesFor(paper, sheet, roles)
  const names = pictures.animations.map((animation) => animation.id)
  const why = `New pictures for ${id}: ${names.join(', ')}`
  const drawn = names.flatMap((name) => /^carry-(?:walk-)?(\w+)$/.exec(name)?.[1] ?? []) as Facing[]
  const text = [
    (await doneForFigure(bench, why, { do: 'add', pictures })).said,
    ...(drawn.length > 0 ? carryNotes(bench, sheet, drawn) : []),
    ...(paper.points
      ? ['Where its hand and head are is as it was: the figure has its own. "points" without a paper changes that.']
      : []),
  ]
  return { text: text.join('\n') }
}

/** Takes back what a figure got as `name`. */
export async function figureStepBack(bench: Workbench, { why, back }: KeptDeed, name: string): Promise<Answer> {
  const deed = readDeed(back)
  if (!deed) throw new Refusal(`"${name}" cannot be read any more.`)
  // Read before they are gone, to give them back once more.
  const again = deed.do === 'take-back' ? await againOf(bench, deed.step) : null
  return { text: (await doneForFigure(bench, `Taken back: ${why}`, deed, again, name)).said }
}

/** What does once more what `step` did. */
async function againOf(bench: Workbench, step: AssistantStep): Promise<FigureDeed | null> {
  if (isStepsStep(step)) return { do: 'steps', ...step }
  if (isPointsStep(step)) return { do: 'points', spriteSetId: step.spriteSetId, points: step.points.after }
  const pictures = await picturesOf(bench, step)
  return pictures && { do: 'add', pictures }
}

/**
 * Does `deed`, keeps how to take it back and says so. `again`: what does once more what was taken back;
 * `name`: of the step that is taken back.
 */
export async function doneForFigure(
  bench: Workbench,
  why: string,
  deed: FigureDeed,
  again: FigureDeed | null = null,
  name?: string,
): Promise<{ readonly said: string; readonly step: AssistantStep | null }> {
  const outcome = await bench.game.forFigure(deed)
  if ('problem' in outcome) throw new Refusal(problemWords(outcome.problem, deed, name))
  const { step } = outcome
  const back = step ? ({ do: 'take-back', step } as const) : again
  if (!back) return { said: `${why}.`, step }
  try {
    const kept = bench.kept.keep({ why, back: writtenDeed(back) })
    return { said: `${why}. Done as ${kept}; {"undo": "${kept}"} takes it back.`, step }
  } catch (error) {
    // It has to be all or nothing: what cannot be taken back is not left in the game.
    await bench.game.forFigure(back)
    throw error
  }
}

function idOf(deed: FigureDeed): string {
  if (deed.do === 'points') return deed.spriteSetId
  const about = deed.do === 'add' ? deed.pictures : deed.do === 'steps' ? deed : deed.step
  return 'place' in about ? about.place.spriteSetId : about.spriteSetId
}

export async function figureCalled(bench: Workbench, id: string): Promise<SheetOfGame> {
  const sheet = await bench.sheet(id)
  if (sheet?.data.kind === 'character') return sheet
  const figures = [...(bench.store.resource?.spriteSets ?? [])].flatMap(([one, { data }]) =>
    data?.kind === 'character' ? [one] : [],
  )
  throw new Refusal(`figure is "${id}", and there is no such figure. There are: ${figures.join(', ') || 'none'}.`)
}

/** The numbers of the views by the animation they belong to: the steps in their order, one alone for a standing picture. */
type Roles = ReadonlyMap<string, readonly number[]>

function rolesOn({ name, views }: Paper): Roles {
  const parsed = Object.keys(views).map((view, i) => {
    const [, role = view, step] = SHOWN_ANIMATIONS.includes(view) ? [] : (/^(.+)-([1-9])$/.exec(view) ?? [])
    return { view, role, step: Number(step ?? 0), i }
  })
  const strange = parsed.filter(({ role }) => !SHOWN_ANIMATIONS.includes(role))
  if (strange.length > 0) {
    throw new Refusal(
      `"${name}" has ${strange.map(({ view }) => `"${view}"`).join(', ')}. For a figure each view says what it shows: ` +
        `${SHOWN_ANIMATIONS.join(', ')}; the steps of a walk with a number, as carry-walk-down-1. ` +
        'make_set "carry" makes such a paper.',
    )
  }
  const roles = Map.groupBy(parsed, ({ role }) => role)
  return new Map(
    [...roles].map(([role, own]) => [role, own.toSorted((a, b) => a.step - b.step).map(({ i }) => i)] as const),
  )
}

function checkPictures({ name, views }: Paper, { id, data: { spriteWidth, spriteHeight } }: SheetOfGame): void {
  for (const [view, drawing] of Object.entries(views)) {
    const { width, height } = sizeOf(drawing)
    if (width !== spriteWidth || height !== spriteHeight) {
      throw new Refusal(
        `The pictures of ${id} are ${spriteWidth}x${spriteHeight}, and "${name}/${view}" is ${width}x${height}. ` +
          `Take a picture of the figure to begin with: draw with "from": "${id}/down".`,
      )
    }
    if (drawing.rows.every((row) => row === CLEAR.repeat(width))) throw new Refusal(`"${name}/${view}" is empty.`)
  }
}

function picturesFor({ views }: Paper, sheet: SheetOfGame, roles: Roles): FigurePictures {
  // Above all that are there, so no number can mean two pictures. The sheet gives them others.
  const first = Math.max(-1, ...sheet.data.sprites.map(({ id }) => id)) + 1
  const pictures = Object.values(views).map((drawing, i) => ({
    id: first + i,
    png: pngOf(textureOf(pictureOf(drawing))) ?? notStored(),
  }))
  const animations = [...roles].map(([role, own]): CharacterAnimation => {
    const steps = own.map((i): AnimationFrame => ({ spriteId: first + i, duration: STEP_MS }))
    return { id: role, frames: framesOf(role, steps, standingFor(role, sheet, roles, first), sheet) }
  })
  return { spriteSetId: sheet.id, animations, pictures }
}

/** The picture between the steps of `role`: a new one, or one the figure has. */
function standingFor(role: string, { data }: SheetOfGame, roles: Roles, first: number): AnimationFrame | null {
  const name = role.replace(/^carry-walk-/, 'carry-').replace(/^walk-/, 'idle-')
  if (name === role) return null
  const [own] = roles.get(name) ?? []
  if (own !== undefined) return { spriteId: first + own, duration: STEP_MS }
  return data.characterAnimations?.find(({ id }) => id === name)?.frames[0] ?? null
}

/** The steps as the figure usually sets its feet; where it has others, one after the other with standing between. */
function framesOf(
  role: string,
  steps: readonly AnimationFrame[],
  standing: AnimationFrame | null,
  { data }: SheetOfGame,
): AnimationFrame[] {
  if (!standing) return [...steps]
  const facing = role.slice(role.lastIndexOf('-') + 1) as Facing
  const usual = usualSteps(data, facing).map(pictureKey)
  if (usual.length !== steps.length) return steps.flatMap((step) => [step, { ...standing, duration: STEP_MS }])
  return usualFrames(data, facing, true).map((frame) => {
    const step = usual.indexOf(pictureKey(frame))
    return { ...(step < 0 ? standing : steps[step]), duration: frame.duration }
  })
}

function carryNotes({ store }: Workbench, sheet: SheetOfGame, drawn: readonly Facing[]): string[] {
  const all = sheet.data.characterAnimations ?? []
  const before = all.flatMap(({ id }) => /^carry-(?:walk-)?(\w+)$/.exec(id)?.[1] ?? []) as Facing[]
  const isPlayed = listCharacterViewModels(store.data).some(
    ({ spriteSetId, isPlayer }) => isPlayer && spriteSetId === sheet.id,
  )
  return [
    ...sideNotes(sheet, new Set([...before, ...drawn])),
    ...(isPlayed ? [] : ['The hero of the game does not look like this, and only who is played carries things.']),
  ]
}

/** The pictures of a step with its animations, as they are now. */
async function picturesOf(bench: Workbench, { spriteSetId, after, added }: FigureStep): Promise<FigurePictures | null> {
  const sheet = await bench.sheet(spriteSetId)
  if (!sheet) return null
  const there = added.filter((id) => sheet.data.sprites.some((sprite) => sprite.id === id))
  const pictures = there.map((id) => ({ id, png: pngOf(textureOf(cellOf(sheet, id))) ?? notStored() }))
  return pictures.length > 0 ? { spriteSetId, animations: after, pictures } : null
}

function notStored(): never {
  throw new Refusal('It could not be stored. The paper is still there.')
}

type Problem = Extract<FigureOutcome, { readonly problem: unknown }>['problem']

function problemWords(problem: Problem, deed: FigureDeed, name = ''): string {
  const steps = deed.do === 'take-back' ? deed.step : deed
  const words = isStepsStep(steps) ? stepsProblem(problem, steps, name) : null
  if (words) return words
  const id = idOf(deed)
  switch (problem.kind) {
    case 'there':
      return (
        `${id} has pictures for ${problem.names.join(', ')} already, and what is there is not changed from here. ` +
        'Keep only the others, or ask the person: they clear a picture in the maker, on the page of a hero who looks like this, at Looks.'
      )
    case 'changed':
      if (deed.do === 'take-back' && isPointsStep(deed.step)) {
        return `Somebody moved this since "${name}", so it stays: ${problem.names.join(', ')}. "points" says another place.`
      }
      return (
        `The same was changed again since "${name}": ${problem.names.join(', ')}. ` +
        'Somebody worked on it, so it stays. Only the person can take it out.'
      )
    case 'used':
      return `The pictures are still needed by ${problem.by.join(', ')}. Change that first.`
    case 'gone':
      return deed.do === 'take-back' && isPointsStep(deed.step)
        ? 'There is nothing to take back: hand and head are as they were before.'
        : 'There is nothing to take back: these pictures are not in the game any more.'
    case 'paused':
      return 'The person has paused the assistant in the maker, where the game is open. Papers stay as they are.'
    case 'earlier':
      return (
        'That was done before the game was opened in the maker. Ask for it to be closed there: going back to the list of ' +
        'games is enough. Then call again.'
      )
    case 'no-figure':
      return `There is no figure "${id}" in the game any more.`
    case 'already':
      return 'That is where they are already. Nothing was changed.'
    case 'size':
      if (deed.do === 'points') {
        return 'The maker where the game is open is an older one and cannot do that. Ask for the game to be closed there, then call again.'
      }
      return `The pictures do not fit ${id} any more. Look at the figure again with look_at_pictures.`
    default:
      return 'It could not be stored: the folder of the game cannot be written. The paper is still there.'
  }
}
