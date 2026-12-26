import {
  type AnsweredCondition,
  findAnswerUsages,
  type GameProjectData,
  type MapData,
  projectQuestions,
  questionKey,
} from '@pixelrpg/engine'

import { rowsOf } from './people-asked-for.ts'
import type { UsageOwnerRow, UsageOwnersInput } from './usage-owner.model.ts'

/** One name for a question and the answer to it that a condition waits for; `null` = nobody has asked yet. */
export function answerId({ askedBy, askId, optionId }: AnsweredCondition): string {
  return JSON.stringify([questionKey(askedBy, askId), optionId])
}

/** Every {@link answerId} the project can still have. */
export function answersOf(
  project: Pick<GameProjectData, 'entityLibrary' | 'routines'>,
  maps: readonly MapData[],
): Set<string> {
  return new Set(
    projectQuestions(project, maps).flatMap(({ askedBy, ask }) =>
      [null, ...ask.options.map(({ id }) => id)].map((optionId) =>
        answerId({ type: 'answered', askedBy, askId: ask.id, optionId }),
      ),
    ),
  )
}

/**
 * Lists and states that ask about a question or an answer that is gone. A task
 * has a row of its own (`lostTaskRefs`), what is not picked yet is `unfinishedThings`.
 */
export function askForGoneAnswers(input: UsageOwnersInput): UsageOwnerRow[] {
  const known = answersOf(input.project, input.maps)
  return rowsOf(
    input,
    findAnswerUsages(input.project, input.maps).filter(
      ({ leaf, owner }) =>
        owner.kind !== 'task' && leaf.askId !== '' && leaf.optionId !== '' && !known.has(answerId(leaf)),
    ),
  )
}
