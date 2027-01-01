/** Whoever leads a run changes the items of the game while a friend has them in the bag and in the hand. */

import { describe, expect, it } from '@gjsify/unit'
import {
  EquippedHandComponent,
  GameSaveStateComponent,
  StatsComponent,
  StatsRuntimeComponent,
} from '../components/index.ts'
import { bagRows } from '../services/bag-menu.ts'
import { applyEntityUpsert, applyGameSystemsSet, applyItemRemove, applyItemUpsert } from '../sync/project-operations.ts'
import type { EntityDefinition, GameProjectData, ItemDefinition } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { friendBefore, thing } from './library-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { GUEST, type TwoDevices } from './two-devices-rig.ts'

type Game = Parameters<NonNullable<TwoDevices['onOpened']>>[0]

const PEAR: ItemDefinition = { id: 'pear', name: 'Pear', kind: 'thing' }
const SWORD: ItemDefinition = { id: 'sword', name: 'Sword', kind: 'gear', slot: 'hand', modifiers: { attack: 2 } }
const gives = (itemId: string) => [
  { type: 'collision' },
  { type: 'trigger', on: 'action-button' },
  { type: 'actions', actions: [{ id: 'give', type: 'give-item', itemId, qty: 1 }] },
]
const withHearts = (data: GameProjectData) => {
  const hero = data.entityLibrary?.find(({ id }) => id === data.playerActorId) as EntityDefinition
  applyEntityUpsert(data, {
    ...hero,
    components: [...hero.components, { type: 'stats', maxHp: 3 }],
  } as EntityDefinition)
}

/** The friend stands before something that gives them `itemId`. */
async function friendWith(itemId: string, items: ItemDefinition[]) {
  const onOpened = ({ data, engine }: Game) => {
    const on = { inventory: { enabled: true }, stats: { enabled: true } }
    applyGameSystemsSet(data, { ...data.gameSystems, ...on })
    withHearts(data)
    engine.projectChanged()
  }
  const rig = await friendBefore(gives(itemId), { items, onOpened })
  const devices = [rig.leader, rig.guest]
  const both = <T>(ask: (one: (typeof devices)[number]) => T) => devices.map(ask)
  return {
    ...rig,
    both,
    /** What the friend has in the bag, as a page of it says. */
    bags: () =>
      both(({ game }) => {
        const record = SessionState.get(game.scene(), GameSaveStateComponent)?.record
        const project = rig.runProjects()[devices.findIndex((one) => one.game === game)]
        const rows = record && project ? bagRows({ ...project, library: project.entityLibrary }, record, GUEST) : []
        return rows.map(({ label }) => (typeof label === 'string' ? label : label.en))
      }),
    gear: () =>
      both((one) => {
        const hero = rig.hero(one, GUEST)
        const hand = hero?.get(EquippedHandComponent)
        return [hero?.get(StatsComponent)?.gear.attack, hand?.itemId, hand?.reachTiles]
      }),
    hearts: () =>
      both((one) => {
        const live = rig.hero(one, GUEST)?.get(StatsRuntimeComponent)
        return live && [live.hp, live.maxHp]
      }),
  }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('the items in a run that goes on', async () => {
    await it('calls what is in the bag by its new name, at both devices', async () => {
      const rig = await friendWith('pear', [PEAR])
      await rig.press()
      expect(rig.bags()).toStrictEqual([['Pear'], ['Pear']])
      await rig.edit((data) => void applyItemUpsert(data, { ...PEAR, name: 'Big pear' }))
      expect([rig.bags(), rig.along.problem]).toStrictEqual([[['Big pear'], ['Big pear']], null])
    })

    await it('takes nothing away when a bag holds less of it than somebody has', async () => {
      const rig = await friendWith('pear', [PEAR])
      for (let i = 0; i < 3; i++) await rig.press()
      await rig.edit((data) => void applyItemUpsert(data, { ...PEAR, stack: 1 }))
      await rig.press()
      expect(rig.bags()).toStrictEqual([['Pear ×3'], ['Pear ×3']])
      const { mapEvents } = rig.leader.game.scene()
      mapEvents.emit(EngineEvent.ITEM_TAKEN, { itemId: 'pear', qty: 1, playerId: GUEST })
      await rig.pass(300)
      expect(rig.bags()).toStrictEqual([['Pear ×2'], ['Pear ×2']])
    })

    await it('leaves a deleted one in the bag, gives no more of it, and gives it again after the undo', async () => {
      const rig = await friendWith('pear', [PEAR])
      await rig.press()
      await rig.edit((data) => void applyItemRemove(data, 'pear'))
      await rig.press()
      expect(rig.bags()).toStrictEqual([['Pear'], ['Pear']])
      await rig.edit((data) => void applyItemUpsert(data, PEAR))
      await rig.press()
      expect([rig.bags(), rig.along.problem]).toStrictEqual([[['Pear ×2'], ['Pear ×2']], null])
    })

    await it('makes a sword as strong and as long as it is now, in the hand that holds it', async () => {
      const rig = await friendWith('sword', [SWORD])
      await rig.press()
      expect(rig.gear()).toStrictEqual([
        [2, 'sword', 1],
        [2, 'sword', 1],
      ])
      const now: ItemDefinition = { ...SWORD, swing: 'long', modifiers: { attack: 5, maxHp: 2 } }
      const [[hp, maxHp] = []] = rig.hearts()
      await rig.edit((data) => void applyItemUpsert(data, now))
      expect(rig.gear()).toStrictEqual([
        [5, 'sword', 2],
        [5, 'sword', 2],
      ])
      const more = [hp, Number(maxHp) + 2]
      expect(rig.hearts()).toStrictEqual([more, more])
    })

    await it('puts a sword into the hand that nobody knew when the run began', async () => {
      const rig = await friendWith('pear', [PEAR])
      await rig.edit((data) => {
        applyItemUpsert(data, SWORD)
        applyEntityUpsert(data, thing(gives('sword')))
      })
      await rig.press()
      const held = [2, 'sword', 1]
      expect([rig.gear(), rig.along.problem]).toStrictEqual([[held, held], null])
    })

    await it('has them as they are now at the next door, also what was deleted', async () => {
      const rig = await friendWith('sword', [SWORD])
      await rig.press()
      await rig.edit((data) => void applyItemRemove(data, 'sword'))
      await rig.goTo('cave')
      expect([rig.bags()[1], rig.along.problem]).toStrictEqual([['Take off Sword'], null])
    })
  })
}
