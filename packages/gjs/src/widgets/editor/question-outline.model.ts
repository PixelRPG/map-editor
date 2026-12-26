import type { ActionData } from '@pixelrpg/engine'

import { type AskAction, isAskAction, type WordsOf } from './event-action-model.ts'

/** GTK-free half of what a row says of a question without opening it: its answers, and which of them ask on. */

/** The first question of `list` itself; one inside a branch is that branch's. */
export function askIn(list: readonly ActionData[]): AskAction | undefined {
  return list.find(isAskAction)
}

/** The words an outline is made of; the widget side translates them. */
export interface OutlineWords {
  says: WordsOf
  /** An answer whose label is still empty; `index` is 0-based. */
  answer(index: number): string
  /** A question whose words are still empty. */
  noWords: string
  asksOn(answer: string, question: string): string
}

/** What an answer is called. */
const answerName = (ask: AskAction, index: number, { says, answer }: OutlineWords): string =>
  says(ask.options[index].label).trim() || answer(index)

export const answersOf = (ask: AskAction, words: OutlineWords): string[] =>
  ask.options.map((_option, index) => answerName(ask, index, words))

/** One line for each answer that asks another question. */
export function asksOn(ask: AskAction, words: OutlineWords): string[] {
  return ask.options.flatMap(({ actions }, index) => {
    const next = askIn(actions)
    return next ? [words.asksOn(answerName(ask, index, words), words.says(next.prompt).trim() || words.noWords)] : []
  })
}
