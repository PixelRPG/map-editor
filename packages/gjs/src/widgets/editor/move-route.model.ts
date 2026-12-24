// Pure model behind the "Make someone walk" card and its steps page: what a
// tap adds, how a way reads in words and why a run would skip the walk.
// GTK- and gettext-free so it can be specced.

import {
  type ActionData,
  type Facing,
  MOVE_WALK_MAX_TILES,
  type MoveRouteTarget,
  type MoveStep,
} from '@pixelrpg/engine'
import { timingChoices, type TimingChoice } from './camera-look.model.ts'
import { findThing, isOnAnotherMap, type ThingChoice } from './thing-picker.model.ts'

export type MoveAction = Extract<ActionData, { type: 'move-route' }>

/** The directions in the order their buttons stand. */
export const MOVE_DIRECTIONS: readonly Facing[] = ['up', 'down', 'left', 'right']

export const ARROWS: Readonly<Record<Facing, string>> = { up: '↑', down: '↓', left: '←', right: '→' }

/** The pauses an author picks from, in milliseconds. */
export const MOVE_PAUSES = { moment: 600, while: 2000, long: 4000 } as const

/** How many entries a way names before it says how many more there are. */
export const WAY_SHOWN = 8

/** `action` walking another kind of walker; the picked thing goes with its kind. */
export function setMoveTarget(action: MoveAction, target: MoveRouteTarget): MoveAction {
  if (action.target === target) return action
  const { targetPlacementId: _thing, ...rest } = action
  return target === 'placement' ? { ...rest, target, targetPlacementId: '' } : { ...rest, target }
}

/**
 * `steps` after one tap on an add button. One more tile in the direction of
 * the last walk lengthens it, so five taps on "up" read as one walk of five.
 */
export function addMoveStep(steps: readonly MoveStep[], added: MoveStep): MoveStep[] {
  const last = steps[steps.length - 1]
  if (added.kind === 'walk' && last?.kind === 'walk' && last.dir === added.dir) {
    const tiles = last.tiles + added.tiles
    if (tiles <= MOVE_WALK_MAX_TILES) return [...steps.slice(0, -1), { ...last, tiles }]
  }
  return [...steps, added]
}

/** `steps` with a copy of the one at `index` right after it. */
export function duplicateMoveStep(steps: readonly MoveStep[], index: number): MoveStep[] {
  const step = steps[index]
  return step ? [...steps.slice(0, index + 1), { ...step }, ...steps.slice(index + 1)] : [...steps]
}

/** The "how long" combo of a pause and which entry `ms` is. */
export function pauseChoices(ms: number): { choices: TimingChoice<keyof typeof MOVE_PAUSES>[]; selected: number } {
  return timingChoices(MOVE_PAUSES, ms, MOVE_PAUSES.moment)
}

/**
 * Which step rows stay open after the steps changed elsewhere. Steps have no
 * ids and the rows are found by place, so only an edit in place (as many
 * steps, at most one of them different) surely leaves each row on its step.
 */
export function openAfterOutsideEdit(
  before: readonly MoveStep[],
  after: readonly MoveStep[],
  open: readonly boolean[],
): boolean[] {
  const differing = after.filter((step, i) => JSON.stringify(step) !== JSON.stringify(before[i])).length
  return before.length === after.length && differing <= 1 ? [...open] : []
}

/** The words a way is made of; the widget side translates them. */
export interface WayWords {
  /** A walk in short: "2 up". */
  walk(dir: Facing, tiles: number): string
  /** A turn in short: "look up". */
  face(dir: Facing): string
  readonly pause: string
  more(count: number): string
}

/** The way in words, "↑ 2 up, ← 1 left, wait"; `''` without steps. */
export function wayText(steps: readonly MoveStep[], words: WayWords): string {
  const parts = steps.slice(0, WAY_SHOWN).map((step) => {
    if (step.kind === 'pause') return words.pause
    const text = step.kind === 'walk' ? words.walk(step.dir, step.tiles) : words.face(step.dir)
    return `${ARROWS[step.dir]} ${text}`
  })
  if (steps.length > WAY_SHOWN) parts.push(words.more(steps.length - WAY_SHOWN))
  return parts.join(', ')
}

/** Why a run would skip a walk, as far as the editor can tell. */
export type MoveProblem = 'removed' | 'other-map' | 'thing-cannot-walk' | 'self-cannot-walk' | 'no-steps'

/** What the editor knows about where a list runs. */
export interface MovePlaceFacts {
  /** `undefined` where the host offers no things. */
  readonly placements?: readonly ThingChoice[]
  readonly currentMapId?: string
  /** Whether the thing this list belongs to walks; `undefined` in a routine or an item's use. */
  readonly ownerWalks?: boolean
}

/** What is wrong with the walk, the walker first; empty when nothing the editor can see is. */
export function moveProblems(action: MoveAction, facts: MovePlaceFacts): MoveProblem[] {
  const problems: MoveProblem[] = []
  const walker = walkerProblem(action, facts)
  if (walker) problems.push(walker)
  if (action.steps.length === 0) problems.push('no-steps')
  return problems
}

/** Why nobody would walk, or come along. */
export type WalkerProblem = Exclude<MoveProblem, 'no-steps'>

/** What is wrong with whom an action picks to walk. */
export function walkerProblem(
  action: Pick<MoveAction, 'target' | 'targetPlacementId'>,
  facts: MovePlaceFacts,
): WalkerProblem | null {
  if (action.target === 'this') return facts.ownerWalks === false ? 'self-cannot-walk' : null
  const { placements, currentMapId } = facts
  const id = action.targetPlacementId
  if (action.target !== 'placement' || !id || !placements) return null
  const found = findThing(placements, id, currentMapId)
  if (!found) return 'removed'
  if (isOnAnotherMap(placements, id, currentMapId)) return 'other-map'
  // Without a current map any of its copies may be the one the run finds.
  const candidates = currentMapId === undefined ? placements.filter((t) => t.value === id) : [found]
  return candidates.every((t) => t.walks === false) ? 'thing-cannot-walk' : null
}
