/** What the page of whoever plays along offers at each step. */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { describe, expect, it } from '@gjsify/unit'
import { EngineEvent } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'
import type { Engine } from '@pixelrpg/gjs'
import { EventEmitter } from 'excalibur'

import { hasDisplay } from './display.probe.ts'

export default async () => {
  await describe('the page of whoever plays along', async () => {
    if (!hasDisplay()) {
      await it.skip('needs a display')
      return
    }
    const { GuestView } = await import('./guest-view.ts')

    const page = async () => {
      const view = new GuestView()
      const window = new Adw.Window({ content: view, default_width: 360, default_height: 640 })
      const said: string[] = []
      view.connect('left', () => said.push('left'))
      view.connect('again', () => said.push('again'))
      window.present()
      await until(() => view.get_mapped())
      const buttons = () =>
        [view._again_button, view._leave_button].filter((button) => button.get_visible()).map((b) => b.get_label())
      return { view, window, said, buttons }
    }

    await it('can be called off on the way in, by hand and by the back key', async () => {
      const { view, window, said, buttons } = await page()
      for (const at of ['knocking', 'asked'] as const) {
        view.showStage({ at }, 'Mia')
        expect([buttons(), view._progress_bar.get_visible()]).toStrictEqual([['Cancel'], false])
      }
      view.showStage({ at: 'coming', share: 0.4 }, 'Mia')
      expect([buttons(), view._progress_bar.get_visible(), view._progress_bar.get_fraction()]).toStrictEqual([
        ['Cancel'],
        true,
        0.4,
      ])
      view._leave_button.emit('clicked')
      view.back()
      expect(said).toStrictEqual(['left', 'left'])
      window.close()
    })

    await it('offers another try where one may help', async () => {
      const { view, window, said, buttons } = await page()
      view.showStage({ at: 'over', why: 'lost' }, 'Mia')
      expect(buttons()).toStrictEqual(['Try once more', 'To the start page'])
      view._again_button.emit('clicked')
      expect(said).toStrictEqual(['again'])
      view.showStage({ at: 'over', why: 'they-left' }, 'Mia')
      expect([buttons(), view._status_page.get_title()]).toStrictEqual([['To the start page'], 'Mia has stopped.'])
      window.close()
    })

    await it('has no picture while they build, and asks before somebody stops waiting', async () => {
      const { view, window, said, buttons } = await page()
      view.showStage({ at: 'waiting', isBroken: false }, 'Mia')
      const words = () => [view._status_page.get_title(), view._status_page.get_description()]
      expect([words(), buttons(), view._pages.get_visible_child_name()]).toStrictEqual([
        ['Mia is building some more.', 'It goes on in a moment.'],
        ['Stop playing'],
        'words',
      ])
      const question = () => (view as unknown as { question: Adw.AlertDialog | null }).question
      view.back()
      expect([question() !== null, said]).toStrictEqual([true, []])
      question()?.emit('response', 'stop')
      expect(said).toStrictEqual(['left'])
      view.showStage({ at: 'waiting', isBroken: true }, 'Mia')
      expect(words()[0]).toBe('The game does not start here yet.')
      // On the way into the next run they can call it off as on the way into the first.
      view.showStage({ at: 'coming', share: 0 }, 'Mia')
      expect(buttons()).toStrictEqual(['Cancel'])
      window.close()
    })

    await it('goes back in the menu of the game first, then out of a question of it, then out of the run', async () => {
      const { view, window, said } = await page()
      const left: string[] = []
      let now = { ownMenuOpen: true, ask: { leavable: true } }
      const canvas = Object.assign(new Gtk.Box(), {
        events: new EventEmitter(),
        initialize: async () => {},
        loadProject: async () => {},
        setCoveredAreas() {},
        setCanQuit() {},
        getRuntimeSnapshot: () => now,
        leaveMenu: () => left.push('menu'),
        leaveQuestion: () => left.push('question'),
      }) as unknown as Engine
      await view.openGame(canvas, 'game-project.json')
      view.showStage({ at: 'playing', looksOn: false }, 'Mia')
      view.back()
      now = { ...now, ownMenuOpen: false }
      view.back()
      const question = () => (view as unknown as { question: Adw.AlertDialog | null }).question
      expect([left, question(), said]).toStrictEqual([['menu', 'question'], null, []])
      now = { ...now, ask: { leavable: false } }
      view.back()
      expect(question() !== null).toBe(true)
      window.close()
    })

    await it('stops without a question when the menu of the game says so, once the frame is drawn', async () => {
      const { view, window, said } = await page()
      const events = new EventEmitter()
      const canQuit: boolean[] = []
      const canvas = () =>
        Object.assign(new Gtk.Box(), {
          events,
          initialize: async () => {},
          loadProject: async () => {},
          setCoveredAreas() {},
          setCanQuit: (can: boolean) => canQuit.push(can),
        }) as unknown as Engine
      await view.openGame(canvas(), 'game-project.json')
      expect(canQuit).toStrictEqual([true])
      view.showStage({ at: 'playing', looksOn: false }, 'Mia')
      events.emit(EngineEvent.QUIT_REQUESTED, {})
      expect(said).toStrictEqual([])
      await until(() => said.length > 0)
      expect([said, (view as unknown as { question: unknown }).question]).toStrictEqual([['left'], null])
      // Whoever is out already does not leave a second time.
      events.emit(EngineEvent.QUIT_REQUESTED, {})
      view.showStage({ at: 'over', why: 'they-left' }, 'Mia')
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(said).toStrictEqual(['left'])
      window.close()
    })

    await it('keeps the last picture while the others are looked for, and is without one before there was any', async () => {
      const { view, window, buttons } = await page()
      view.showStage({ at: 'searching' }, 'Mia')
      expect([view._status_page.get_title(), buttons()]).toStrictEqual([
        'One moment, we are looking for Mia …',
        ['Cancel'],
      ])
      const canvas = Object.assign(new Gtk.Box(), {
        events: new EventEmitter(),
        initialize: async () => {},
        loadProject: async () => {},
        setCoveredAreas() {},
        setCanQuit() {},
      }) as unknown as Engine
      await view.openGame(canvas, 'game-project.json')
      view.showStage({ at: 'opening' }, 'Mia')
      view.showStage({ at: 'searching' }, 'Mia')
      expect(view._curtain_page.get_title()).toBe('One moment, we are looking for Mia …')
      view.showStage({ at: 'playing', looksOn: false }, 'Mia')
      view.showStage({ at: 'searching' }, 'Mia')
      expect([view._pages.get_visible_child_name(), view.game === canvas, view._curtain.get_visible()]).toStrictEqual([
        'game',
        true,
        false,
      ])
      expect([view._note_label.get_visible(), view._note_label.get_label()]).toStrictEqual([
        true,
        'One moment, we are looking for Mia …',
      ])
      view.showStage({ at: 'playing', looksOn: false }, 'Mia')
      expect(view._note_label.get_visible()).toBe(false)
      window.close()
    })

    await it('asks once before somebody stops in the middle, and the question goes with the run', async () => {
      const { view, window, said } = await page()
      const question = () => (view as unknown as { question: Adw.AlertDialog | null }).question
      view.showStage({ at: 'playing', looksOn: false }, 'Mia')
      expect(view._note_label.get_visible()).toBe(false)
      view._stop_button.emit('clicked')
      const asked = question()
      view.back()
      expect([asked !== null, question() === asked, said]).toStrictEqual([true, true, []])
      asked?.emit('response', 'stay')
      expect(said).toStrictEqual([])
      view.showStage({ at: 'over', why: 'they-left' }, 'Mia')
      await until(() => question() === null)
      view.showStage({ at: 'playing', looksOn: true }, 'Mia')
      expect(view._note_label.get_label()).toBe('Every place is taken. You are watching.')
      view.back()
      question()?.emit('response', 'stop')
      expect(said).toStrictEqual(['left'])
      window.close()
    })
  })
}
