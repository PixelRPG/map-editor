// Pure model behind the question and the answer of a condition. GTK- and gettext-free so it can be specced.

import { type AnsweredCondition, type AskedBy, questionKey } from '@pixelrpg/engine'

/** A question of the game a condition can ask about, by its words. */
export interface QuestionChoice {
  /** The name its answer is remembered by. */
  readonly value: string
  readonly askedBy: AskedBy
  readonly askId: string
  /** What is asked; `''` for a question nobody has written yet. */
  readonly label: string
  /** Who asks, and on which map when it is only that one. */
  readonly detail: string
  /** The answers it comes after, as one reads them; `''` for one that comes by itself. */
  readonly after?: string
  readonly answers: readonly { readonly value: string; readonly label: string }[]
}

/** What "nobody has asked yet" is called in a list of answers: no id a person's answer can have. */
export const NOT_ASKED = '\u0000not-asked'

/** The words for whatever cannot be named; the widget side translates them. */
export interface QuestionWords {
  /** Nothing is picked yet. */
  open: string
  noWords: string
  goneQuestion: string
  goneAnswer: string
}

export function findQuestion(
  questions: readonly QuestionChoice[],
  { askedBy, askId }: Pick<AnsweredCondition, 'askedBy' | 'askId'>,
): QuestionChoice | null {
  const value = questionKey(askedBy, askId)
  return questions.find((question) => question.value === value) ?? null
}

/** The question and the answer of `leaf` in words; the answer is `null` for "nobody has asked yet". */
export function answeredWords(
  questions: readonly QuestionChoice[],
  leaf: AnsweredCondition,
  words: QuestionWords,
): { question: string; answer: string | null } {
  const question = findQuestion(questions, leaf)
  const asked = question ? question.label || words.noWords : leaf.askId ? words.goneQuestion : words.open
  if (leaf.optionId === null) return { question: asked, answer: null }
  return { question: asked, answer: answerWords(question, leaf.optionId, words) }
}

function answerWords(question: QuestionChoice | null, optionId: string, words: QuestionWords): string {
  if (optionId === '') return words.open
  const answer = question?.answers.find(({ value }) => value === optionId)
  return answer ? answer.label || words.noWords : words.goneAnswer
}

/**
 * What can be picked as the answer: those of the question, then "nobody has
 * asked yet" (`notAsked`). What is held now is in front while it is none of them.
 */
export function answerChoices(
  question: QuestionChoice | null,
  optionId: string | null,
  notAsked: string,
  words: QuestionWords,
): { value: string; label: string }[] {
  const answers = (question?.answers ?? []).map(({ value, label }) => ({ value, label: label || words.noWords }))
  const isHeld = optionId === null || answers.some(({ value }) => value === optionId)
  return [
    ...(isHeld ? [] : [{ value: optionId, label: answerWords(question, optionId, words) }]),
    ...answers,
    { value: NOT_ASKED, label: notAsked },
  ]
}

/** `leaf` about another question: its answers are others, so that is open again. */
export function aboutQuestion(leaf: AnsweredCondition, question: QuestionChoice): AnsweredCondition {
  const { askedBy, askId } = question
  if (questionKey(leaf.askedBy, leaf.askId) === question.value) return leaf
  return { ...leaf, askedBy, askId, optionId: leaf.optionId === null ? null : '' }
}

export function withAnswer(leaf: AnsweredCondition, picked: string): AnsweredCondition {
  return { ...leaf, optionId: picked === NOT_ASKED ? null : picked }
}
