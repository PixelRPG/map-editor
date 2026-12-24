import { describe, expect, it } from '@gjsify/unit'
import { EngineEvent, type EngineEventMap, TITLE_PAGE } from '@pixelrpg/engine'
import { EventEmitter } from 'excalibur'
import { type CreditedEngine, creditFontOnTitle } from './font-credit.ts'

function page() {
  const events = new EventEmitter<EngineEventMap>()
  const engine: { -readonly [K in keyof CreditedEngine]: CreditedEngine[K] } = {
    events,
    playLocale: undefined,
    gameProjectResource: null,
  }
  const credit = { hidden: true }
  const word = { textContent: 'Font' as string | null }
  creditFontOnTitle(engine, credit, word)
  return { engine, events, credit, word }
}

export default async () => {
  await describe('the font credit', async () => {
    await it('is on the page while the title page is open', async () => {
      const { events, credit } = page()
      events.emit(EngineEvent.MENU_OPENED, { page: TITLE_PAGE })
      expect(credit.hidden).toBe(false)
      events.emit(EngineEvent.MENU_CLOSED, { page: TITLE_PAGE })
      expect(credit.hidden).toBe(true)
    })

    await it('stays away from every other page', async () => {
      const { events, credit } = page()
      events.emit(EngineEvent.MENU_OPENED, { page: 'pause' })
      expect(credit.hidden).toBe(true)
    })

    await it('leaves it to the credits of a project that has some', async () => {
      const { engine, events, credit } = page()
      const project = (credits: unknown[]) =>
        ({ data: { credits } }) as unknown as CreditedEngine['gameProjectResource']
      engine.gameProjectResource = project([{ role: 'music', name: 'Ada' }])
      events.emit(EngineEvent.MENU_OPENED, { page: TITLE_PAGE })
      expect(credit.hidden).toBe(true)
      engine.gameProjectResource = project([])
      events.emit(EngineEvent.MENU_OPENED, { page: TITLE_PAGE })
      expect(credit.hidden).toBe(false)
    })

    await it('follows the language the player picks', async () => {
      const { engine, events, word } = page()
      events.emit(EngineEvent.MENU_OPENED, { page: TITLE_PAGE })
      engine.playLocale = 'de'
      events.emit(EngineEvent.PLAYER_OPTIONS_CHANGED, {})
      expect(word.textContent).toBe('Schrift')
    })
  })
}
