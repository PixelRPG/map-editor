/**
 * "When it is defeated", in a played project: the list of an enemy begins
 * before its body goes and runs to its end without it.
 */

import { named } from '../utils/named.fixture.ts'
import { heard } from '../utils/heard.fixture.ts'
import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Logger } from 'excalibur'
import { CollisionComponent, DefeatListComponent, PlacementIdComponent, TriggerComponent } from '../components/index.ts'
import { memorySaves } from '../services/memory-save-store.ts'
import { applyEntityUpsert, applyFlagUpsert, applyGameSystemsSet } from '../sync/project-operations.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { DOM_AVAILABLE, open, place } from './played-project.ts'
import type { ProjectLoader } from './project-loader.ts'

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
const say = (text: string) => ({ id: `say-${text}`, type: 'show-text', text })
const set = (flag: string) => ({ id: `set-${flag}`, type: 'set-flag', flag, value: true })
const wait = (ms: number) => ({ id: `wait-${ms}`, type: 'wait', ms })

interface Guard {
  actions: unknown[]
  once?: boolean
  respawn?: boolean
  components?: unknown[]
  fighting?: boolean
}

/** A hero at (0, 0), two guards out of reach, and a gate that a flag opens. */
async function play({ actions, once, respawn = false, components = [], fighting = true }: Guard) {
  Logger.getInstance().clearAppenders()
  const game = await open()
  const { engine, data, maps } = game
  const define = (id: string, components: unknown[], states?: unknown[]) =>
    applyEntityUpsert(data, { id, name: id, components, states } as unknown as EntityDefinition)
  define('spawn', [{ type: 'spawn-point', spawnId: 'player' }])
  define('guard', [
    { type: 'movement', tilesPerSec: 2 },
    { type: 'stats', maxHp: 1 },
    { type: 'hostile', behaviour: 'stationary', aggroTiles: 1, contactDamage: 0, respawn },
    { type: 'hurtbox' },
    { type: 'trigger', on: 'defeated', ...(once ? { once } : {}) },
    { type: 'actions', actions },
    ...components,
  ])
  define('gate', [{ type: 'collision' }], [
    { id: 'open', when: { flag: 'open' }, components: [{ type: 'collision', blocking: false }] },
  ])
  define('talker', [
    { type: 'trigger', on: 'auto' },
    { type: 'actions', actions: [say('scene')] },
  ])
  for (const id of ['open', 'late'])
    applyFlagUpsert(data, { id, name: id, kind: 'yes-no', initial: false, scope: 'game' })
  applyFlagUpsert(data, { id: 'own', name: 'own', kind: 'yes-no', initial: false, scope: 'thing' })
  applyGameSystemsSet(data, { 'combat-action': { enabled: fighting } })
  const placed = [place('spawn', 0), place('g1', 4, 'guard'), place('g2', 5, 'guard'), place('gate', 3)]
  maps.room.objectPlacements = placed
  maps.cave.objectPlacements = [place('spawn', 0)]
  engine.projectChanged()
  await engine.loadMap('room')
  // The rig stands in for the engine's constructor, which does this.
  const { loader } = engine as unknown as { loader: ProjectLoader }
  engine.events.on(EngineEvent.TELEPORT_REQUESTED, (to) =>
    loader.teleport(to.targetMapId, to.targetTileX, to.targetTileY, to.facing),
  )
  engine.setSaveStore(memorySaves())

  const said: string[] = []
  engine.events.on(EngineEvent.SHOW_TEXT_REQUESTED, ({ text }) => void said.push(heard(text)))
  const thing = (id: string) =>
    game.entities().find((e) => e.isActive && e.get(PlacementIdComponent)?.id === id) as Actor | undefined
  const rig = {
    ...game,
    said,
    thing,
    placed,
    start() {
      engine.setRuntimeMode(true)
      game.frame(3)
    },
    beat(...ids: string[]) {
      for (const id of ids) {
        const target = thing(id)
        if (!target) throw new Error(`no ${id} to beat`)
        engine.events.emit(EngineEvent.DAMAGE_DEALT, { target: named(target), amount: 9 })
      }
    },
    /** Put the text box away. */
    read() {
      engine.events.emit(EngineEvent.DIALOGUE_CLOSED, {} as never)
      game.frame(2)
    },
    async go(map: string) {
      await engine.loadMap(map, { keepRuntimeMode: true, spawnOverride: { tileX: 0, tileY: 3, facing: 'left' } })
      game.frame(3)
    },
    state: () => engine.getRuntimeSnapshot()!,
    lists: () => game.entities().filter((e) => e.has(DefeatListComponent)).length,
  }
  return rig
}

export default async () => {
  await describe('the list of somebody who is defeated', async () => {
    if (!DOM_AVAILABLE) return

    await it('sets a flag, gives an item and opens a gate, and is gone after it', async () => {
      const game = await play({ actions: [set('open'), { id: 'give', type: 'give-item', itemId: 'apple', qty: 1 }] })
      game.start()
      const isShut = () => game.thing('gate')?.has(CollisionComponent)
      expect([isShut(), game.state().flags.open]).toStrictEqual([true, false])
      game.beat('g1')
      game.frame(2)
      expect([isShut(), game.state().flags.open]).toStrictEqual([false, true])
      expect(game.state().players.local.bag).toStrictEqual({ apple: 1 })
      expect([game.thing('g1'), game.lists()]).toStrictEqual([undefined, 0])
    })

    await it('begins while the body is there, and goes on when it is gone', async () => {
      const game = await play({ actions: [say('ouch'), wait(100), set('late')] })
      game.start()
      let wasThere = false
      game.engine.events.on(EngineEvent.SHOW_TEXT_REQUESTED, () => {
        wasThere = game.thing('g1') !== undefined
      })
      game.beat('g1')
      expect([wasThere, game.said]).toStrictEqual([true, ['ouch']])
      game.frame(5)
      expect([game.thing('g1'), game.state().flags.late]).toStrictEqual([undefined, false])
      game.read()
      game.frame(10)
      expect([game.state().flags.late, game.lists()]).toStrictEqual([true, 0])
    })

    await it('says the words of the thing first, and keeps its own flags', async () => {
      const game = await play({ actions: [set('own')], components: [{ type: 'dialogue', lines: ['My gate!'] }] })
      game.start()
      game.beat('g1')
      expect(game.said).toStrictEqual(['My gate!'])
      game.read()
      expect(game.state().thingFlags).toStrictEqual({ g1: { own: true } })
    })

    await it('leads through a door at its end, and the body stays gone', async () => {
      const cave = { type: 'teleport', targetMapId: 'cave', targetTileX: 1, targetTileY: 1 }
      for (const guard of [{ actions: [say('come')], components: [cave] }, { actions: [{ id: 't', ...cave }] }]) {
        const game = await play(guard)
        game.start()
        game.beat('g1')
        game.read()
        await settled()
        await game.engine.whenSettled()
        await settled()
        expect(game.engine.currentMapId).toBe('cave')
        expect(game.state().removedThings).toStrictEqual(['g1'])
      }
    })
  })

  await describe('a list per defeat', async () => {
    if (!DOM_AVAILABLE) return
    const count = [{ id: 'more', type: 'change-counter', flag: 'count', amount: 1 }]

    await it('runs each time one that comes back is beaten', async () => {
      const game = await play({ actions: count, respawn: true })
      game.start()
      game.beat('g2')
      game.frame(330)
      game.beat('g2')
      game.frame(2)
      expect(game.state().flags.count).toBe(2)
    })

    await it('with "once" runs a single time, also after coming back, a door, a save and a load', async () => {
      const game = await play({ actions: count, respawn: true, once: true })
      game.start()
      game.beat('g2')
      game.frame(330)
      game.beat('g2')
      game.frame(2)
      expect(game.state().flags.count).toBe(1)
      await game.go('cave')
      await game.go('room')
      game.beat('g2')
      game.frame(2)
      expect(game.state().flags.count).toBe(1)

      game.engine.events.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await settled()
      const content = await game.engine.saveStore?.read('1')
      if (!content || !('file' in content)) throw new Error('nothing was saved')
      expect(content.file.record.world.defeatedOnce).toStrictEqual(['g2'])
      expect(await game.engine.newGame()).toBe(true)
      game.frame(3)
      game.beat('g2')
      game.frame(2)
      expect(game.state().flags.count).toBe(1)
      expect(await game.engine.loadSave(content.file)).toBe(null)
      game.frame(3)
      game.beat('g2', 'g1')
      game.frame(2)
      // The other guard has a list of its own.
      expect(game.state().flags.count).toBe(2)
    })

    await it('leaves nothing in the record of a game that does not use it', async () => {
      const game = await play({ actions: count })
      game.start()
      game.beat('g2')
      game.frame(2)
      game.engine.events.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await settled()
      const content = await game.engine.saveStore?.read('1')
      if (!content || !('file' in content)) throw new Error('nothing was saved')
      expect('defeatedOnce' in content.file.record.world).toBe(false)
    })
  })

  await describe('a defeat while something else goes on', async () => {
    if (!DOM_AVAILABLE) return
    const scene = async (actions: unknown[], more: Partial<Guard> = {}) => {
      const game = await play({ actions, ...more })
      game.maps.room.objectPlacements = [...game.placed, place('talker', 2)]
      await game.engine.loadMap('room')
      game.start()
      expect(game.said).toStrictEqual(['scene'])
      return game
    }

    await it('waits for the end of a scene, one after the other', async () => {
      const game = await scene([say('ouch'), set('open')])
      game.beat('g1', 'g2')
      game.frame(3)
      expect([game.said, game.thing('g1'), game.state().flags.open]).toStrictEqual([['scene'], undefined, false])
      game.read()
      expect(game.said).toStrictEqual(['scene', 'ouch'])
      game.read()
      expect([game.said, game.state().flags.open]).toStrictEqual([['scene', 'ouch', 'ouch'], true])
      game.read()
      expect(game.lists()).toBe(0)
      expect([...game.state().removedThings].sort()).toStrictEqual(['g1', 'g2'])
    })

    await it('is not lost through a door that is taken before it begins: the enemy stands there again', async () => {
      const game = await scene([set('open')])
      game.beat('g1')
      game.frame(2)
      expect(game.state().removedThings).toStrictEqual([])
      game.engine.events.emit(EngineEvent.TELEPORT_REQUESTED, { targetMapId: 'cave', targetTileX: 1, targetTileY: 1 })
      await settled()
      await game.engine.whenSettled()
      await game.go('room')
      game.read()
      expect(game.state().flags.open).toBe(false)
      game.beat('g1')
      game.frame(2)
      expect([game.state().flags.open, game.state().removedThings]).toStrictEqual([true, ['g1']])
    })

    await it('cannot be saved in between', async () => {
      const game = await play({ actions: [say('ouch')] })
      game.start()
      const answers: string[] = []
      game.engine.events.on(EngineEvent.SAVE_FAILED, ({ reason }) => void answers.push(reason))
      game.beat('g1')
      game.beat('g2')
      // The first list has ended, the second begins with the next frame.
      game.engine.events.emit(EngineEvent.DIALOGUE_CLOSED, {} as never)
      game.engine.events.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await settled()
      expect(answers).toStrictEqual(['busy'])
    })

    await it('stands still in a pause and goes on after it', async () => {
      const game = await play({ actions: [wait(100), set('late')] })
      game.start()
      game.beat('g1')
      game.frame(2)
      game.engine.pauseRun()
      game.frame(60)
      expect(game.state().flags.late).toBe(false)
      game.engine.resumeRun()
      game.frame(8)
      expect(game.state().flags.late).toBe(true)
    })

    await it('ends with the run', async () => {
      const game = await play({ actions: [say('ouch'), set('late')] })
      game.start()
      game.beat('g1', 'g2')
      game.frame()
      game.engine.setRuntimeMode(false)
      expect(game.lists()).toBe(0)
      expect(await game.engine.newGame()).toBe(true)
      game.frame(3)
      game.read()
      expect([game.state().flags.late, game.thing('g1') !== undefined]).toStrictEqual([false, true])
    })
  })

  await describe('with fighting switched off', async () => {
    if (!DOM_AVAILABLE) return

    await it('nobody is defeated, and the choice is kept', async () => {
      const game = await play({ actions: [set('open')], fighting: false })
      game.start()
      game.frame(5)
      expect(game.thing('g1')?.get(TriggerComponent)?.on).toBe('defeated')
      expect([game.state().flags.open, game.lists()]).toStrictEqual([false, 0])
      const guard = game.data.entityLibrary?.find(({ id }) => id === 'guard')
      expect(guard?.components.find(({ type }) => type === 'trigger')).toStrictEqual({
        type: 'trigger',
        on: 'defeated',
      })
    })
  })
}
