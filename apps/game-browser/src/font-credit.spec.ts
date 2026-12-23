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

    await it('follows the language the player picks', async () => {
      const { engine, events, word } = page()
      events.emit(EngineEvent.MENU_OPENED, { page: TITLE_PAGE })
      engine.playLocale = 'de'
      events.emit(EngineEvent.PLAYER_OPTIONS_CHANGED, {})
      expect(word.textContent).toBe('Schrift')
    })
  })
}
