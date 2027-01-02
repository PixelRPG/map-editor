import { describe, expect, it } from '@gjsify/unit'
import { type GameProjectData, projectTexts, textAt } from '@pixelrpg/engine'

import { giveStarterWords, speakOnly } from './starter-words.ts'
import type { TextsStore } from './text-places.ts'

const HI = { en: 'Hi', de: 'Hallo' }
const BYE = { en: 'Bye', de: 'Tschüss' }

const starter = () =>
  ({
    name: '',
    languages: { default: 'en', others: ['de'] },
    entityLibrary: [{ id: 'sign', name: 'Sign', components: [{ type: 'dialogue', lines: [HI, BYE] }] }],
  }) as unknown as GameProjectData

function storeOf(data: GameProjectData): TextsStore {
  const library = () => data.entityLibrary ?? []
  return {
    data,
    mapDatas: () => [],
    asOneStep: (run: () => unknown) => run(),
    findEntity: (id: string) => library().find((entity) => entity.id === id) ?? null,
    upsertEntity: (entity: { id: string }) => {
      data.entityLibrary = library().map((one) => (one.id === entity.id ? (entity as typeof one) : one))
    },
  } as unknown as TextsStore
}

export default async () => {
  await describe('the words of the starter', async () => {
    await it('are in the one language of a new game, as plain strings', async () => {
      const [german, french] = [starter(), starter()]
      speakOnly(german, 'de')
      expect([german.languages, projectTexts(german)]).toStrictEqual([
        { default: 'de', others: [] },
        ['Hallo', 'Tschüss'],
      ])
      speakOnly(french, 'fr')
      expect([french.languages, projectTexts(french)]).toStrictEqual([{ default: 'en', others: [] }, ['Hi', 'Bye']])
    })

    await it('come back with their language, but not over words somebody changed', async () => {
      const data = starter()
      speakOnly(data, 'de')
      const lines = textAt(data.entityLibrary?.[0], ['components', 0, 'lines', 0])
      expect(lines).toBe('Hallo')
      const [sign] = data.entityLibrary ?? []
      data.entityLibrary = [
        { ...sign, components: [{ type: 'dialogue', lines: ['Hallo', 'Bis bald'] }] } as typeof sign,
      ]
      data.languages = { default: 'de', others: ['en', 'fr'] }
      const store = storeOf(data)
      giveStarterWords(store, starter(), 'fr')
      expect(projectTexts(data)).toStrictEqual(['Hallo', 'Bis bald'])
      giveStarterWords(store, starter(), 'en')
      expect(projectTexts(data)).toStrictEqual([HI, 'Bis bald'])
    })
  })
}
