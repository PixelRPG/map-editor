import type { ActionData, ConditionLeaf } from '@pixelrpg/engine'

/**
 * Whom a step or a question means, where whoever makes a game for several could
 * guess wrong: the one who set the list off, the same or everybody where nobody
 * did, whoever of them walks or has a sign over the head, the bags of all, or one purse.
 */
export type Meant = 'starter' | 'starter-or-all' | 'walker' | 'head' | 'bags' | 'purse'

type AskedKind = Extract<ConditionLeaf, { type: string }>['type']

/** `null` = it does what one expects, so nothing is said. */
export const STEP_MEANS: Readonly<Record<ActionData['type'], Meant | null>> = {
  'show-text': null,
  ask: null,
  'set-flag': null,
  'change-counter': null,
  'give-item': 'starter',
  'take-item': 'bags',
  'change-gold': 'starter',
  heal: 'starter-or-all',
  equip: 'starter',
  unequip: 'starter',
  'open-bag': 'starter',
  'save-game': null,
  teleport: null,
  'play-sfx': null,
  'show-sign': 'head',
  'leave-trace': 'starter',
  'change-music': null,
  'change-mood': null,
  wait: null,
  'camera-look-at': null,
  'move-route': 'walker',
  'go-away': null,
  'friend-join': null,
  'friend-leave': null,
  'end-game': null,
  if: null,
  repeat: null,
  stop: null,
  'call-routine': null,
}

export const QUESTION_MEANS: Readonly<Record<AskedKind, Meant | null>> = {
  'flag-is': null,
  counter: null,
  'has-item': 'bags',
  'has-gold': 'purse',
  'comes-along': null,
  'talked-to': null,
  'task-done': null,
  answered: null,
  players: null,
}

/** What the list of a step is like. */
export interface ListFacts {
  /** How many can play the game. */
  readonly players?: number
  /** It begins on entering the map, so nobody set it off. */
  readonly startsByItself?: boolean
}

/** What is said below a step or a question. The words are `meantWords`. */
export type MeantLine =
  | 'starter'
  | 'first'
  | 'everybody'
  | 'starter-walks'
  | 'first-walks'
  | 'starter-head'
  | 'first-head'
  | 'bags'
  | 'purse'

/** What goes with `action`, or `null`: nobody could guess wrong, or the game is for one. */
export function whomStepMeans(action: ActionData, { players = 1, startsByItself }: ListFacts): MeantLine | null {
  // One a newer version wrote is not in the table.
  const meant = players > 1 ? STEP_MEANS[action.type] : null
  switch (meant) {
    case 'starter':
      return startsByItself ? 'first' : 'starter'
    case 'starter-or-all':
      return startsByItself ? 'everybody' : 'starter'
    case 'walker':
      if (action.type !== 'move-route' || action.target !== 'player') return null
      return startsByItself ? 'first-walks' : 'starter-walks'
    case 'head':
      if (action.type !== 'show-sign' || action.target !== 'player') return null
      return startsByItself ? 'first-head' : 'starter-head'
    case 'bags':
      return 'bags'
    default:
      return null
  }
}

/** What goes with a question of `kind`, as {@link whomStepMeans}. */
export function whomQuestionMeans(kind: AskedKind, players = 1): MeantLine | null {
  const meant = players > 1 ? QUESTION_MEANS[kind] : null
  return meant === 'bags' || meant === 'purse' ? meant : null
}
