/**
 * The snapshot pair: what the live world puts into the save record and what
 * comes back out of it, including from a file nobody checked.
 */

import { describe, expect, it } from '@gjsify/unit'
import { Component, Entity, EventEmitter, Logger, Scene } from 'excalibur'
import {
  emptyPlayerRecord,
  emptySaveRecord,
  GameSaveStateComponent,
  LOCAL_PLAYER_ID,
  migrateSaveRecord,
} from '../components/game-save-state.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'
import type { ComponentSpec, ComponentSpecRegistry } from '../entity/component-spec.ts'
import { BUILT_IN_COMPONENT_SPECS } from '../entity/registry.ts'
import { buildStatsComponent } from '../entity/specs/stats.ts'
import { StatsSystem } from '../systems/stats.system.ts'
import type { ItemDefinition } from '../types/data/items.ts'
import type { EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { captureSnapshot, restoreSnapshot } from './save-snapshot.ts'

class LidComponent extends Component {
  constructor(public open: boolean) {
    super()
  }
}

/** A `saved: 'world'` spec, which the built-in ones do not have yet. */
const lidSpec: ComponentSpec = {
  type: 'lid',
  system: 'core',
  fields: [],
  editor: { label: 'Lid', icon: 'x' },
  build: () => new LidComponent(false),
  saved: 'world',
  save: {
    read: (entity) => entity.get(LidComponent)?.open,
    apply: (entity, data) => {
      const lid = entity.get(LidComponent)
      if (lid && typeof data === 'boolean') lid.open = data
    },
  },
}
const REGISTRY: ComponentSpecRegistry = { ...BUILT_IN_COMPONENT_SPECS, lid: lidSpec }

const MAIL: ItemDefinition = {
  id: 'mail',
  name: 'Mail',
  kind: 'gear',
  slot: 'body',
  modifiers: { maxHp: 2 },
} as unknown as ItemDefinition

function hero(playerId?: string): Entity {
  const entity = new Entity()
  entity.addComponent(new PlayerComponent(playerId))
  entity.addComponent(buildStatsComponent({ type: 'stats', maxHp: 5, expToNext: 10 }))
  return entity
}

function chest(id: string): Entity {
  const entity = new Entity()
  entity.addComponent(new PlacementIdComponent(id))
  entity.addComponent(new LidComponent(false))
  return entity
}

/** A map in the middle of a run, as a door leaves it: entities there, stats seeded, no frame yet. */
function world(entities: Entity[], record: unknown = undefined) {
  const scene = new Scene()
  SessionState.set(scene, new RuntimeModeComponent())
  SessionState.set(scene, new GameSaveStateComponent(migrateSaveRecord(record)))
  for (const entity of entities) scene.world.add(entity)
  const system = new StatsSystem(new EventEmitter<EngineEventMap>(), [MAIL])
  system.onInitialize(scene.world, scene)
  return { scene, system }
}

const block = (entity: Entity) => {
  const live = entity.get(StatsRuntimeComponent)
  return live ? { hp: live.hp, maxHp: live.maxHp, level: live.level, exp: live.exp, toNext: live.expToNext } : null
}

const saving = (stats: unknown) => {
  const record = emptySaveRecord()
  record.players[LOCAL_PLAYER_ID] = { ...emptyPlayerRecord(), components: { stats } }
  return record
}

async function warnings(run: () => void): Promise<string[]> {
  const logger = Logger.getInstance()
  const original = logger.warn
  const seen: string[] = []
  logger.warn = (...args: unknown[]) => void seen.push(args.join(' '))
  try {
    run()
  } finally {
    logger.warn = original
  }
  return seen
}

export default async () => {
  await describe('save snapshot — out and back', async () => {
    await it('is the identity, through a file', async () => {
      const [me, box] = [hero(), chest('box')]
      const { scene } = world([me, box, chest('other')])
      const live = me.get(StatsRuntimeComponent)
      if (!live) throw new Error('the hero has no live block')
      live.hp = 2
      live.exp = 4
      const lid = box.get(LidComponent)
      if (lid) lid.open = true
      const record = captureSnapshot(scene, REGISTRY)
      expect(record.players.local.components).toStrictEqual({ stats: { hp: 2, outOf: 5, level: 1, exp: 4 } })
      expect(record.world.components).toStrictEqual({ box: { lid: true }, other: { lid: false } })

      const file = migrateSaveRecord(JSON.parse(JSON.stringify(record)))
      const [me2, box2] = [hero(), chest('box')]
      const next = world([me2, box2, chest('other')], file)
      restoreSnapshot(next.scene, file, REGISTRY)
      next.system.onUpdate(16)
      expect(block(me2)).toStrictEqual({ hp: 2, maxHp: 5, level: 1, exp: 4, toNext: 10 })
      expect(box2.get(LidComponent)?.open).toBe(true)
      expect(captureSnapshot(next.scene, REGISTRY)).toStrictEqual(record)
    })

    await it('leaves the scene’s own record alone and remembers other maps', async () => {
      const { scene } = world([hero(), chest('here')], { world: { components: { far: { lid: true } } } })
      const store = SessionState.get(scene, GameSaveStateComponent)
      const before = JSON.stringify(store?.record)
      expect(captureSnapshot(scene, REGISTRY).world.components).toStrictEqual({
        far: { lid: true },
        here: { lid: false },
      })
      expect(JSON.stringify(store?.record)).toBe(before)
    })

    await it('has nothing of a spec that does not say `saved`, and reads each thing once', async () => {
      let reads = 0
      const counted: ComponentSpec = { ...lidSpec, save: { read: () => void reads++, apply: () => {} } }
      const things = Array.from({ length: 50 }, (_, i) => chest(`c${i}`))
      const { scene } = world([hero(), ...things])
      const record = captureSnapshot(scene, { ...REGISTRY, lid: counted })
      expect(reads).toBe(50)
      expect(record.world.components).toStrictEqual({})
      const silent = captureSnapshot(scene, { lid: { ...lidSpec, saved: false }, visual: REGISTRY.visual })
      expect(silent).toStrictEqual(emptySaveRecord())
    })

    await it('keeps a type it does not know and does not apply it', async () => {
      const mood = { calm: 3 }
      const file = { schemaVersion: 9, players: { local: { components: { mood, constructor: mood } } } }
      const me = hero()
      const { scene } = world([me], file)
      const seen = await warnings(() => restoreSnapshot(scene, migrateSaveRecord(file), REGISTRY))
      expect(seen).toStrictEqual([])
      expect(block(me)?.hp).toBe(5)
      const again = captureSnapshot(scene, REGISTRY)
      expect(again.schemaVersion).toBe(9)
      expect(again.players.local.components.mood).toStrictEqual(mood)
    })

    await it('touches only the local player', async () => {
      const [ana, ben] = [hero('ana'), hero('ben')]
      const record = migrateSaveRecord({
        players: {
          ana: { components: { stats: { hp: 1, level: 1, exp: 0 } } },
          ben: { components: { stats: { hp: 3, level: 1, exp: 0 } } },
        },
      })
      const { scene } = world([ana, ben], record)
      restoreSnapshot(scene, record, REGISTRY, 'ana')
      expect([block(ana)?.hp, block(ben)?.hp]).toStrictEqual([1, 5])
      const after = captureSnapshot(scene, REGISTRY, 'ana')
      expect(after.players.ben).toStrictEqual(record.players.ben)
    })
  })

  await describe('save snapshot — hit points from a file', async () => {
    const restored = async (stats: unknown) => {
      const me = hero()
      const { scene, system } = world([me])
      const seen = await warnings(() => restoreSnapshot(scene, saving(stats), REGISTRY))
      system.onUpdate(16)
      return { ...block(me), warned: seen.length }
    }
    const START = { hp: 5, maxHp: 5, level: 1, exp: 0, toNext: 10 }

    await it('ignores what makes no sense, with one warning and no throw', async () => {
      const junk = [null, 7, 'x', [], { hp: -1 }, { hp: 0 }, { hp: Number.NaN }, { hp: 1.5 }, { hp: '2' }]
      const worse = [{ level: 0 }, { level: 1e9 }, { level: Number.POSITIVE_INFINITY }, { exp: 10 }, { exp: -1 }]
      for (const stats of [...junk, ...worse, { hp: -1, level: {}, exp: null }]) {
        expect(await restored(stats)).toStrictEqual({ ...START, warned: 1 })
      }
    })

    await it('keeps the good values beside a bad one, and misses nothing silently absent', async () => {
      expect(await restored({ hp: 2, level: 1, exp: 99 })).toStrictEqual({ ...START, hp: 2, warned: 1 })
      expect(await restored({ hp: 2 })).toStrictEqual({ ...START, hp: 2, warned: 0 })
      // The game has fewer hearts today.
      expect(await restored({ hp: 6 })).toStrictEqual({ ...START, warned: 0 })
      expect(await restored({})).toStrictEqual({ ...START, warned: 0 })
      // They had all of them, or not, when there were three.
      expect(await restored({ hp: 3, outOf: 3 })).toStrictEqual({ ...START, warned: 0 })
      expect(await restored({ hp: 2, outOf: 3 })).toStrictEqual({ ...START, hp: 2, warned: 0 })
      expect(await restored({ hp: 2, outOf: '2' })).toStrictEqual({ ...START, hp: 2, warned: 1 })
    })

    await it('gives a grown hero the maximum and the next threshold of that level', async () => {
      expect(await restored({ hp: 7, level: 3, exp: 20 })).toStrictEqual({
        hp: 7,
        maxHp: 7,
        level: 3,
        exp: 20,
        toNext: 23,
        warned: 0,
      })
    })

    await it('counts hearts the equipped gear adds', async () => {
      const record = saving({ hp: 7, level: 1, exp: 0 })
      record.players.local.bag = { mail: 1 }
      record.players.local.equipped = { body: 'mail' }
      const me = hero()
      const { scene, system } = world([me], record)
      const seen = await warnings(() => restoreSnapshot(scene, record, REGISTRY))
      system.onUpdate(16)
      expect(seen).toStrictEqual([])
      expect([block(me)?.hp, block(me)?.maxHp]).toStrictEqual([7, 7])
    })

    await it('leaves a hero without a stat block without one', async () => {
      const me = new Entity()
      me.addComponent(new PlayerComponent())
      const { scene } = world([me])
      restoreSnapshot(scene, saving({ hp: 2 }), REGISTRY)
      expect(block(me)).toBe(null)
    })
  })
}
