/** A step that brings somebody new: with the maps, without one, and what stays when it goes. GJS only: the words come from `gettext`. */
import { describe, expect, it } from '@gjsify/unit'
import {
  EngineEvent,
  type EntityDefinition,
  type FlagData,
  type ItemDefinition,
  type ObjectPlacement,
  PlaceObjectCommand,
  RemoveObjectCommand,
  type TaskData,
} from '@pixelrpg/engine'

import { libraryStepWords } from '../widgets/library-step-words.ts'
import { stepWithLibrary } from './library-step.ts'
import { gameOnDisk, type Person } from './random-game.test-data.ts'
import { Two } from './two-people.test-data.ts'

const gives = (id: string, item: string): EntityDefinition =>
  ({
    id,
    name: id === 'mia' ? 'Mia' : id,
    components: [{ type: 'actions', actions: [{ id: 'a', type: 'give-item', itemId: item, qty: 1 }] }],
  }) as unknown as EntityDefinition
const LAMP = { id: 'lamp', name: 'Lamp', kind: 'thing' } as ItemDefinition
const MET: FlagData = { id: 'met', name: 'Met Mia', kind: 'yes-no', initial: false, scope: 'game' }
const TASK: TaskData = { id: 'find', title: 'Find Mia', doneWhen: { type: 'flag-is', flag: 'met', equals: true } }
const at = (mapId: string, tileX: number, defId = 'mia') => ({
  mapId,
  command: new PlaceObjectCommand({
    placement: { id: `${defId}-${mapId}-${tileX}`, defId, layerId: 'ground', tileX, tileY: 2 } as ObjectPlacement,
  }),
})

/** The host has the room open, the guest the cave. */
async function table({ isOpen = true } = {}) {
  const two = await Two.meet(1, await gameOnDisk())
  if (isOpen) await two.host.side.openMap('room')
  await two.guest.side.openMap('cave')
  const { store } = two.host
  /** Mia, who gives the lamp, the lamp and a task, and Mia on the maps `where`. */
  const bring = (...where: ReturnType<typeof at>[]) =>
    store.steps.keep(() => {
      const entries = () => {
        store.upsertItem(LAMP)
        store.upsertEntity(gives('mia', 'lamp'), 'objects')
        store.upsertFlag(MET)
        store.upsertTask(TASK)
      }
      if (where.length === 0) entries()
      else store.stepOnMaps(where, 'somebody', entries)
    }).step
  const arrow = (which: 'undo' | 'redo') => {
    const { engine } = two.host.side
    const step = engine?.nextStep(which)
    if (!engine || !step) return 'no step'
    stepWithLibrary(store, which, step, () => engine[which]())
    return libraryStepWords(store, which, step)
  }
  const has = ({ side, store: own }: Person) => [
    ...[
      own.findEntity('mia'),
      ...own.items().filter(({ id }) => id === 'lamp'),
      ...own.tasks(),
      ...own.flags().filter(({ id }) => id === 'met'),
    ].flatMap((one) => one?.id ?? []),
    ...['room', 'cave'].flatMap((id) =>
      (side.map(id).objectPlacements ?? []).flatMap((one) => (one.defId === 'mia' ? `in the ${id}` : [])),
    ),
  ]
  const both = async (...wanted: string[]) => {
    await two.quiet()
    expect([two.host, two.guest].map(has)).toStrictEqual([wanted, wanted])
  }
  return { two, store, bring, arrow, both }
}

export default async () => {
  await describe('A step that brings somebody new', async () => {
    await it('goes and comes again as a whole with the arrows, also for a friend', async () => {
      const { two, bring, arrow, both } = await table()
      const all = ['mia', 'lamp', 'find', 'met', 'in the room', 'in the cave']
      bring(at('cave', 1), at('room', 1))
      await both(...all)
      expect(arrow('undo')).toBe(null)
      await both()
      expect(arrow('redo')).toBe(null)
      await both(...all)
      await two.rig.close()
    })

    await it('leaves on Undo who is used in another place by now, with what they need, and says so', async () => {
      const { two, store, bring, arrow, both } = await table()
      bring(at('room', 1))
      store.editMap('cave', () => at('cave', 3).command)
      expect(arrow('undo')).toBe('Undone, but “Mia” stays: still used in another place.')
      await both('mia', 'lamp', 'in the cave')
      // The step is used up, and comes again around those who stayed.
      expect(arrow('redo')).toBe(null)
      await both('mia', 'lamp', 'find', 'met', 'in the room', 'in the cave')
      await two.rig.close()
    })

    await it('leaves who was changed since, and says nothing of what those only need', async () => {
      const { two, store, bring, arrow, both } = await table()
      bring(at('room', 1))
      store.upsertTask({ ...TASK, title: 'Find them' })
      expect(arrow('undo')).toBe('Undone, but “Find them” stays: changed since then.')
      await both('find', 'met')
      await two.rig.close()
    })

    await it('counts those who stay when there are several', async () => {
      const { two, store, bring, arrow, both } = await table()
      bring(at('room', 1))
      store.upsertTask({ ...TASK, title: 'Find them' })
      store.editMap('cave', () => at('cave', 3).command)
      expect(arrow('undo')).toBe('Undone, but 2 new ones stay: still used, or changed since.')
      await both('mia', 'lamp', 'find', 'met', 'in the cave')
      await two.rig.close()
    })

    await it('without a map is no step of the map, and has a way back of its own, once', async () => {
      const { two, store, bring, arrow, both } = await table()
      const step = bring()
      expect(arrow('undo')).toBe('no step')
      expect([store.steps.isDone(step), store.steps.staying(step, store.mapDatas())]).toStrictEqual([true, []])
      expect(store.steps.takeBack(step)).toBe(true)
      await both()
      expect([store.steps.isDone(step), store.steps.takeBack(step)]).toStrictEqual([false, false])
      await two.rig.close()
    })

    await it('on closed maps is a step of the first one, and goes back before that is open', async () => {
      const { two, store, bring, arrow, both } = await table({ isOpen: false })
      const step = bring(at('cave', 1), at('room', 1))
      await both('mia', 'lamp', 'find', 'met', 'in the room', 'in the cave')
      expect(store.steps.takeBack(step)).toBe(true)
      await both()
      const next = bring(at('room', 1), at('cave', 1))
      await two.host.side.openMap('room')
      expect([arrow('undo'), store.steps.isDone(next)]).toStrictEqual([null, false])
      await both()
      await two.rig.close()
    })

    await it('goes back after more was done, from whichever map, and the arrow there brings all of it again', async () => {
      const { two, store, bring, arrow, both } = await table()
      const step = bring(at('room', 1), at('cave', 1))
      store.editMap('room', () => at('room', 5, 'h1').command)
      await two.host.side.openMap('cave')
      expect(store.steps.takeBack(step)).toBe(true)
      await both()
      expect(two.host.side.map('room').objectPlacements?.some(({ id }) => id === 'h1-room-5')).toBe(true)
      expect(arrow('redo')).toBe(null)
      await both('mia', 'lamp', 'find', 'met', 'in the room', 'in the cave')
      // On the cave another command stands for it by now.
      expect(store.steps.takeBack(step)).toBe(true)
      await both()
      await two.rig.close()
    })

    await it('says beforehand who would stay', async () => {
      const { two, store, bring } = await table()
      const step = bring()
      store.editMap('room', () => at('room', 1).command)
      expect(store.steps.staying(step, store.mapDatas()).map(({ entry, why }) => [entry.id, why])).toStrictEqual([
        ['mia', 'used'],
        ['lamp', 'need'],
      ])
      await two.rig.close()
    })

    await it('brings back who went with a step, before they stand on the map again', async () => {
      const { two, store, bring, arrow, both } = await table()
      bring(at('room', 1))
      const placement = two.host.side.map('room').objectPlacements?.find(({ defId }) => defId === 'mia')
      store.steps.keep(() => {
        if (placement) store.editMap('room', () => new RemoveObjectCommand({ placement }))
        store.removeTask('find')
        store.removeEntity('mia', 'objects')
      })
      await both('lamp', 'met')
      const wasThere: boolean[] = []
      const hears = two.host.side.engine?.events.on(EngineEvent.COMMAND_REVERTED, () => {
        wasThere.push(store.findEntity('mia') !== null)
      })
      arrow('undo')
      hears?.close()
      expect(wasThere).toStrictEqual([true])
      await both('mia', 'lamp', 'find', 'met', 'in the room')
      arrow('redo')
      await both('lamp', 'met')
      await two.rig.close()
    })

    await it('takes nobody along when the map cannot go back right now', async () => {
      const { two, store, bring, both } = await table()
      const step = bring(at('room', 1))
      const opening = two.host.side.switchMap('cave')
      expect(store.steps.takeBack(step)).toBe(false)
      await opening
      await both('mia', 'lamp', 'find', 'met', 'in the room')
      await two.rig.close()
    })
  })
}
