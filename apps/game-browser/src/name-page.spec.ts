import { describe, expect, it } from '@gjsify/unit'
import { EngineEvent, type EngineEventMap } from '@pixelrpg/engine'
import { EventEmitter } from 'excalibur'
import { type NamedEngine, namePage } from './name-page.ts'

function page(data: unknown) {
  const engine = {
    events: new EventEmitter<EngineEventMap>(),
    playLocale: undefined as string | undefined,
    gameProjectResource: { data } as NamedEngine['gameProjectResource'],
  }
  const tab = { title: 'Game', documentElement: { lang: '' } }
  namePage(engine, tab)
  return { engine, tab }
}

export default async () => {
  await describe('the name of the page', async () => {
    await it('is the name of the game', async () => {
      expect(page({ name: 'Der Drachenschatz' }).tab.title).toBe('Der Drachenschatz')
    })

    await it('stays as it was for a game without a name', async () => {
      expect(page({ name: '' }).tab.title).toBe('Game')
    })

    await it('comes with the language of the game, and the one the player picks', async () => {
      const { engine, tab } = page({
        name: 'Schatz',
        properties: { 'gameTitle.en': 'Treasure' },
        languages: { default: 'de', others: ['en'] },
      })
      expect([tab.documentElement.lang, tab.title]).toStrictEqual(['de', 'Schatz'])
      engine.playLocale = 'en'
      engine.events.emit(EngineEvent.PLAYER_OPTIONS_CHANGED, { key: 'gameLanguage' } as never)
      expect([tab.documentElement.lang, tab.title]).toStrictEqual(['en', 'Treasure'])
    })
  })
}
