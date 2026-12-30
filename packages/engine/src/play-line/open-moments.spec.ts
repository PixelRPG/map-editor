import { describe, expect, it } from '@gjsify/unit'
import { EngineEvent } from '../types/index.ts'
import { openAfter } from './open-moments.ts'
import type { Said } from './what-crosses.ts'

const text = (words: string): Said => [EngineEvent.SHOW_TEXT_REQUESTED, { text: words }]
const ask: Said = [EngineEvent.ASK_REQUESTED, { prompt: 'Sure?', options: [{ id: 'yes', label: 'Yes' }] }]
const answer: Said = [EngineEvent.ASK_ANSWERED, { optionId: 'yes' }]
const closed: Said = [EngineEvent.DIALOGUE_CLOSED, {}]
const over: Said = [EngineEvent.GAME_OVER, {}]
const sound: Said = [EngineEvent.PLAY_SFX_REQUESTED, { sound: 'ding' }]

const after = (...said: Said[]) => said.reduce(openAfter, [] as readonly Said[])

export default async () => {
  await describe('what is open on the screen', async () => {
    await it('is the last text or question nobody has closed', async () => {
      expect(after()).toStrictEqual([])
      expect(after(text('a'))).toStrictEqual([text('a')])
      expect(after(text('a'), sound)).toStrictEqual([text('a')])
      expect(after(text('a'), text('b'))).toStrictEqual([text('b')])
      expect(after(text('a'), closed)).toStrictEqual([])
      expect(after(text('a'), closed, ask)).toStrictEqual([ask])
      expect(after(ask, answer)).toStrictEqual([])
    })

    await it('is the end of the game, whatever is said after it', async () => {
      expect(after(text('a'), over, closed, text('b'))).toStrictEqual([over])
    })
  })
}
