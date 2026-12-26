import { describe, expect, it } from '@gjsify/unit'
import type { ActionData, LocalizedText } from '@pixelrpg/engine'

import type { AskAction } from './event-action-model.ts'
import { answersOf, askIn, asksOn, type OutlineWords } from './question-outline.model.ts'

const WORDS: OutlineWords = {
  says: (text?: LocalizedText) => (typeof text === 'string' ? text : (text?.en ?? '')),
  answer: (index) => `Answer ${index + 1}`,
  noWords: '…',
  asksOn: (answer, question) => `${answer}: ${question}`,
}
const ask = (prompt: string, ...answers: [string, ActionData[]][]) =>
  ({
    id: prompt || 'q',
    type: 'ask',
    prompt,
    options: answers.map(([label, actions], i) => ({ id: `${i}`, label, actions })),
  }) as AskAction
const wait = { id: 'w', type: 'wait', ms: 1 } as ActionData

export default async () => {
  await describe('What a question says before it is opened', async () => {
    await it('names its answers, and the question each of them leads to', async () => {
      const swim = ask('Can you swim?', ['Yes', []])
      const help = ask('Help me?', ['Yes', [wait, swim]], ['', [ask('', ['No', []])]], ['No', [wait]])
      expect(answersOf(help, WORDS)).toStrictEqual(['Yes', 'Answer 2', 'No'])
      expect(asksOn(help, WORDS)).toStrictEqual(['Yes: Can you swim?', 'Answer 2: …'])
      expect(asksOn(swim, WORDS)).toStrictEqual([])
    })

    await it('leaves a question inside a branch to that branch', async () => {
      const inside = { id: 'r', type: 'repeat', times: 1, actions: [ask('a')] } as unknown as ActionData
      expect(askIn([inside])).toBe(undefined)
      expect(askIn([inside, ask('b')])?.id).toBe('b')
    })
  })
}
