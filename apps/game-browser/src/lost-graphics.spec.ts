import { describe, expect, it } from '@gjsify/unit'
import { EngineEvent, type EngineEventMap } from '@pixelrpg/engine'
import { EventEmitter } from 'excalibur'
import { type DrawnEngine, waitForPicture } from './lost-graphics.ts'

const PATIENCE = 30
const longer = () => new Promise((done) => setTimeout(done, PATIENCE * 3))

function game(playLocale?: string) {
  const events = new EventEmitter<EngineEventMap>()
  const seen = { pauses: 0, saves: 0 }
  events.on(EngineEvent.SAVE_POINT_REACHED, () => seen.saves++)
  const engine: DrawnEngine = {
    events,
    playLocale,
    gameProjectResource: null,
    pauseRun: () => ++seen.pauses > 0,
  }
  const page = {
    canvas: { style: { visibility: '' } },
    box: { hidden: true },
    text: { textContent: null as string | null },
    button: { textContent: null as string | null },
  }
  const tab = {
    hidden: false,
    turned: () => {},
    addEventListener: (_: string, heard: () => void) => (tab.turned = heard),
  }
  waitForPicture(engine, page, tab as unknown as Document, PATIENCE)
  return { events, seen, page, tab }
}

export default async () => {
  await describe('a picture the browser has taken away', async () => {
    await it('holds the run, and says nothing when it comes back soon', async () => {
      const { events, seen, page } = game()
      events.emit(EngineEvent.GRAPHICS_LOST, {})
      expect(seen.pauses).toBe(1)
      expect(page.canvas.style.visibility).toBe('hidden')
      events.emit(EngineEvent.GRAPHICS_RESTORED, {})
      await longer()
      expect(page.box.hidden).toBe(true)
      expect(page.canvas.style.visibility).toBe('')
    })

    await it('is explained in the language of the run when it stays away, and saved', async () => {
      const { events, seen, page } = game('de')
      events.emit(EngineEvent.GRAPHICS_LOST, {})
      await longer()
      expect(page.box.hidden).toBe(false)
      expect(page.text.textContent).toBe('Das Spiel kann sein Bild nicht mehr zeigen.')
      expect(page.button.textContent).toBe('Neu laden')
      expect(seen.saves).toBe(1)
    })

    await it('takes the message away when it comes back late', async () => {
      const { events, page } = game()
      events.emit(EngineEvent.GRAPHICS_LOST, {})
      await longer()
      events.emit(EngineEvent.GRAPHICS_RESTORED, {})
      expect(page.box.hidden).toBe(true)
    })

    await it('has all the time it needs in the background', async () => {
      const { events, page, tab } = game()
      tab.hidden = true
      events.emit(EngineEvent.GRAPHICS_LOST, {})
      await longer()
      expect(page.box.hidden).toBe(true)
      tab.hidden = false
      tab.turned()
      await longer()
      expect(page.box.hidden).toBe(false)
    })
  })
}
