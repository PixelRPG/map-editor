import { describe, expect, it } from '@gjsify/unit'
import type { AnsweredCondition } from '@pixelrpg/engine'

import {
  aboutQuestion,
  answerChoices,
  answeredWords,
  NOT_ASKED,
  type QuestionChoice,
  withAnswer,
} from './question-picker.model.ts'

const WORDS = { open: '…', noWords: 'no words', goneQuestion: 'gone question', goneAnswer: 'gone answer' }
const ann = { kind: 'thing', id: 'ann' } as const
const question = (askId: string, label: string): QuestionChoice => ({
  value: `thing/ann/${askId}`,
  askedBy: ann,
  askId,
  label,
  detail: 'Ann',
  answers: [
    { value: 'yes', label: 'Yes' },
    { value: 'no', label: '' },
  ],
})
const QUESTIONS = [question('q', 'May I?'), question('q2', '')]
const leaf = (askId: string, optionId: string | null): AnsweredCondition => ({
  type: 'answered',
  askedBy: ann,
  askId,
  optionId,
})

export default async () => {
  await describe('the question and the answer of a condition', async () => {
    await it('have words, also while one is open or gone', async () => {
      const words = (askId: string, optionId: string | null) => {
        const { question, answer } = answeredWords(QUESTIONS, leaf(askId, optionId), WORDS)
        return [question, answer]
      }
      expect([
        words('q', 'yes'),
        words('q', null),
        words('q2', 'no'),
        words('q', 'later'),
        words('x', 'yes'),
        words('', ''),
      ]).toStrictEqual([
        ['May I?', 'Yes'],
        ['May I?', null],
        ['no words', 'no words'],
        ['May I?', 'gone answer'],
        ['gone question', 'gone answer'],
        ['…', '…'],
      ])
    })

    await it('are picked from the answers of that question, or nobody has asked yet', async () => {
      const values = (optionId: string | null) =>
        answerChoices(QUESTIONS[0], optionId, 'not yet', WORDS).map(({ label }) => label)
      expect(values('yes')).toStrictEqual(['Yes', 'no words', 'not yet'])
      expect(values('')).toStrictEqual(['…', 'Yes', 'no words', 'not yet'])
      expect(values('later')).toStrictEqual(['gone answer', 'Yes', 'no words', 'not yet'])
      expect(withAnswer(leaf('q', 'yes'), NOT_ASKED)).toStrictEqual(leaf('q', null))
      expect(withAnswer(leaf('q', null), 'no')).toStrictEqual(leaf('q', 'no'))
    })

    await it('open the answer again when the question is another one', async () => {
      expect(aboutQuestion(leaf('q', 'yes'), QUESTIONS[1])).toStrictEqual(leaf('q2', ''))
      expect(aboutQuestion(leaf('q', null), QUESTIONS[1])).toStrictEqual(leaf('q2', null))
      expect(aboutQuestion(leaf('q', 'yes'), QUESTIONS[0])).toStrictEqual(leaf('q', 'yes'))
    })
  })
}
