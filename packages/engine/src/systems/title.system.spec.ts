/**
 * The title page of a game that is really opened: what the player sees while
 * the saves are looked for, what each row begins, and that nothing of the map
 * behind it moves. The saves are in memory, and their answers come when the
 * spec says so.
 */
import { describe, expect, it } from '@gjsify/unit'
import { MenuStateComponent, TitleStateComponent } from '../components/index.ts'
import { counter, DOM_AVAILABLE, hero, open, place } from '../engine/played-project.ts'
import { putSave, Saves, settled, withTimers } from '../engine/played-saves.ts'
import type { SaveFile } from '../format/save-file.ts'
import type { PlayerRecord } from '../format/save-record.ts'
import { topMenuPage } from '../services/menu-state.ts'
import { isRunPaused } from '../services/run-pause.ts'
import type { SaveSlotId } from '../services/save-store.ts'
import { applyEntityUpsert } from '../sync/project-operations.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import type { TitleConfig } from '../types/GameStartupConfig.ts'
import { resolveText } from '../types/data/LocalizedText.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { PlayerSystem } from './player.system.ts'

const spawnPoint = { id: 'spawn', name: 'spawn', components: [{ type: 'spawn-point', spawnId: 'player' }] }

interface Options {
  /** Slots with a save, oldest first. */
  saved?: SaveSlotId[]
  /** Change a save before it is put into its slot. */
  edit?: (file: SaveFile) => void
  title?: TitleConfig
  store?: false
  guest?: boolean
  prepare?: (store: Saves) => void
}

/** A game with a spawn point at (2, 0), a thing that counts as soon as the map runs, and its title page. */
async function title(options: Options = {}) {
  const game = await open()
  const { engine } = game
  applyEntityUpsert(game.data, spawnPoint as unknown as EntityDefinition)
  applyEntityUpsert(game.data, counter(1))
  applyEntityUpsert(game.data, hero('h1', 2))
  game.data.startup.title = options.title
  for (const map of Object.values(game.maps)) map.objectPlacements = [place('spawn', 2), place('counter', 0)]
  await engine.loadMap('room')

  const heard: string[] = []
  engine.events.on(EngineEvent.SAVE_LOADED, ({ slotId, place }) => void heard.push(`loaded ${slotId} ${place}`))
  engine.events.on(EngineEvent.SAVE_LOAD_FAILED, ({ slotId, reason }) => void heard.push(`failed ${slotId} ${reason}`))
  engine.events.on(EngineEvent.NEW_GAME_REQUESTED, () => void heard.push('new game'))

  const store = new Saves('p')
  let day = 0
  for (const slotId of options.saved ?? []) {
    await putSave(store, slotId, ++day, options.edit)
  }
  options.prepare?.(store)
  if (options.store !== false) engine.setSaveStore(() => store)
  if (options.guest) engine.setGuest(true)

  const menu = () => SessionState.get(game.scene(), MenuStateComponent)
  const page = () => topMenuPage(menu() as MenuStateComponent)
  return {
    ...game,
    heard,
    store,
    menu,
    page,
    async show() {
      const shown = await engine.openGame()
      await settled()
      return shown
    },
    rows: () => (menu() ? page().rows.map(({ id }) => id) : null),
    cursorRow: () => page().rows[page().cursor].id,
    details: (row: string) =>
      (page().rows.find(({ id }) => id === row)?.details ?? []).map(({ text }) => resolveText(text, 'en', 'en')),
    async pick(row: string) {
      const index = page().rows.findIndex(({ id }) => id === row)
      if (index < 0) throw new Error(`no row ${row}`)
      page().cursor = index
      engine.events.emit(EngineEvent.MENU_ROW_PICKED, { page: page().id, row })
      await settled()
    },
    isOpen: () => SessionState.get(game.scene(), TitleStateComponent) !== null,
    counted: () => engine.getRuntimeSnapshot()?.flags.count,
    stands() {
      const { mapId, tileX, tileY } = engine.getRuntimeSnapshot()?.players.local ?? {}
      return [mapId, tileX, tileY]
    },
  }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('a new game on the title page', async () => {
    await it('asks before the save of the game itself is lost, and only then', async () => {
      const game = await title({ saved: ['auto', '1'] })
      await game.show()
      await game.pick('new-game')
      expect([game.page().id, game.cursorRow(), game.heard]).toStrictEqual(['begin-anew', 'back', []])
      await game.pick('back')
      expect(game.rows()).toStrictEqual(['continue-game', 'new-game', 'options'])
      await game.pick('new-game')
      await game.pick('new-game')
      expect(game.heard).toStrictEqual(['new game'])

      const own = await title({ saved: ['1'] })
      await own.show()
      await own.pick('new-game')
      expect(own.heard).toStrictEqual(['new game'])
    })
  })

  await describe('the title page and the map behind it', async () => {
    await it('steps nothing of the map, and a new game then begins as if nobody had been there', async () => {
      const game = await title()
      expect(await game.show()).toBe(true)
      expect([game.engine.isRuntimeMode(), isRunPaused(game.scene()), game.rows()]).toStrictEqual([
        true,
        true,
        ['new-game', 'options'],
      ])
      let steps = 0
      const player = game.scene().world.get(PlayerSystem) as PlayerSystem
      const { onUpdate } = player
      player.onUpdate = () => void steps++
      game.frame(30)
      player.onUpdate = onUpdate
      expect([steps, game.counted()]).toStrictEqual([0, 0])

      await game.pick('new-game')
      expect([game.isOpen(), game.menu(), isRunPaused(game.scene())]).toStrictEqual([false, null, false])
      game.frame(8)
      expect([game.counted(), game.stands()]).toStrictEqual([1, ['room', 2, 0]])
    })

    await it('is no game that could be saved', async () => {
      const game = await title({ saved: ['1'] })
      const before = await game.store.list()
      await game.show()
      const answers: string[] = []
      game.engine.events.on(EngineEvent.SAVE_FAILED, ({ slotId, reason }) => void answers.push(`${slotId} ${reason}`))
      game.engine.events.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await settled()
      expect([answers, await game.store.list()]).toStrictEqual([['1 no-run'], before])
    })

    await it('ends for nothing but its own rows', async () => {
      const game = await title()
      await game.show()
      expect([game.engine.pauseRun(), game.engine.resumeRun()]).toStrictEqual([false, false])
      game.engine.leaveMenu()
      game.frame(3)
      expect([game.rows(), isRunPaused(game.scene())]).toStrictEqual([['new-game', 'options'], true])
    })

    await it('covers the whole surface, and goes with the run', async () => {
      const game = await title()
      await game.show()
      const cover = () => game.entities().filter((e) => e.name === 'title-ground' && e.isActive).length
      game.frame()
      expect(cover()).toBe(1)
      game.engine.setRuntimeMode(false)
      expect([cover(), game.isOpen(), game.menu(), isRunPaused(game.scene())]).toStrictEqual([0, false, null, false])
    })

    await it('is not there for a test run, nor where the project skips it', async () => {
      const test = await title({ saved: ['1'] })
      test.engine.setRuntimeMode(true)
      test.frame(8)
      // The one reading is the run's own (`SaveMenuSystem`).
      expect([test.isOpen(), test.menu(), test.counted(), test.store.lists]).toStrictEqual([false, null, 1, 1])

      const skipped = await title({ title: { skip: true } })
      await skipped.show()
      skipped.frame(8)
      expect([skipped.isOpen(), skipped.menu(), skipped.counted()]).toStrictEqual([false, null, 1])
    })
  })

  await describe('going on from the title page', async () => {
    await it('takes the newest save, focused, and says where it leads', async () => {
      const game = await title({ saved: ['2', 'auto', '1'] })
      await game.show()
      expect([game.rows(), game.cursorRow()]).toStrictEqual([['continue-game', 'new-game', 'options'], 'continue-game'])
      expect(game.details('continue-game')).toStrictEqual(['Slot 1', 'Cave', '1 minute'])
      await game.pick('continue-game')
      expect([game.heard, game.isOpen(), game.menu()]).toStrictEqual([['loaded 1 saved'], false, null])
      game.frame(3)
      expect([game.stands(), game.engine.getRuntimeSnapshot()?.gold.local]).toStrictEqual([['cave', 4, 3], 3])
    })

    await it('begins once, however often it is picked', async () => {
      const game = await title({ saved: ['1'] })
      await game.show()
      const { events } = game.engine
      for (const row of ['continue-game', 'continue-game', 'new-game']) {
        events.emit(EngineEvent.MENU_ROW_PICKED, { page: 'title', row })
      }
      expect(game.details('continue-game')[0]).toBe('One moment…')
      await settled()
      expect(game.heard).toStrictEqual(['loaded 1 saved'])
    })

    await it('goes past a damaged save, and says that it is there', async () => {
      const game = await title({ saved: ['2', '1'], prepare: (store) => store.damaged.add('1') })
      await game.show()
      expect(game.rows()).toStrictEqual(['continue-game', 'new-game', 'options', 'broken-1'])
      expect(game.details('continue-game')[0]).toBe('Slot 2')
      expect(game.details('broken-1')).toStrictEqual(['This save is damaged'])
    })

    const damaged = (canRestore: boolean) =>
      title({
        saved: ['2', '1'],
        prepare: (store) => {
          store.damaged.add('1')
          store.olderCopies.set('1', canRestore)
        },
      })

    await it('puts the older copy of a damaged save back, asked as on the save page', async () => {
      const game = await damaged(true)
      await game.show()
      await game.pick('broken-1')
      // No run is on that could be saved there, so "Start again here" is not among the answers.
      expect([game.page().id, game.rows(), game.cursorRow()]).toStrictEqual([
        'save-damaged',
        ['older-1', 'back'],
        'back',
      ])
      expect(game.details('older-1').slice(0, 2)).toStrictEqual(['Cave', '1 minute'])
      await game.pick('back')
      expect([game.page().id, game.cursorRow()]).toStrictEqual(['title', 'broken-1'])

      await game.pick('broken-1')
      await game.pick('older-1')
      expect([game.rows(), game.cursorRow()]).toStrictEqual([['continue-game', 'new-game', 'options'], 'continue-game'])
      expect(game.details('continue-game')[0]).toBe('Slot 1')
      await game.pick('continue-game')
      expect(game.heard).toStrictEqual(['loaded 1 saved'])
    })

    await it('says so where the copy could not be put back, and can be asked again', async () => {
      const game = await damaged(false)
      await game.show()
      await game.pick('broken-1')
      await game.pick('older-1')
      expect(game.details('broken-1')).toStrictEqual(['The older copy could not be put back', 'This save is damaged'])
      game.store.olderCopies.set('1', true)
      await game.pick('broken-1')
      await game.pick('older-1')
      expect(game.rows()).toStrictEqual(['continue-game', 'new-game', 'options'])
    })

    await it('has nothing to pick while the copy is on its way, and does not wait for ever', async () => {
      await withTimers(async (pass) => {
        const game = await damaged(true)
        await game.show()
        await game.pick('broken-1')
        game.store.hold = true
        await game.pick('older-1')
        expect(game.rows()).toStrictEqual(['waiting'])
        await pass(5000)
        expect(game.rows()).toStrictEqual(['look-again', 'new-game', 'options'])
      })
    })

    await it('offers the next one when a save turns out not to load', async () => {
      const game = await title({ saved: ['2', '1'] })
      await game.show()
      await game.store.remove('1')
      await game.pick('continue-game')
      expect(game.heard).toStrictEqual(['failed 1 no-save'])
      expect([game.rows(), game.cursorRow()]).toStrictEqual([
        ['continue-game', 'new-game', 'options', 'broken-1'],
        'continue-game',
      ])
      await game.pick('continue-game')
      expect(game.heard.at(-1)).toBe('loaded 2 saved')
    })

    await it('leaves every save where it is for a new game', async () => {
      const game = await title({ saved: ['1', '2', '3', 'auto'] })
      const before = await game.store.list()
      await game.show()
      await game.pick('new-game')
      game.frame(8)
      await settled()
      expect(await game.store.list()).toStrictEqual(before)
    })

    await it('has none on a host without saves, nor for a guest', async () => {
      for (const options of [{ store: false }, { guest: true }] as const) {
        const game = await title({ saved: ['1'], ...options })
        await game.show()
        expect(game.rows()).toStrictEqual(['new-game', 'options'])
      }
    })
  })

  await describe('a store that takes its time', async () => {
    const slow = (options: Options = {}) =>
      title({
        saved: ['1'],
        ...options,
        prepare: (store) => {
          store.hold = true
        },
      })

    await it('has nothing to pick before the answer, so no row moves away under a finger', async () => {
      await withTimers(async (pass) => {
        const game = await slow()
        await game.show()
        expect([game.menu(), isRunPaused(game.scene())]).toStrictEqual([null, true])
        await pass(249)
        expect(game.menu()).toBeNull()
        await pass(1)
        expect(game.rows()).toStrictEqual(['waiting'])
        await game.store.release()
        expect([game.rows(), game.cursorRow()]).toStrictEqual([
          ['continue-game', 'new-game', 'options'],
          'continue-game',
        ])
        // The late timers find nothing to do any more.
        const { revision } = game.menu() as MenuStateComponent
        await pass(10_000)
        expect(game.menu()?.revision).toBe(revision)
      })
    })

    await it('does not hold the player up for ever, and can be asked again', async () => {
      await withTimers(async (pass) => {
        const game = await slow()
        await game.show()
        await pass(5000)
        expect([game.rows(), game.cursorRow()]).toStrictEqual([['look-again', 'new-game', 'options'], 'look-again'])
        await game.pick('look-again')
        expect(game.rows()).toStrictEqual(['waiting'])
        await game.store.release()
        expect(game.rows()).toStrictEqual(['continue-game', 'new-game', 'options'])
      })
    })

    await it('takes an answer that comes too late where no row moves by it, and one can go on from it', async () => {
      await withTimers(async (pass) => {
        const game = await slow()
        await game.show()
        await pass(5000)
        game.page().cursor = 1
        const lines = () => game.page().rows.map(({ details }) => details?.length ?? 0)
        const before = lines()
        await game.store.release()
        expect([game.rows(), game.cursorRow()]).toStrictEqual([['continue-game', 'new-game', 'options'], 'new-game'])
        expect([lines(), game.details('continue-game')]).toStrictEqual([before, ['Slot 1']])
        await game.pick('continue-game')
        expect(game.heard).toStrictEqual(['loaded 1 saved'])
      })
    })

    await it('leaves the page as it is where a late answer would move a row, and has it when asked', async () => {
      await withTimers(async (pass) => {
        const cases: [SaveSlotId[], string[]][] = [
          [[], ['new-game', 'options']],
          [['2'], ['continue-game', 'new-game', 'options', 'broken-2']],
        ]
        for (const [damagedSlots, rows] of cases) {
          const game = await title({
            saved: damagedSlots.length > 0 ? ['1'] : [],
            prepare: (store) => {
              for (const slotId of damagedSlots) store.damaged.add(slotId)
              store.hold = true
            },
          })
          await game.show()
          await pass(5000)
          game.page().cursor = 1
          await game.store.release()
          expect([game.rows(), game.cursorRow()]).toStrictEqual([['look-again', 'new-game', 'options'], 'new-game'])
          game.store.hold = false
          await game.pick('look-again')
          expect(game.rows()).toStrictEqual(rows)
        }
      })
    })

    await it('takes no late answer once the player has begun', async () => {
      await withTimers(async (pass) => {
        const game = await slow()
        await game.show()
        await pass(5000)
        await game.pick('new-game')
        const rows = game.rows()
        await game.store.release()
        expect(game.rows()).toStrictEqual(rows)
      })
    })

    await it('says so when it cannot be read', async () => {
      const game = await title({
        saved: ['1'],
        prepare: (store) => {
          store.broken = true
        },
      })
      await game.show()
      expect(game.rows()).toStrictEqual(['look-again', 'new-game', 'options'])
    })

    await it('answers nobody once the page is gone', async () => {
      await withTimers(async (pass) => {
        const game = await slow()
        await game.show()
        game.engine.setRuntimeMode(false)
        await game.store.release()
        await pass(10_000)
        expect([game.menu(), isRunPaused(game.scene())]).toStrictEqual([null, false])
      })
    })
  })

  await describe('arriving somewhere else than one has saved', async () => {
    const arrive = async (stands: Partial<PlayerRecord>) => {
      const edit = ({ record }: SaveFile) => void Object.assign(record.players.local, stands)
      const game = await title({ saved: ['1'], edit })
      await game.show()
      await game.pick('continue-game')
      return game
    }

    await it('tells the player why, and the game waits until that is read', async () => {
      const game = await arrive({ tileX: 99 })
      expect([game.heard, game.rows(), game.cursorRow()]).toStrictEqual([
        ['loaded 1 spawn-point'],
        ['told', 'continue'],
        'continue',
      ])
      expect(resolveText(game.page().rows[0].label, 'en', 'en')).toContain('beginning of this map')
      const before = game.stands()
      game.frame(20)
      expect([isRunPaused(game.scene()), game.stands()]).toStrictEqual([true, before])
      await game.pick('continue')
      expect([game.menu(), isRunPaused(game.scene()), game.stands()]).toStrictEqual([null, false, ['cave', 2, 0]])
    })

    await it('has another word for a map that is gone', async () => {
      const game = await arrive({ mapId: 'attic' })
      expect(game.heard).toStrictEqual(['loaded 1 start-map'])
      expect(resolveText(game.page().rows[0].label, 'en', 'en')).toContain('is gone')
      expect(game.stands()[0]).toBe('room')
    })
  })
}
