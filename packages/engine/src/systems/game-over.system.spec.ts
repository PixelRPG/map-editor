/**
 * The end of a game that is really played: a last hit, the page after it and
 * where each row leads. The saves are in memory.
 */
import { named } from '../utils/named.fixture.ts'
import { describe, expect, it } from '@gjsify/unit'
import { type Engine as ExcaliburEngine, Keys } from 'excalibur'
import {
  ActionRunComponent,
  AskStateComponent,
  DialogueStateComponent,
  GameOverStateComponent,
  MenuStateComponent,
  SaveSessionComponent,
  TitleStateComponent,
} from '../components/index.ts'
import { handTo } from '../utils/heroes.fixture.ts'
import { counter, DOM_AVAILABLE, hero, open, place, thing } from '../engine/played-project.ts'
import { putSave, Saves, settled, withTimers } from '../engine/played-saves.ts'
import { resolveText } from '../types/data/LocalizedText.ts'
import { topMenuPage } from '../services/menu-state.ts'
import { isRunPaused } from '../services/run-pause.ts'
import type { SaveSlotId } from '../services/save-store.ts'
import { applyEntityUpsert, applyGameSystemsSet } from '../sync/project-operations.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import type { TitleConfig } from '../types/GameStartupConfig.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'

const spawnPoint = { id: 'spawn', name: 'spawn', components: [{ type: 'spawn-point', spawnId: 'player' }] }

interface Options {
  /** Slots with a save, oldest first. */
  saved?: SaveSlotId[]
  title?: TitleConfig
  /** How it was begun: opened like a finished game, or tried out on a map. */
  opened?: boolean
  /** Whether the saves are of an earlier playthrough. */
  earlier?: boolean
  guest?: boolean
  heroGetsUp?: boolean
  /** What a thing at the edge of the map does as soon as the run is on. */
  scene?: Record<string, unknown>
}

/** A run of a hero with 3 hit points, in a game with fighting. */
async function played(options: Options = {}) {
  const game = await open()
  const { engine, data } = game
  applyEntityUpsert(data, spawnPoint as unknown as EntityDefinition)
  applyEntityUpsert(data, counter(1))
  const plain = hero('h1', 2)
  const components = [...plain.components, { type: 'stats', maxHp: 3 }]
  applyEntityUpsert(data, { ...plain, components } as EntityDefinition)
  if (options.scene) applyEntityUpsert(data, thing('caller', options.scene))
  const config = options.heroGetsUp ? { heroGetsUp: true } : undefined
  applyGameSystemsSet(data, { 'combat-action': { enabled: true, ...(config && { config }) } })
  data.startup.title = options.title
  for (const map of Object.values(game.maps)) {
    map.objectPlacements = [place('spawn', 2), place('counter', 0), ...(options.scene ? [place('caller', 1)] : [])]
  }
  await engine.loadMap('room')

  const keys = new Set<Keys>()
  const excalibur = engine.excalibur as unknown as ExcaliburEngine
  Object.assign(excalibur.input, { keyboard: { isHeld: (key: Keys) => keys.has(key), getKeys: () => [...keys] } })
  const tap = (key: Keys) => {
    keys.add(key)
    game.frame(2)
    keys.clear()
    game.frame(2)
  }

  const store = new Saves('p')
  let day = 0
  for (const slotId of options.saved ?? []) await putSave(store, slotId, ++day)
  engine.setSaveStore(() => store)
  if (options.guest) engine.setGuest(true)

  const heard: string[] = []
  engine.events.on(EngineEvent.QUIT_REQUESTED, () => void heard.push('quit'))
  engine.events.on(EngineEvent.SAVE_FAILED, ({ slotId, reason }) => void heard.push(`${slotId} ${reason}`))
  engine.events.on(EngineEvent.SAVE_WRITTEN, ({ slotId }) => void heard.push(`${slotId} written`))

  if (options.opened) {
    await engine.openGame()
    await settled()
    if (SessionState.get(game.scene(), TitleStateComponent)) {
      engine.mapEvents?.emit(EngineEvent.MENU_ROW_PICKED, { page: 'title', row: 'new-game' })
      await settled()
    }
  } else engine.setRuntimeMode(true)
  if (!options.earlier) {
    const own = SessionState.get(game.scene(), SaveSessionComponent)?.saves.slots
    for (const slotId of options.saved ?? []) own?.add(slotId)
  }
  game.frame(8)

  const menu = () => SessionState.get(game.scene(), MenuStateComponent)
  const page = () => topMenuPage(menu() as MenuStateComponent)
  return {
    ...game,
    store,
    heard,
    menu,
    page,
    over: () => SessionState.get(game.scene(), GameOverStateComponent) !== null,
    rows: () => (menu() ? page().rows.map(({ id }) => id) : null),
    hurt: (amount = 9) => {
      engine.mapEvents?.emit(EngineEvent.DAMAGE_DEALT, { target: named(game.heroes()[0]), amount })
    },
    async pick(row: string) {
      if (!page().rows.some(({ id }) => id === row)) throw new Error(`no row ${row}`)
      engine.mapEvents?.emit(EngineEvent.MENU_ROW_PICKED, { page: page().id, row })
      await settled()
      await settled()
    },
    /** From the pause: the lowest row, and in the question the row above "Save first". */
    async quit() {
      for (const key of [Keys.Up, Keys.Enter, Keys.Up, Keys.Up, Keys.Enter]) tap(key)
      await settled()
      await settled()
    },
    hp: () => engine.getRuntimeSnapshot()?.hp?.hp,
    counted: () => engine.getRuntimeSnapshot()?.flags.count,
    mapId: () => engine.currentMapId,
  }
}

type Played = Awaited<ReturnType<typeof played>>

/** The last hit, and the moment until the page is there. */
async function end(game: Played, rest: () => Promise<void> | void): Promise<void> {
  await withTimers(async (pass) => {
    game.hurt()
    await pass(700)
  })
  await settled()
  await rest()
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('the end of a game', async () => {
    await it('stops the world at once and offers the ways on a moment later', async () => {
      const game = await played({ saved: ['1'] })
      const run = game.counted()
      await withTimers(async (pass) => {
        game.hurt(2)
        expect([game.over(), game.hp()]).toStrictEqual([false, 1])
        game.hurt(1)
        expect([game.over(), isRunPaused(game.scene()), game.menu()]).toStrictEqual([true, true, null])
        await pass(600)
        game.frame(5)
        expect(game.menu()).toBeNull()
        await pass(100)
        expect(game.rows()).toStrictEqual(['told', 'continue-game', 'try-again'])
        expect(game.page().rows[game.page().cursor].id).toBe('continue-game')
      })
      game.frame(5)
      expect([game.counted(), game.hp()]).toStrictEqual([run, 0])
    })

    await it('cannot be left by a pause, a back gesture or the start button', async () => {
      const game = await played()
      game.engine.pauseRun()
      expect(game.rows()?.[0]).toBe('continue')
      // The hit of the frame in which the player paused.
      await end(game, () => {
        expect(game.rows()).toStrictEqual(['told', 'try-again'])
        expect([game.engine.pauseRun(), game.engine.resumeRun()]).toStrictEqual([false, false])
        game.engine.leaveMenu()
        game.frame(2)
        expect([game.rows(), isRunPaused(game.scene())]).toStrictEqual([['told', 'try-again'], true])
      })
    })

    await it('closes the text that is open, and nothing behind it goes on', async () => {
      const game = await played({ scene: { type: 'show-text', text: 'Watch out' } })
      expect(SessionState.get(game.scene(), DialogueStateComponent)).not.toBeNull()
      await end(game, () => {
        expect(SessionState.get(game.scene(), DialogueStateComponent)).toBeNull()
        expect(game.entities().some((entity) => entity.has(ActionRunComponent))).toBe(false)
      })
    })

    await it('closes the question that is open without an answer', async () => {
      const options = [{ id: 'yes', label: 'Yes', actions: [] }]
      const game = await played({ scene: { type: 'ask', prompt: 'Ready?', options } })
      expect(SessionState.get(game.scene(), AskStateComponent)).not.toBeNull()
      let answers = 0
      game.engine.events.on(EngineEvent.ASK_ANSWERED, () => void answers++)
      await end(game, () => {
        expect([SessionState.get(game.scene(), AskStateComponent), answers]).toStrictEqual([null, 0])
      })
    })

    await it('is told on the other side of a door as well', async () => {
      const game = await played()
      await withTimers(async (pass) => {
        const through = game.engine.loadMap('cave', { keepRuntimeMode: true })
        game.hurt()
        await through
        await pass(700)
        expect([game.mapId(), game.over(), game.rows()]).toStrictEqual(['cave', true, ['told', 'try-again']])
      })
      // The save behind the door waits for the lists of that map, and they do not begin any more.
      expect(game.heard).toStrictEqual([])
    })

    await it('is over with the run, and a page that was still to come does not', async () => {
      const game = await played()
      await withTimers(async (pass) => {
        game.hurt()
        game.engine.setRuntimeMode(false)
        await pass(6000)
        expect([game.over(), game.menu(), isRunPaused(game.scene())]).toStrictEqual([false, null, false])
      })
    })

    await it('is there for the last hero, whoever plays them', async () => {
      const game = await played()
      const [other] = game.heroes()
      handTo(other, 'somebody-else')
      game.hurt()
      expect([game.over(), isRunPaused(game.scene())]).toStrictEqual([true, true])
    })

    await it('does not come where the hero gets up again', async () => {
      const game = await played({ heroGetsUp: true })
      game.hurt()
      expect([game.over(), isRunPaused(game.scene()), game.hp()]).toStrictEqual([false, false, 3])
    })
  })

  await describe('the ways on after the end of a game', async () => {
    await it('goes on from the newest save that loads', async () => {
      const game = await played({ saved: ['2', '1'] })
      game.store.damaged.add('1')
      await end(game, async () => {
        const [, go] = game.page().rows
        // One word on the button, whichever save it is.
        expect([resolveText(go.label, 'en', 'en'), go.details]).toStrictEqual(['Back to the last save', undefined])
        await game.pick('continue-game')
        game.frame()
        expect([game.mapId(), game.over(), game.menu(), isRunPaused(game.scene()), game.hp()]).toStrictEqual([
          'cave',
          false,
          null,
          false,
          3,
        ])
      })
    })

    await it('offers no save of an earlier playthrough, and leaves it for the title page', async () => {
      const test = await played({ saved: ['auto', '1'], earlier: true })
      await end(test, () => expect(test.rows()).toStrictEqual(['told', 'try-again']))

      const game = await played({ saved: ['auto'], earlier: true, opened: true })
      await end(game, async () => {
        expect(game.rows()).toStrictEqual(['told', 'new-game', 'to-title'])
        await game.pick('to-title')
        expect(game.rows()).toStrictEqual(['continue-game', 'new-game', 'options'])
      })
    })

    await it('goes back to the save the new game took itself', async () => {
      const game = await played({ saved: ['auto'], earlier: true, opened: true })
      await game.engine.loadMap('cave', { keepRuntimeMode: true })
      game.frame(3)
      await settled()
      await end(game, async () => {
        expect(game.rows()).toStrictEqual(['told', 'continue-game', 'new-game', 'to-title'])
        await game.pick('continue-game')
        game.frame()
        // Not the gold of the save from before.
        expect([game.mapId(), game.engine.getRuntimeSnapshot()?.gold.local]).toStrictEqual(['cave', 0])
      })
    })

    await it('begins anew from the start without a way over the title page', async () => {
      const game = await played({ opened: true })
      await end(game, async () => {
        const row = game.page().rows.find(({ id }) => id === 'new-game')
        expect(resolveText(row?.label, 'en', 'en')).toBe('Start from the beginning')
        await game.pick('new-game')
        game.frame(8)
        expect([game.mapId(), game.hp(), game.over(), game.menu()]).toStrictEqual(['room', 3, false, null])
      })
    })

    await it('asks before it begins anew over what is saved, and says yes to nobody in a hurry', async () => {
      const game = await played({ opened: true, saved: ['auto'] })
      await end(game, async () => {
        await game.pick('new-game')
        expect([game.over(), game.page().id, game.rows()]).toStrictEqual([
          true,
          'begin-anew',
          ['told', 'new-game', 'back'],
        ])
        expect(game.page().rows[game.page().cursor].id).toBe('back')
        await game.pick('back')
        expect(game.rows()).toStrictEqual(['told', 'continue-game', 'new-game', 'to-title'])
        await game.pick('new-game')
        await game.pick('new-game')
        game.frame(8)
        expect([game.mapId(), game.hp(), game.over(), game.menu()]).toStrictEqual(['room', 3, false, null])
      })
      // Three saves of their own stay: nothing to warn of, and still a question.
      const kept = await played({ opened: true, saved: ['1'] })
      await end(kept, async () => {
        await kept.pick('new-game')
        expect(kept.rows()).toStrictEqual(['new-game', 'back'])
      })
    })

    await it('begins anew where the test run began, with the saves still there', async () => {
      const game = await played()
      await game.engine.loadMap('cave', { keepRuntimeMode: true })
      game.frame(3)
      await settled()
      await end(game, async () => {
        expect(game.rows()).toStrictEqual(['told', 'continue-game', 'try-again'])
        await game.pick('try-again')
        await game.pick('try-again')
        game.frame(8)
        expect([game.mapId(), game.hp(), game.counted(), game.over(), game.menu()]).toStrictEqual([
          'room',
          3,
          1,
          false,
          null,
        ])
        expect((await game.store.list()).filter(({ kind }) => kind === 'ok').map(({ slotId }) => slotId)).toStrictEqual(
          ['auto'],
        )
      })
    })

    await it('leads to the title page where the game has one, and to a new game where not', async () => {
      const game = await played({ opened: true })
      await end(game, async () => {
        expect(game.rows()).toStrictEqual(['told', 'new-game', 'to-title'])
        await game.pick('to-title')
        expect([game.over(), game.rows()]).toStrictEqual([false, ['new-game', 'options']])
      })

      const plain = await played({ opened: true, title: { skip: true } })
      await plain.engine.loadMap('cave', { keepRuntimeMode: true })
      plain.engine.setSaveStore(null)
      await end(plain, async () => {
        expect(plain.rows()).toStrictEqual(['told', 'new-game'])
        await plain.pick('new-game')
        plain.frame(8)
        expect([plain.mapId(), plain.hp(), plain.over()]).toStrictEqual(['room', 3, false])
      })
    })

    await it('offers a guest no save, and is no dead end', async () => {
      const game = await played({ saved: ['1'], guest: true })
      await end(game, async () => {
        expect(game.rows()).toStrictEqual(['told', 'try-again'])
        await game.pick('try-again')
        expect([game.over(), game.hp()]).toStrictEqual([false, 3])
      })
    })

    await it('takes no save of a hero who is defeated', async () => {
      const game = await played()
      await end(game, async () => {
        game.engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
        await settled()
        expect(game.heard).toStrictEqual(['1 defeated'])
      })
    })
  })

  await describe('quitting from the pause', async () => {
    await it('leads back to the title page the game was opened with, from another map too', async () => {
      const game = await played({ opened: true })
      game.engine.setCanQuit(false)
      await game.engine.loadMap('cave', { keepRuntimeMode: true })
      game.frame(3)
      await settled()
      const saves = await game.store.list()
      game.engine.pauseRun()
      expect(game.rows()?.at(-1)).toBe('quit')
      await game.quit()
      expect([game.mapId(), game.rows(), game.counted()]).toStrictEqual([
        'room',
        ['continue-game', 'new-game', 'options'],
        0,
      ])
      expect([game.heard, await game.store.list()]).toStrictEqual([['auto written'], saves])
    })

    await it('leaves the host where there is no title page', async () => {
      const test = await played()
      test.engine.pauseRun()
      expect(test.rows()).not.toContain('quit')
      test.engine.resumeRun()
      test.engine.setCanQuit(true)
      test.engine.pauseRun()
      expect(test.rows()?.at(-1)).toBe('quit')
      await test.quit()
      expect(test.heard).toStrictEqual(['quit'])
    })
  })
}
