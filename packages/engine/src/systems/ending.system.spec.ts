/**
 * The end of a story that is really played: the action that ends it, the pages
 * after it and where they lead. The saves are in memory.
 */
import { describe, expect, it } from '@gjsify/unit'
import { type Engine as ExcaliburEngine, Keys } from 'excalibur'
import {
  ActionRunComponent,
  DialogueStateComponent,
  EventActionsComponent,
  GameOverStateComponent,
  MenuInputComponent,
  MenuStateComponent,
} from '../components/index.ts'
import { DOM_AVAILABLE, hero, open, place } from '../engine/played-project.ts'
import { putSave, Saves, settled, withTimers } from '../engine/played-saves.ts'
import { topMenuPage } from '../services/menu-state.ts'
import { isRunPaused } from '../services/run-pause.ts'
import { applyEntityUpsert } from '../sync/project-operations.ts'
import type { ActionData, CreditEntry, EntityDefinition } from '../types/data/index.ts'
import { resolveText } from '../types/data/LocalizedText.ts'
import type { TitleConfig } from '../types/GameStartupConfig.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'

const spawnPoint = { id: 'spawn', name: 'spawn', components: [{ type: 'spawn-point', spawnId: 'player' }] }
const END = { type: 'end-game', text: { en: 'Home at last', de: 'Endlich daheim' } }
const count = { type: 'change-counter', flag: 'count', amount: 1 }
const say = { type: 'show-text', text: 'Bye' }
const CREDITS: CreditEntry[] = [
  { id: 'mia', role: 'story', name: 'Mia' },
  { id: 'pack', role: 'art', name: 'Little pack', license: 'CC0' },
]

interface Options {
  credits?: CreditEntry[]
  title?: TitleConfig
  /** Tried out on a map, not opened like a finished game. */
  test?: boolean
  saved?: false
}

async function played({ credits = CREDITS, title, test, saved }: Options = {}) {
  const game = await open()
  const { engine, data } = game
  applyEntityUpsert(data, spawnPoint as unknown as EntityDefinition)
  applyEntityUpsert(data, hero('h1', 2))
  data.languages = { default: 'en', others: ['de'] }
  data.credits = credits
  data.startup.title = title
  for (const map of Object.values(game.maps)) map.objectPlacements = [place('spawn', 2)]
  await engine.loadMap('room')

  const keys = new Set<Keys>()
  const excalibur = engine.excalibur as unknown as ExcaliburEngine
  // A phone, so that a page of a few rows is whole.
  Object.assign(excalibur.screen, { resolution: { width: 360, height: 640 } })
  Object.assign(excalibur.input, { keyboard: { isHeld: (key: Keys) => keys.has(key), getKeys: () => [...keys] } })

  const store = new Saves('p')
  if (saved !== false)
    await putSave(store, '1', 1, ({ record }) => {
      record.world.flags.count = 5
    })
  engine.setSaveStore(() => store)

  const heard: string[] = []
  engine.events.on(EngineEvent.QUIT_REQUESTED, () => void heard.push('quit'))
  engine.events.on(EngineEvent.TITLE_REQUESTED, () => void heard.push('title'))
  engine.events.on(EngineEvent.SAVE_WRITTEN, ({ slotId }) => void heard.push(`${slotId} written`))
  engine.events.on(EngineEvent.SAVE_FAILED, ({ slotId, reason }) => void heard.push(`${slotId} ${reason}`))

  const menu = () => SessionState.get(game.scene(), MenuStateComponent)
  const page = () => topMenuPage(menu() as MenuStateComponent)
  const pick = async (row: string) => {
    if (!page().rows.some(({ id }) => id === row)) throw new Error(`no row ${row} on ${page().id}`)
    engine.mapEvents?.emit(EngineEvent.MENU_ROW_PICKED, { page: page().id, row })
    await settled()
    await settled()
  }
  if (test) engine.setRuntimeMode(true)
  else {
    await engine.openGame()
    await settled()
    if (menu()) await pick('new-game')
  }
  game.frame(8)

  return {
    ...game,
    store,
    keys,
    heard,
    menu,
    page,
    pick,
    /** The heading and every line of the open page. */
    said: (locale = 'en') => {
      const { title: heading, rows } = page()
      const texts = [heading, ...rows.flatMap(({ label, details = [] }) => [label, ...details.map(({ text }) => text)])]
      return texts.map((text) => resolveText(text, locale, 'en'))
    },
    rows: () => (menu() ? page().rows.map(({ id }) => id) : null),
    over: () => SessionState.get(game.scene(), GameOverStateComponent) !== null,
    black: () => game.entities().filter((entity) => entity.name === 'title-ground' && entity.isActive).length,
    runs: () => game.entities().filter((entity) => entity.has(ActionRunComponent)).length,
    counted: () => engine.getRuntimeSnapshot()?.flags.count,
    /** A thing on the map whose list begins now. */
    start(actions: Record<string, unknown>[], id = 'bed') {
      const list = actions.map((action, i) => ({ id: `${i}`, ...action })) as ActionData[]
      const inline = { id, name: id, components: [{ type: 'actions', actions: list }] }
      game.scene().spawnPlacement({ id, layerId: 'ground', tileX: 5, tileY: 5, inline } as never)
      const thing = game.entities().findLast((entity) => entity.has(EventActionsComponent))
      engine.mapEvents?.emit(EngineEvent.TRIGGER_FIRED, { entityId: thing?.id ?? -1, by: 'action-button' })
    },
  }
}

type Played = Awaited<ReturnType<typeof played>>

/** Play `actions` to the end and wait for the page after it. */
async function end(game: Played, actions: Record<string, unknown>[] = [END]): Promise<void> {
  await withTimers(async (pass) => {
    game.start(actions)
    game.frame(3)
    await pass(700)
    game.frame(3)
  })
  await settled()
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('the end of a story and the saves', async () => {
    await it('writes nothing, also where the list had asked for a save, and leads back to the last one', async () => {
      const game = await played()
      const before = await game.store.list()
      await end(game, [count, { type: 'save-game' }, END])
      game.engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await settled()
      expect([game.heard, await game.store.list()]).toStrictEqual([['1 no-run'], before])
      await game.pick('leave')
      expect([game.heard.at(-1), game.rows()?.slice(0, 2)]).toStrictEqual(['title', ['continue-game', 'new-game']])
      await game.pick('continue-game')
      game.frame(3)
      expect([game.engine.currentMapId, game.counted(), game.over(), game.black()]).toStrictEqual(['cave', 5, false, 0])
      expect(await game.store.list()).toStrictEqual(before)
    })

    for (const once of [undefined, true]) {
      await it(`goes on before the door to a map whose own list is the end, ${once ? 'once' : 'each time'}`, async () => {
        const game = await played()
        const actions = [count, say, { type: 'save-game' }, END].map((action, i) => ({ id: `${i}`, ...action }))
        const components = [
          { type: 'trigger', on: 'auto', once },
          { type: 'actions', actions },
        ]
        applyEntityUpsert(game.data, { id: 'finale', name: 'Finale', components } as EntityDefinition)
        game.maps.room.objectPlacements = [place('spawn', 2), place('last', 5, 'finale')]
        await game.engine.loadSlot('1')
        game.frame(5)
        const through = (mapId: string) => game.engine.loadMap(mapId, { keepRuntimeMode: true })
        const reachTheEnd = async () => {
          await withTimers(async (pass) => {
            await through('room')
            game.frame(5)
            await pass(1)
            expect(game.heard).toStrictEqual([])
            game.engine.mapEvents?.emit(EngineEvent.DIALOGUE_CLOSED, {} as never)
            game.frame(3)
            await pass(700)
            game.frame(3)
          })
          await settled()
          expect([game.over(), game.heard]).toStrictEqual([true, []])
        }
        const before = await game.store.list()
        for (let time = 0; time < 2; time++) {
          await reachTheEnd()
          expect(await game.store.list()).toStrictEqual(before)
          await game.pick('leave')
          await game.pick('continue-game')
          game.frame(5)
          game.heard.length = 0
          expect([game.engine.currentMapId, game.counted(), game.over()]).toStrictEqual(['cave', 5, false])
        }
      })
    }

    await it('writes nothing on the far side of a door either', async () => {
      const game = await played()
      const before = await game.store.list()
      await withTimers(async (pass) => {
        const through = game.engine.loadMap('cave', { keepRuntimeMode: true })
        game.start([END])
        await through
        await pass(700)
        expect([game.engine.currentMapId, game.over(), game.said()[1]]).toStrictEqual(['cave', true, 'Home at last'])
      })
      expect([game.heard, await game.store.list()]).toStrictEqual([[], before])
    })
  })

  await describe('the end of a story', async () => {
    await it('is black at once, runs nothing after it, and begins its pages a moment later', async () => {
      const game = await played()
      await withTimers(async (pass) => {
        game.start([
          {
            type: 'repeat',
            times: 3,
            actions: [
              { id: 'c', ...count },
              { id: 'e', ...END },
            ],
          },
          count,
        ])
        expect([game.black(), isRunPaused(game.scene()), game.menu(), game.runs()]).toStrictEqual([1, true, null, 0])
        await pass(699)
        game.frame(5)
        expect(game.menu()).toBeNull()
        await pass(1)
        expect(game.said()).toStrictEqual(['P', 'Home at last', 'To the title screen', 'Credits'])
        expect(game.said('de')).toStrictEqual(['P', 'Home at last', 'Zum Startbildschirm', 'Mitwirkende'])
      })
      expect(game.counted()).toBe(1)
    })

    await it('says first what was in the chest that ends the game', async () => {
      const game = await played()
      await end(game, [{ type: 'give-item', itemId: 'apple', qty: 2 }, { type: 'change-gold', amount: 5 }, END])
      expect(game.said()).toStrictEqual(['P', 'You got 2 × “Apple”', 'You got 5 coins', 'Next'])
      expect(game.said('de')[1]).toBe('Du hast 2 × „Apple“ bekommen')
      await game.pick('next')
      expect(game.said()).toStrictEqual(['P', 'Home at last', 'To the title screen', 'Credits'])
    })

    await it('turns through who made it, the font last, and then out', async () => {
      const game = await played()
      await end(game)
      const pages: string[][] = []
      while (game.rows()?.includes('next')) {
        await game.pick('next')
        pages.push(game.said())
      }
      expect(pages).toStrictEqual([
        ['Pictures', 'Little pack', 'CC0', 'Next', 'To the title screen'],
        ['Story', 'Mia', 'Next', 'To the title screen'],
        [
          'Font',
          'Fusion Pixel Font by TakWolf',
          'OFL-1.1',
          'github.com/TakWolf/fusion-pixel-font',
          'To the title screen',
        ],
      ])
      await game.pick('leave')
      expect(game.rows()).toStrictEqual(['continue-game', 'new-game', 'options', 'credits'])
    })

    await it('says the words of the author in the language of the run, and its own where there are none', async () => {
      const german = await played()
      german.engine.setPlayLocale('de')
      await end(german)
      expect(german.said('de')[1]).toBe('Endlich daheim')
      const bare = await played({ credits: [] })
      await end(bare, [{ type: 'end-game', text: '  ' }])
      expect([bare.said(), bare.said('de')[1]]).toStrictEqual([['P', 'The End', 'To the title screen'], 'Ende'])
    })

    await it('comes at the end of a scene that is skipped', async () => {
      const game = await played()
      await withTimers(async (pass) => {
        game.start([say, { type: 'wait', ms: 5000 }, say, count, END, count])
        game.frame(2)
        game.engine.skipScene()
        game.frame(3)
        expect([game.over(), SessionState.get(game.scene(), DialogueStateComponent)]).toStrictEqual([true, null])
        await pass(700)
      })
      expect([game.said()[1], game.counted()]).toStrictEqual(['Home at last', 1])
    })

    await it('closes a text that is open, and the pause of the same frame', async () => {
      const game = await played()
      await withTimers(async (pass) => {
        game.start([say, count])
        game.frame(2)
        game.engine.pauseRun()
        game.engine.events.emit(EngineEvent.ENDING_REACHED, { text: 'Over' })
        expect([game.menu(), SessionState.get(game.scene(), DialogueStateComponent)]).toStrictEqual([null, null])
        expect([game.engine.resumeRun(), game.engine.pauseRun()]).toStrictEqual([false, false])
        await pass(700)
        game.frame(5)
      })
      expect([game.said()[1], isRunPaused(game.scene()), game.counted()]).toStrictEqual(['Over', true, 0])
    })

    await it('lets a change of mood be seen before it is black', async () => {
      const game = await played()
      const shown = () => [game.over(), game.black()]
      game.start([count, { type: 'change-mood', mood: 'night' }, END])
      game.frame(40)
      // 640 ms: the night has come, and nothing is over yet.
      expect([shown(), game.counted()]).toStrictEqual([[false, 0], 1])
      game.frame(40)
      expect(shown()).toStrictEqual([true, 1])

      // One from long before holds nothing up, and a skip waits for nobody.
      const later = await played()
      later.start([{ type: 'change-mood', mood: 'night' }])
      later.frame(90)
      later.start([END], 'chair')
      later.frame(2)
      expect(later.over()).toBe(true)
    })

    await it('is not turned by the press that ended the last text', async () => {
      const game = await played()
      await withTimers(async (pass) => {
        game.start([say, END])
        game.frame(2)
        // The first press shows all of the text, the second one closes it and stays down.
        for (let i = 0; i < 4 && !game.over(); i++) {
          game.keys.clear()
          game.frame(3)
          game.keys.add(Keys.Enter)
          game.frame(3)
        }
        expect(game.over()).toBe(true)
        await pass(700)
        game.frame(10)
        expect(game.page().id).toBe('ending')
        const input = SessionState.get(game.scene(), MenuInputComponent)
        if (input) input.hearsKeysFrom = 0
        game.frame(2)
        expect(game.heard).toStrictEqual([])
        game.keys.clear()
        game.frame(2)
        game.keys.add(Keys.Enter)
        game.frame(2)
        expect(game.heard).toStrictEqual(['title'])
        game.frame(10)
        expect(game.heard).toStrictEqual(['title'])
      })
    })

    await it('comes once and is left once', async () => {
      const game = await played()
      await withTimers(async (pass) => {
        game.start([END, END])
        game.engine.events.emit(EngineEvent.ENDING_REACHED, { text: 'Again' })
        game.engine.events.emit(EngineEvent.GAME_OVER, {})
        await pass(700)
        await pass(700)
      })
      expect(game.said()[1]).toBe('Home at last')
      for (let i = 0; i < 2; i++)
        game.engine.mapEvents?.emit(EngineEvent.MENU_ROW_PICKED, { page: 'ending', row: 'leave' })
      await settled()
      await settled()
      expect(game.heard).toStrictEqual(['title'])
    })

    await it('leaves a new game that knows nothing of it, and can end again', async () => {
      const game = await played()
      for (let i = 0; i < 2; i++) {
        await end(game, [count, END])
        await game.pick('leave')
        await game.pick('new-game')
        game.frame(8)
        const left = [game.over(), game.black(), game.menu(), isRunPaused(game.scene()), game.counted(), game.runs()]
        expect(left).toStrictEqual([false, 0, null, false, 0, 0])
      }
    })

    await it('leads back to the editor from a test run', async () => {
      const game = await played({ test: true })
      game.engine.setCanQuit(true)
      await end(game)
      expect(game.said().at(-2)).toBe('Done')
      game.engine.leaveMenu()
      expect(game.heard).toStrictEqual(['quit'])
      game.engine.setRuntimeMode(false)
      expect([game.over(), game.black(), game.menu()]).toStrictEqual([false, 0, null])
    })

    await it('is no dead end where the game has no title page', async () => {
      const game = await played({ title: { skip: true }, saved: false })
      await end(game, [count, END])
      expect(game.said().at(-2)).toBe('New game')
      await game.pick('leave')
      game.frame(8)
      expect([game.over(), game.black(), game.counted(), game.engine.currentMapId]).toStrictEqual([false, 0, 0, 'room'])
    })

    await it('does not come back when the run is stopped before its page', async () => {
      const game = await played({ test: true })
      await withTimers(async (pass) => {
        game.start([END])
        game.engine.setRuntimeMode(false)
        await pass(700)
        expect([game.over(), game.menu(), game.black(), isRunPaused(game.scene())]).toStrictEqual([
          false,
          null,
          0,
          false,
        ])
      })
    })
  })

  await describe('the credits on the title page', async () => {
    await it('open from their row and lead back to it', async () => {
      const game = await played({ saved: false })
      await game.engine.openGame()
      await settled()
      expect(game.rows()).toStrictEqual(['new-game', 'options', 'credits'])
      await game.pick('credits')
      expect(game.said()).toStrictEqual(['Pictures', 'Little pack', 'CC0', 'Next', 'Back'])
      await game.pick('next')
      expect(game.said()[0]).toBe('Story')
      game.engine.leaveMenu()
      expect([game.rows(), game.heard]).toStrictEqual([['new-game', 'options', 'credits'], []])
    })

    await it('have no row in a game that names nobody', async () => {
      const game = await played({ credits: [], saved: false })
      await game.engine.openGame()
      await settled()
      expect(game.rows()).toStrictEqual(['new-game', 'options'])
    })
  })

  await describe('an action of a newer build', async () => {
    await it('is passed over', async () => {
      const game = await played()
      game.start([{ type: 'fly-away' }, count])
      expect([game.counted(), game.runs()]).toStrictEqual([1, 0])
    })
  })
}
