/** The player's options belong to the device: they outlive maps and runs, and are in nothing that is saved or sent. */
import { describe, expect, it } from '@gjsify/unit'
import { type Engine as ExcaliburEngine, Keys, PointerType, type ScreenElement } from 'excalibur'

import { MenuInputComponent } from '../components/menu-input.component.ts'
import { MenuStateComponent } from '../components/index.ts'
import { topMenuPage } from '../services/menu-state.ts'
import { loadPixelFont } from '../services/pixel-font.ts'
import { StoragePlayerOptions } from '../services/player-options.ts'
import { memorySaves } from '../services/memory-save-store.ts'
import { noteTouch, sceneTouchLayout } from '../services/scene-touch.ts'
import { sceneDialogueGeometry } from '../services/scene-ui.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { open } from './played-project.ts'

/** The loader and the pages need a canvas; the Node leg has none, so it skips. */
const DOM_AVAILABLE = typeof document !== 'undefined'

/** A game in two languages with music and noises, on a phone. */
async function phone(options = new StoragePlayerOptions()) {
  await loadPixelFont()
  const game = await open()
  Object.assign(game.data, {
    // Nobody talks as the run begins: a text would take the controls off the screen.
    routines: [],
    languages: { default: 'en', others: ['de'] },
    gameSystems: { audio: { enabled: true } },
    sounds: [
      { id: 'song', name: 'Song', path: 'song.ogg', kind: 'music' },
      { id: 'step', name: 'Step', path: 'step.ogg', kind: 'sfx' },
    ],
  })
  game.engine.projectChanged()
  game.engine.setPlayerOptions(options)
  const excalibur = game.engine.excalibur as unknown as ExcaliburEngine
  Object.assign(excalibur.screen, { resolution: { width: 360, height: 640 } })
  const keys = new Set<Keys>()
  Object.assign(excalibur.input, { keyboard: { isHeld: (key: Keys) => keys.has(key), getKeys: () => [...keys] } })
  noteTouch(excalibur)
  game.engine.setRuntimeMode(true)
  game.frame(2)

  const page = () => topMenuPage(SessionState.get(game.scene(), MenuStateComponent)!)
  const tap = (key: Keys) => {
    keys.add(key)
    game.frame(2)
    keys.clear()
    game.frame(2)
  }
  const goTo = (id: string) => {
    const to = page().rows.findIndex((row) => row.id === id)
    while (page().cursor !== to) tap(page().cursor < to ? Keys.Down : Keys.Up)
  }
  return {
    ...game,
    options,
    page,
    tap,
    goTo,
    pick(id: string) {
      goTo(id)
      tap(Keys.Enter)
    },
    openOptions() {
      game.engine.pauseRun()
      game.frame(2)
      goTo('options')
      tap(Keys.Enter)
    },
    ids: () => page().rows.map(({ id }) => id),
    /** A finger on the left (0) to right (1) of a row. */
    touch(id: string, side: number) {
      const name = `${page().id}-${id}`
      const row = game.entities().find((e) => e.name === name && e.isActive) as ScreenElement
      const { width, height } = row.graphics.localBounds
      const screenPos = { x: row.pos.x + width * side, y: row.pos.y + height / 2 }
      // The player has seen the page before touching it.
      SessionState.get(game.scene(), MenuInputComponent)!.hearsFrom = 0
      for (const type of ['down', 'up']) {
        excalibur.input.pointers.emit(
          type as 'down',
          {
            pointerId: 1,
            pointerType: PointerType.Touch,
            screenPos,
          } as never,
        )
      }
      game.frame()
    },
    canvases(what: () => void): number {
      const create = document.createElement
      let made = 0
      document.createElement = ((...args: Parameters<typeof create>) => {
        made++
        return create.apply(document, args)
      }) as typeof create
      try {
        what()
      } finally {
        document.createElement = create
      }
      return made
    },
    language: () => (game.scene() as unknown as { options: { locale?: string } }).options.locale,
  }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('the whole screen, from the pause', async () => {
    /** The run of {@link phone} on a host that does as it is asked, or refuses. */
    const paused = async (isOn?: boolean, refuses = false) => {
      const g = await phone()
      const asked: boolean[] = []
      g.engine.setFullScreen(isOn)
      g.engine.events.on(EngineEvent.FULL_SCREEN_REQUESTED, ({ on }) => {
        asked.push(on)
        if (!refuses) g.engine.setFullScreen(on)
      })
      g.engine.pauseRun()
      g.frame(2)
      const says = () => {
        const value = g.page().rows.find(({ id }) => id === 'full-screen')?.value
        return value && 'text' in value ? (value.text as { en: string }).en : null
      }
      return { ...g, asked, says }
    }

    await it('is no row where the host never spoke of it, as in the maker', async () => {
      expect((await paused()).says()).toBe(null)
    })

    await it('is switched by key and by finger, with the cursor left on the row', async () => {
      const g = await paused(false)
      expect(g.says()).toBe('Off')
      g.pick('full-screen')
      expect([g.asked, g.says()]).toStrictEqual([[true], 'On'])
      expect([g.page().id, g.page().rows[g.page().cursor].id]).toStrictEqual(['pause', 'full-screen'])
      g.touch('full-screen', 0.7)
      g.frame()
      expect([g.asked, g.says()]).toStrictEqual([[true, false], 'Off'])
    })

    await it('says what is so: when the browser refuses, and when it leaves by itself', async () => {
      const refused = await paused(false, true)
      refused.pick('full-screen')
      expect([refused.asked, refused.says()]).toStrictEqual([[true], 'Off'])
      const left = await paused(true)
      left.engine.setFullScreen(false)
      left.frame()
      expect(left.says()).toBe('Off')
      left.engine.setFullScreen(undefined)
      left.frame()
      expect(left.says()).toBe(null)
    })
  })

  await describe('the options page of a paused run', async () => {
    await it('changes a volume by keys and by finger, and stops at the ends', async () => {
      const g = await phone()
      g.openOptions()
      expect(g.ids()).toStrictEqual([
        'back',
        'language',
        'letters',
        'sound',
        'volume',
        'music',
        'effects',
        'captions',
        'buttons',
      ])
      g.goTo('music')
      g.tap(Keys.Right)
      expect(g.options.volumeMusic).toBe(0.8)
      for (let i = 0; i < 7; i++) g.tap(Keys.Right)
      expect(g.options.volumeMusic).toBe(1)
      expect(g.canvases(() => g.tap(Keys.Right))).toBe(0)
      g.tap(Keys.Enter)
      expect([g.options.volumeMusic, g.page().rows[g.page().cursor].id]).toStrictEqual([1, 'music'])
      g.touch('music', 0.1)
      g.touch('music', 0.4)
      expect(g.options.volumeMusic).toBe(0.6)
      g.touch('music', 0.6)
      expect(g.options.volumeMusic).toBe(0.8)
      for (let i = 0; i < 7; i++) g.touch('music', 0.1)
      expect(g.options.volumeMusic).toBe(0)
    })

    await it('is in the snapshot a driver reads, the page on top with its cursor', async () => {
      const g = await phone()
      const menu = () => g.engine.getRuntimeSnapshot()?.menu
      expect(menu()).toBe(null)
      g.openOptions()
      g.goTo('sound')
      expect(menu()).toStrictEqual({ page: 'options', rows: g.ids(), cursor: 3 })
    })

    await it('changes a choice of two with either side, confirm or a tap, and hides the volumes with the sound', async () => {
      const g = await phone()
      g.openOptions()
      g.goTo('sound')
      g.tap(Keys.Left)
      expect([g.options.muted, g.ids().includes('music'), g.page().cursor]).toStrictEqual([true, false, 3])
      g.tap(Keys.Enter)
      expect([g.options.muted, g.ids().includes('music')]).toStrictEqual([false, true])
      g.touch('sound', 0.2)
      expect(g.options.muted).toBe(true)
    })

    await it('draws once per change, and nothing in between', async () => {
      const g = await phone()
      g.openOptions()
      g.goTo('volume')
      let changes = 0
      g.options.onChanged(() => void changes++)
      const { revision } = SessionState.get(g.scene(), MenuStateComponent)!
      g.tap(Keys.Left)
      expect([changes, SessionState.get(g.scene(), MenuStateComponent)!.revision - revision]).toStrictEqual([1, 1])
      expect(g.canvases(() => g.frame(20))).toBe(0)
    })

    await it('speaks the picked language at once, on the pages below too', async () => {
      const g = await phone()
      g.openOptions()
      g.pick('language')
      expect(g.ids()).toStrictEqual(['back', 'language-en', 'language-de'])
      const window = () => g.entities().find((e) => e.name === 'languages-window' && e.isActive)
      const before = window()
      g.pick('language-de')
      expect([g.engine.playLocale, g.options.gameLanguage, window() === before]).toStrictEqual(['de', 'de', false])
      expect(g.page().rows[g.page().cursor].id).toBe('language-de')
      g.tap(Keys.Escape)
      expect(g.page().rows[g.page().cursor].details).toStrictEqual([{ text: 'Deutsch' }])
    })

    await it('makes the letters large at once and small again, and they stay so in the next run', async () => {
      const g = await phone()
      const words = () => sceneDialogueGeometry(g.scene())!.k
      const window = () => g.entities().find((e) => e.name === 'options-window' && e.isActive)
      const usual = words()
      g.openOptions()
      g.goTo('letters')
      const before = window()
      g.tap(Keys.Right)
      expect([g.options.largeLetters, words(), window() === before]).toStrictEqual([true, 2 * usual, false])
      expect(g.page().rows[g.page().cursor].id).toBe('letters')
      g.engine.setRuntimeMode(false)
      g.engine.setRuntimeMode(true)
      g.frame(2)
      expect(words()).toBe(2 * usual)
      g.options.set({ largeLetters: false })
      g.frame()
      expect(words()).toBe(usual)
    })

    await it('takes a change the host makes while it is open', async () => {
      const g = await phone()
      g.openOptions()
      g.goTo('effects')
      g.options.set({ volumeEffects: 0.2 })
      g.frame()
      expect(g.page().rows[g.page().cursor].value).toStrictEqual({ level: 1, of: 5 })
    })
  })

  await describe('the options on the title page', async () => {
    await it('open above it, and another language draws the title and its save anew', async () => {
      const g = await phone()
      g.engine.setSaveStore(memorySaves())
      g.engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      await g.engine.openGame()
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      g.frame(2)
      expect(g.ids()).toStrictEqual(['continue-game', 'new-game', 'options'])
      const drawn = () => {
        const row = g.entities().find((e) => e.name === 'title-continue-game' && e.isActive) as ScreenElement
        return row.graphics.localBounds.width
      }
      const english = drawn()

      g.pick('options')
      expect(g.ids()[1]).toBe('language')
      g.pick('language')
      g.pick('language-de')
      g.tap(Keys.Escape)
      g.tap(Keys.Escape)
      expect([g.ids()[g.page().cursor], drawn() !== english]).toStrictEqual(['options', true])
      g.options.set({ gameLanguage: 'en' })
      g.frame()
      expect(drawn()).toBe(english)
    })

    await it('are offered in a game without sound, in one language', async () => {
      const g = await open()
      await g.engine.openGame()
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      expect(topMenuPage(SessionState.get(g.scene(), MenuStateComponent)!).rows.map(({ id }) => id)).toStrictEqual([
        'new-game',
        'options',
      ])
    })
  })

  await describe('the options of a player', async () => {
    await it('outlive a map and a run, and move the buttons to the other hand', async () => {
      const g = await phone()
      const right = sceneTouchLayout(g.scene())!.stick!.x
      g.openOptions()
      g.pick('buttons')
      g.goTo('volume')
      g.tap(Keys.Left)
      g.pick('language')
      g.pick('language-de')
      g.engine.resumeRun()
      g.frame(2)
      const there = () => [g.engine.playLocale, g.options.volumeMaster, sceneTouchLayout(g.scene())!.stick!.x > right]
      expect(there()).toStrictEqual(['de', 0.6, true])
      await g.engine.loadMap('cave', { keepRuntimeMode: true })
      g.frame(2)
      expect([...there(), g.language()]).toStrictEqual(['de', 0.6, true, 'de'])
      g.engine.setRuntimeMode(false)
      g.engine.setRuntimeMode(true)
      g.frame(2)
      expect([...there(), g.language()]).toStrictEqual(['de', 0.6, true, 'de'])
    })

    await it('stay as they are in a new game and in one that goes on from a save', async () => {
      const g = await phone()
      const right = sceneTouchLayout(g.scene())!.stick!.x
      g.engine.setSaveStore(memorySaves())
      g.engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      const saved = await g.engine.saveStore?.read('1')
      if (!saved || !('file' in saved)) throw new Error('nothing was saved')
      g.options.set({ gameLanguage: 'de', handed: 'left', volumeMaster: 0.2 })
      const now = () => {
        g.frame(2)
        return [g.language(), sceneTouchLayout(g.scene())!.stick!.x > right, g.options.volumeMaster]
      }
      expect(await g.engine.newGame()).toBe(true)
      expect(now()).toStrictEqual(['de', true, 0.2])
      g.openOptions()
      expect(await g.engine.loadSave(saved.file)).toBe(null)
      expect(now()).toStrictEqual(['de', true, 0.2])
      g.openOptions()
      expect(g.page().rows[1].details).toStrictEqual([{ text: 'Deutsch' }])
    })

    await it('keep a language the project does not have, and show its default', async () => {
      const options = new StoragePlayerOptions()
      options.set({ gameLanguage: 'fr' })
      const g = await phone(options)
      expect([g.engine.playLocale, g.language(), options.gameLanguage]).toStrictEqual([undefined, undefined, 'fr'])
      g.data.languages = { default: 'en', others: ['de', 'fr'] }
      expect(g.engine.playLocale).toBe('fr')
    })

    await it('are in neither the project nor the record of the game', async () => {
      const g = await phone()
      // What begins by itself has gone off by then, which the record tells of.
      g.frame(8)
      const kept = () => JSON.stringify([g.data, g.engine.getRuntimeSnapshot()?.players])
      const before = kept()
      g.engine.setPlayLocale('de')
      g.options.set({ handed: 'left', volumeMaster: 0.2, muted: true, cueVisible: true })
      g.frame(2)
      expect(kept()).toBe(before)
    })

    await it('are no longer heard by an engine that got others', async () => {
      const g = await phone()
      const right = sceneTouchLayout(g.scene())!.stick!.x
      const others = new StoragePlayerOptions()
      others.set({ gameLanguage: 'de' })
      g.engine.setPlayerOptions(others)
      g.options.set({ gameLanguage: 'en', handed: 'left' })
      expect([g.engine.playLocale, sceneTouchLayout(g.scene())!.stick!.x === right]).toStrictEqual(['de', true])
    })
  })
}
