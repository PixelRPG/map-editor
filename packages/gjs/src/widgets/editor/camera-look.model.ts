// Pure model behind the "Look at something" card: what its combos offer and
// what a choice writes. GTK- and gettext-free so it can be specced.

import {
  CAMERA_EASE_DEFAULT_MS,
  CAMERA_HOLD_DEFAULT_MS,
  type ActionData,
  type CameraLookTarget,
} from '@pixelrpg/engine'

export type LookAction = Extract<ActionData, { type: 'camera-look-at' }>

/** The speeds an author picks from, in milliseconds of travel. */
export const LOOK_SPEEDS = { jump: 0, quick: 250, gentle: 700 } as const

/** How long a step stays, in milliseconds; "a moment" is what an absent value means. */
export const LOOK_STAYS = { none: 0, moment: CAMERA_HOLD_DEFAULT_MS, while: 2000, long: 4000 } as const

/**
 * One entry of a timing combo. `other` is the value a file already holds that
 * is none of the named ones: it is listed so opening the card changes nothing,
 * and so it can be picked again.
 */
export interface TimingChoice<K extends string> {
  readonly key: K | 'other'
  /** What picking it stores; `undefined` leaves the field out. */
  readonly value: number | undefined
}

/** The speed combo and which entry `easeMs` is. An absent value travels at the default, which is no named speed. */
export function speedChoices(easeMs: number | undefined): {
  choices: TimingChoice<keyof typeof LOOK_SPEEDS>[]
  selected: number
} {
  return timingChoices(LOOK_SPEEDS, easeMs, CAMERA_EASE_DEFAULT_MS)
}

/** The "how long it stays" combo and which entry `holdMs` is. */
export function stayChoices(holdMs: number | undefined): {
  choices: TimingChoice<keyof typeof LOOK_STAYS>[]
  selected: number
} {
  return timingChoices(LOOK_STAYS, holdMs, CAMERA_HOLD_DEFAULT_MS)
}

/** A combo over named timings, with `stored` listed as `other` when it is none of them. */
export function timingChoices<K extends string>(
  named: Readonly<Record<K, number>>,
  stored: number | undefined,
  whenAbsent: number,
): { choices: TimingChoice<K>[]; selected: number } {
  const effective = stored ?? whenAbsent
  const choices: TimingChoice<K>[] = (Object.entries(named) as [K, number][]).map(([key, value]) => ({
    key,
    // Keep what the file says when it already means this entry.
    value: value === effective ? stored : value,
  }))
  let selected = Object.values<number>(named).indexOf(effective)
  if (selected < 0) selected = choices.push({ key: 'other', value: stored }) - 1
  return { choices, selected }
}

/** `action` looking at another kind of target; what only the old kind used goes. */
export function setLookTarget(action: LookAction, target: CameraLookTarget): LookAction {
  if (action.target === target) return action
  const { targetPlacementId: _thing, tileX: _x, tileY: _y, ...rest } = action
  if (target === 'placement') return { ...rest, target, targetPlacementId: '' }
  if (target === 'tile') return { ...rest, target, tileX: 0, tileY: 0 }
  return { ...rest, target }
}
