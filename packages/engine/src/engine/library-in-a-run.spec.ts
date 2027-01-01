/** Whoever leads a run builds in the library while a friend plays on: both have the change, and nothing is lost. */

import { describe, expect, it } from '@gjsify/unit'
import {
  CarriesComponent,
  EditWaitsComponent,
  GameSaveStateComponent,
  PlacementIdComponent,
  PlayerActorComponent,
  StatsRuntimeComponent,
} from '../components/index.ts'
import { livingMaps } from '../services/scene-life.ts'
import {
  applyEntityRemove,
  applyEntityUpsert,
  applyFlagUpsert,
  applyItemUpsert,
  applyRoutineUpsert,
  createEntityUpsertOp,
} from '../sync/project-operations.ts'
import { applyRecordOp } from '../sync/project-record.ts'
import type { EntityDefinition, GameProjectData } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { named } from '../utils/named.fixture.ts'
import { SessionState } from '../utils/session-state.ts'
import { friendBefore, guard, speaks, thing } from './library-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { say } from './talk-rig.ts'
import { GUEST } from './two-devices-rig.ts'

const STONE = [{ type: 'collision' }, { type: 'trigger', on: 'action-button' }, { type: 'carriable' }]
const CONDITION = { type: 'flag-is', flag: 'open', equals: true }

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('the library in a run that goes on', async () => {
    await it('says the new words when the friend asks the next time, at both devices', async () => {
      const { edit, asks, along } = await friendBefore(speaks('Old'))
      expect(await asks()).toStrictEqual(['Old'])
      await edit((data) => void applyEntityUpsert(data, thing(speaks('New'))))
      expect([await asks(), along.problem]).toStrictEqual([['New'], null])
    })

    await it('ends a talk with the words it began with, and has the new ones after it', async () => {
      const { edit, asks, press, readOn, heard } = await friendBefore([
        { type: 'collision' },
        { type: 'trigger', on: 'action-button' },
        { type: 'actions', actions: [say('Old'), say('Old end')] },
      ])
      await press()
      await edit((data) => void applyEntityUpsert(data, thing(speaks('New'))))
      const rest = heard.length
      await readOn()
      expect(heard.slice(rest)).toStrictEqual(['Old end'])
      expect(await asks()).toStrictEqual(['New'])
    })

    await it('does not open again what was opened', async () => {
      const { edit, asks } = await friendBefore(speaks('Gold', true))
      expect(await asks()).toStrictEqual(['Gold'])
      await edit((data) => void applyEntityUpsert(data, thing(speaks('More gold', true))))
      expect(await asks()).toStrictEqual([])
    })

    await it('heals nobody who gets another name', async () => {
      const { edit, hearts, bodies, leader } = await friendBefore(guard(5))
      const [target] = bodies()
      if (target) leader.game.scene().mapEvents.emit(EngineEvent.DAMAGE_DEALT, { target: named(target), amount: 3 })
      await edit((data) => void applyEntityUpsert(data, thing(guard(6), 'Ogre')))
      expect(hearts()).toStrictEqual([2, 2])
    })

    await it('takes what was deleted off the map at both, and brings it back with the undo', async () => {
      const { edit, bodies } = await friendBefore(speaks('Old'))
      const there = () => bodies().map((one) => one !== undefined)
      await edit((data) => applyEntityRemove(data, 'thing'))
      expect(there()).toStrictEqual([false, false])
      await edit((data) => void applyEntityUpsert(data, thing(speaks('Old'))))
      expect(there()).toStrictEqual([true, true])
    })

    await it('lets a friend in who comes after an edit, of whatever kind it was', async () => {
      const edits: readonly [string, (data: GameProjectData) => void][] = [
        ['thing', (data) => void applyEntityUpsert(data, thing(speaks('New')))],
        ['item', (data) => void applyItemUpsert(data, { id: 'pear', name: 'Pear', kind: 'key' })],
        [
          'flag',
          (data) => void applyFlagUpsert(data, { id: 'f', name: 'f', kind: 'yes-no', initial: true, scope: 'game' }),
        ],
        ['list', (data) => void applyRoutineUpsert(data, { id: 'r', name: 'r', actions: [say('Hm')] })],
      ]
      const refused: string[] = []
      for (const [what, change] of edits) {
        const rig = await friendBefore(speaks('Old'))
        rig.leave()
        await rig.pass(300)
        await rig.edit(change)
        const line = rig.newLine()
        rig.engine.together.lead(line.host, { name: 'Fox', place: 1 })
        const along = rig.guest.game.engine.together.playAlong(line.guest)
        await rig.pass(1500)
        if (along.problem) refused.push(`${what}: ${along.problem}`)
        const [led, theirs] = rig.runProjects().map((project) => JSON.stringify(project))
        if (led !== theirs) refused.push(`${what}: they have another one`)
      }
      expect(refused).toStrictEqual([])
    })

    await it('has what two people change of the same person at once, for the friend who plays', async () => {
      const { data, edit, asks, bodies } = await friendBefore(speaks('Old'))
      const before = structuredClone(data.entityLibrary?.find(({ id }) => id === 'thing')) as EntityDefinition
      // Whoever leads gives them other words, and a second builder another name, without having seen that.
      await edit((project) => void applyEntityUpsert(project, { ...structuredClone(before), ...thing(speaks('New')) }))
      const entity = { ...structuredClone(before), name: 'Ann' }
      await edit((project) => {
        applyRecordOp(project, createEntityUpsertOp({ peerId: 'builder', seq: 1, entity, before }))
      })
      expect(data.entityLibrary?.find(({ id }) => id === 'thing')?.name).toBe('Ann')
      expect(await asks()).toStrictEqual(['New'])
      expect(bodies().every((body) => body !== undefined)).toBe(true)
    })

    await it('builds a thing again that was over a head, once it is put down', async () => {
      const rig = await friendBefore(STONE, { canCarry: true })
      const act = () =>
        rig.leader.game.scene().mapEvents.emit(EngineEvent.PLAYER_ACTION_PRESSED, {
          playerId: GUEST,
          tileX: 7,
          tileY: 5,
          facing: 'right',
        })
      const carried = () =>
        [rig.leader, rig.guest].map((one) => rig.hero(one, GUEST)?.get(CarriesComponent)?.thing.isActive ?? null)
      act()
      await rig.pass(600)
      const [held] = rig.bodies()
      await rig.edit((data) => void applyEntityUpsert(data, thing([...STONE, { type: 'hurtbox' }], 'Rock')))
      expect([carried(), held?.has(EditWaitsComponent)]).toStrictEqual([[true, true], true])
      act()
      await rig.pass(800)
      const [now] = rig.bodies()
      expect([carried(), now === held, now?.has(EditWaitsComponent)]).toStrictEqual([[null, null], false, false])
    })

    await it('changes the things of a map only the friend is on', async () => {
      const rig = await friendBefore(speaks('Old'))
      for (const { game } of [rig.leader, rig.guest])
        game.maps.cave.objectPlacements = [{ id: 'far', defId: 'thing', layerId: 'ground', tileX: 3, tileY: 3 }]
      await rig.goTo('cave')
      expect([rig.engine.currentMapId, rig.guest.game.engine.currentMapId]).toStrictEqual(['room', 'cave'])
      await rig.edit((data) => void applyEntityUpsert(data, thing(guard(4))))
      const far = [rig.leader, rig.guest].map(
        ({ game }) =>
          livingMaps(game.scene().engine)
            .flatMap(({ world }) => world.entities)
            .find((one) => one.isActive && one.get(PlacementIdComponent)?.id === 'far')
            ?.get(StatsRuntimeComponent)?.hp,
      )
      expect([far, rig.along.problem]).toStrictEqual([[4, 4], null])
    })

    await it('shows a hero as they look now at once, and lets them be as fast as they were', async () => {
      const rig = await friendBefore(speaks('Old'))
      const heroes = () =>
        [rig.leader, rig.guest].map((one) => {
          const hero = rig.hero(one, GUEST)?.get(PlayerActorComponent)
          return hero && [hero.sheetId, hero.speedPxPerSec]
        })
      const [before] = heroes()
      await rig.edit((data) => {
        const hero = data.entityLibrary?.find(({ id }) => id === data.playerActorId) as EntityDefinition
        const components = hero.components.map((one) => {
          if (one.type === 'visual') return { ...one, spriteSetId: 'coat' }
          return one.type === 'movement' ? { ...one, tilesPerSec: 1 } : one
        })
        applyEntityUpsert(data, { ...hero, name: 'Ida', components })
      })
      const now = ['coat', before?.[1]]
      expect(heroes()).toStrictEqual([now, now])
      expect(rig.along.problem).toBe(null)
    })

    await it('asks anew who is only there at times', async () => {
      const rig = await friendBefore(speaks('Old'))
      const there = () => rig.bodies().map((one) => one !== undefined)
      const sometimes = (data: GameProjectData) => {
        applyFlagUpsert(data, { id: 'open', name: 'open', kind: 'yes-no', initial: false, scope: 'game' })
        applyEntityUpsert(data, thing([...speaks('New'), { type: 'presence', when: CONDITION }]))
      }
      await rig.edit(sometimes)
      expect(there()).toStrictEqual([false, false])
      expect(SessionState.get(rig.leader.game.scene(), GameSaveStateComponent)?.flags.open).toBe(false)
      await rig.edit((data) => void applyEntityUpsert(data, thing(speaks('New'))))
      expect([there(), rig.along.problem]).toStrictEqual([[true, true], null])
    })

    await it('goes on for a friend who builds on their own copy of the game meanwhile', async () => {
      const rig = await friendBefore(speaks('Old'))
      const { engine, data } = rig.guest.game
      applyEntityUpsert(data, thing(speaks('Mine')))
      engine.projectChanged()
      await rig.pass(300)
      expect([await rig.asks(), rig.along.problem]).toStrictEqual([['Old'], null])
      expect(JSON.stringify(rig.runProjects())).not.toContain('Mine')
      await rig.edit((led) => void applyEntityUpsert(led, thing(speaks('New'))))
      expect(await rig.asks()).toStrictEqual(['New'])
      expect(JSON.stringify(data.entityLibrary)).toContain('Mine')
    })

    await it('leaves an item as it was until the next run, and knows a new one at once', async () => {
      const pear = { id: 'pear', name: 'Pear', kind: 'key' } as const
      const rig = await friendBefore(speaks('Old'), { items: [pear] })
      await rig.edit((data) => {
        applyItemUpsert(data, { ...pear, name: 'Big pear' })
        applyItemUpsert(data, { id: 'plum', name: 'Plum', kind: 'key' })
      })
      const names = () => rig.runProjects().map((project) => project?.items?.map(({ name }) => name))
      expect(names()).toStrictEqual([
        ['Pear', 'Plum'],
        ['Pear', 'Plum'],
      ])
      await rig.engine.restart()
      await rig.pass(800)
      const next = ['Big pear', 'Plum']
      expect([names(), rig.along.problem]).toStrictEqual([[next, next], null])
    })
  })
}
