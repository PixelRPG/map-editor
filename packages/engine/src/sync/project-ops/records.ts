/*
 * What another device says a record of the game is now, read for both who are told: a friend who builds along
 * (`apply…` beside this file) and one who plays along (`play-line/game-words.ts`). What the file of a game
 * takes, both take, and never less: what somebody has in their game, their friends have to get.
 */

import { ownEntityError } from '../../entity/validate.ts'
import { isEntityDefinition, type EntityDefinition } from '../../types/data/EntityDefinition.ts'
import { sanitizeFlags } from '../../types/data/FlagData.ts'
import { sanitizeItems } from '../../types/data/items.ts'
import { sanitizeRoutines } from '../../types/data/routines.ts'
import { isStableId } from '../../types/data/stable-id.ts'
import { sanitizeTasks } from '../../types/data/TaskData.ts'
import { type Check, list } from '../../utils/checks.ts'

const oneOf =
  <T>(sanitize: (entries: readonly unknown[]) => T[]) =>
  (value: unknown): T | null =>
    sanitize([value])[0] ?? null

export const flagIn = oneOf(sanitizeFlags)
export const itemIn = oneOf(sanitizeItems)
export const routineIn = oneOf(sanitizeRoutines)
export const taskIn = oneOf(sanitizeTasks)

/** The order of the tasks. */
export const isTaskOrder: Check = list(isStableId)

/**
 * Somebody or something, for who builds along. The one record the two readers differ in, and they have to. Two people
 * who build may have makers of another version, and what one of them does not know yet must not make the other lose a
 * person. So whoever looks like one is kept, and a fault in them is said when the game is saved.
 */
export const entityToBuildIn = (value: unknown): EntityDefinition | null => (isEntityDefinition(value) ? value : null)

/**
 * The same for who plays along: a run builds bodies out of it and has to be sure. A component this app does not know
 * is left out of the body and stays in the record: without it the two games would not be the same, and the run would
 * never begin.
 */
export const isEntityToPlay: Check = (value) => ownEntityError(value) === null
