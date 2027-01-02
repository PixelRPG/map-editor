/** What an assistant changes in the Library and the lists of a game that is open, beside a friend. GJS only: the words come from `gettext`. */
import { describe, expect, it } from '@gjsify/unit'
import {
  type Engine,
  type EntityDefinition,
  type FlagData,
  type ItemDefinition,
  type ObjectPlacement,
  PlaceObjectCommand,
  RemoveObjectCommand,
  type TaskData,
} from '@pixelrpg/engine'

import { AssistantInApp } from './assistant-in-app.ts'
import { MAX_ENTRIES } from './built-entries.ts'
import type { BuiltStep, PlaceChange } from './built-step.ts'
import type { FigureOutcome } from './figure-door.ts'
import { stepWithLibrary } from './library-step.ts'
import { gameOnDisk, type Person } from './random-game.test-data.ts'
import { type ChangedRecord, turned } from './step-records.ts'
import { Two } from './two-people.test-data.ts'
import type { UndoOffer } from './undo-toasts.ts'

const person = (id: string, name: string, item?: string): EntityDefinition =>
  ({
    id,
    name,
    editorData: { template: 'character' },
    components: item ? [{ type: 'actions', actions: [{ id: 'a', type: 'give-item', itemId: item, qty: 1 }] }] : [],
  }) as unknown as EntityDefinition
const MIA = person('mia', 'Mia', 'lamp')
const LAMP = { id: 'lamp', name: 'Lamp', kind: 'thing' } as ItemDefinition
const MET: FlagData = { id: 'met', name: 'Met Mia', kind: 'yes-no', initial: false, scope: 'game' }
const TASK: TaskData = { id: 'find', title: 'Find Mia', doneWhen: { type: 'flag-is', flag: 'met', equals: true } }
const comes = (list: ChangedRecord['list'], after: { id: string }) =>
  ({ list, id: after.id, before: null, after }) as ChangedRecord
const LAMP_COMES = comes('items', LAMP)
const ALL_COME = [comes('entityLibrary', MIA), LAMP_COMES, comes('flags', MET), comes('tasks', TASK)]
const TASKS = 'tasks'
const DONE: FigureOutcome = { step: null }
const ALL = ['mia', 'lamp', 'find', 'met']

const placed = (tileX: number, defId = 'mia') =>
  ({ id: `${defId}-${tileX}`, defId, layerId: 'ground', tileX, tileY: 2 }) as ObjectPlacement
const stands = (mapId: string, tileX: number, defId?: string): PlaceChange => {
  const after = placed(tileX, defId)
  return { mapId, id: after.id, before: null, after }
}

/** The host has the room open, the guest the cave. */
async function table() {
  const two = await Two.meet(1, await gameOnDisk())
  await two.host.side.openMap('room')
  await two.guest.side.openMap('cave')
  const { store, side } = two.host
  const asked = { opened: [] as string[], isWaiting: false }
  const said: { words: string; offer?: UndoOffer; show?: () => void }[] = []
  const app = new AssistantInApp({
    store,
    toasts: {
      showBuilt: (words, offer, show) => void said.push({ words, offer, show }),
      showToast: (words) => void said.push({ words }),
      showDeleted: () => {},
    },
    engine: () =>
      side.engine &&
      Object.assign(Object.create(side.engine) as Engine, {
        pointAt: () => {},
        mayChangeProject: () => !asked.isWaiting,
      }),
    saveMaps: () => null,
    openMap: (mapId, ready) => {
      asked.opened.push(mapId)
      ready()
    },
    openPage: ({ action, target }) => void asked.opened.push(`${action} ${target}`),
  })
  const build = (more: Partial<BuiltStep>) =>
    app.do({ do: 'build', step: { why: 'Mia', painted: [], places: [], maps: [], records: [], systems: [], ...more } })
  const arrow = (which: 'undo' | 'redo') => {
    const { engine } = side
    const step = engine?.nextStep(which)
    if (!engine || !step) return 'no step'
    stepWithLibrary(store, which, step, () => engine[which]())
    return 'done'
  }
  const has = ({ side: own, store: { data } }: Person) => [
    ...[data?.entityLibrary, data?.items, data?.tasks, data?.flags].flatMap(
      (list) => list?.flatMap(({ id }) => (ALL.includes(id) ? id : [])) ?? [],
    ),
    ...['room', 'cave'].flatMap((id) =>
      (own.map(id).objectPlacements ?? []).flatMap((one) => (one.defId === 'mia' ? `in the ${id}` : [])),
    ),
  ]
  const both = async (...wanted: string[]) => {
    await two.quiet()
    expect([two.host, two.guest].map(has)).toStrictEqual([wanted, wanted])
  }
  return { two, store, app, asked, said, build, arrow, both }
}

export default async () => {
  await describe('an assistant brings people into the open game', async () => {
    await it('with all they need, in one step, which the friend gets and the arrow takes back', async () => {
      const { two, said, build, arrow, both } = await table()
      const everything = [...ALL, 'in the room', 'in the cave']
      expect(await build({ records: ALL_COME, places: [stands('room', 1), stands('cave', 2)] })).toStrictEqual(DONE)
      await both(...everything)
      expect(said.map(({ words }) => words)).toStrictEqual(['An assistant built: Mia'])
      expect(arrow('undo')).toBe('done')
      await both()
      expect(said[0].offer?.left()).toBe(false)
      expect(arrow('redo')).toBe('done')
      await both(...everything)
      said[0].offer?.undo()
      await both()
      await two.rig.close()
    })

    await it('without a map it is no step of the map, and the message takes it back', async () => {
      const { two, said, build, arrow, both } = await table()
      await build({ records: ALL_COME })
      await both(...ALL)
      expect([arrow('undo'), said[0].offer?.left()]).toStrictEqual(['no step', true])
      said[0].offer?.undo()
      await both()
      expect([said[0].offer?.left(), said.length]).toStrictEqual([false, 1])
      await two.rig.close()
    })

    await it('keeps all of it when one of them is used or changed since, and says so', async () => {
      const { two, store, said, build, both } = await table()
      await build({ records: ALL_COME, places: [stands('room', 1)] })
      store.editMap('cave', () => new PlaceObjectCommand({ placement: placed(3) }))
      said[0].offer?.undo()
      await both(...ALL, 'in the room', 'in the cave')
      expect(said[1].words).toBe('Some of it was changed or used since, so all of it stays.')

      await build({ records: [comes('items', { ...LAMP, id: 'rope', name: 'Rope' } as ItemDefinition)] })
      store.upsertItem({ ...LAMP, id: 'rope', name: 'Long rope' } as ItemDefinition)
      said[2].offer?.undo()
      expect(store.items().some(({ id }) => id === 'rope')).toBe(true)
      expect(said[3].words).toBe('Some of it was changed or used since, so all of it stays.')
      await two.rig.close()
    })

    await it('takes back somebody new whom it taught an old one to need', async () => {
      const { two, store, said, build, both } = await table()
      const before = person('ben', 'Ben')
      store.upsertEntity(before, 'objects')
      const teaches = { list: 'entityLibrary', id: 'ben', before, after: person('ben', 'Ben', 'lamp') } as ChangedRecord
      await build({ records: [LAMP_COMES, teaches] })
      await both('lamp')
      said[0].offer?.undo()
      await both()
      expect(store.findEntity('ben')).toStrictEqual(before)
      await two.rig.close()
    })

    await it('changes only what the call is about, and is not in the way of another name', async () => {
      const { two, store, build } = await table()
      store.upsertItem(LAMP)
      store.upsertEntity(person('ben', 'Ben'), 'objects')
      const bens = {
        list: 'entityLibrary',
        id: 'ben',
        before: person('ben', 'Ben'),
        after: person('ben', 'Ben', 'lamp'),
      } as ChangedRecord
      store.upsertEntity(person('ben', 'Old Ben'), 'objects')
      expect(await build({ records: [bens] })).toStrictEqual(DONE)
      expect(store.findEntity('ben')).toStrictEqual(person('ben', 'Old Ben', 'lamp'))

      // What somebody with a new name gets to say is said under that one.
      const says = (name: string, ...texts: string[]) =>
        ({
          ...person('tom', name),
          components: [
            { type: 'actions', actions: texts.map((text) => ({ id: text, type: 'show-text', text, speaker: name })) },
          ],
        }) as unknown as EntityDefinition
      store.upsertEntity(says('Old Tom', 'Hello'), 'objects')
      const more = {
        list: 'entityLibrary',
        id: 'tom',
        before: says('Tom', 'Hello'),
        after: says('Tom', 'Hello', 'Bye'),
      }
      expect(await build({ records: [more as ChangedRecord] })).toStrictEqual(DONE)
      expect(store.findEntity('tom')).toStrictEqual(says('Old Tom', 'Hello', 'Bye'))

      const names = (...found: string[]) => ({ problem: { kind: 'changed', names: found } }) as never
      const again = { ...bens, after: person('ben', 'Ben', 'rope') } as ChangedRecord
      expect(await build({ records: [again] })).toStrictEqual(names('Old Ben'))
      // Somebody made one of the same id meanwhile.
      expect(await build({ records: [LAMP_COMES] })).toStrictEqual(names('Lamp'))
      await two.rig.close()
    })

    await it('shows the map if something of it is there, and else the page of the first', async () => {
      const { two, asked, said, build } = await table()
      await build({ records: [comes('flags', MET), LAMP_COMES] })
      await build({ records: [comes('tasks', TASK)] })
      await build({ records: [comes('entityLibrary', person('ben', 'Ben'))] })
      await build({ records: [comes('entityLibrary', MIA)], places: [stands('cave', 2)] })
      expect(asked.opened).toStrictEqual([])
      for (const { show } of said) show?.()
      expect(asked.opened).toStrictEqual(['win.edit-item lamp', 'win.edit-task find', 'win.open-character ben', 'cave'])
      await two.rig.close()
    })

    await it('switches on the part of the game it needs, but not while friends play', async () => {
      const { two, store, asked, said, build, both } = await table()
      const isOn = () => store.data?.gameSystems?.[TASKS]?.enabled === true
      store.setGameSystemEnabled(TASKS, false)
      const call = { records: ALL_COME, places: [stands('room', 1)], systems: [TASKS] }
      asked.isWaiting = true
      expect(await build(call)).toStrictEqual({ problem: { kind: 'run' } })
      await both()
      expect([isOn(), said.length]).toStrictEqual([false, 0])
      asked.isWaiting = false
      expect(await build(call)).toStrictEqual(DONE)
      expect(isOn()).toBe(true)
      // One that is on already waits for nobody.
      asked.isWaiting = true
      const rope = comes('items', { ...LAMP, id: 'rope' } as ItemDefinition)
      expect(await build({ records: [rope], systems: [TASKS] })).toStrictEqual(DONE)
      await two.rig.close()
    })

    await it('takes out only what a call brought, and that not while it is used', async () => {
      const { two, store, build, both } = await table()
      const call = { records: ALL_COME, places: [stands('room', 1)] }
      await build(call)
      const goes = {
        records: ALL_COME.map(turned),
        places: call.places.map(({ before, after, ...one }) => ({ ...one, before: after, after: before })),
      }
      expect(await build(goes)).toStrictEqual({ problem: { kind: 'size' } })
      const placement = placed(3)
      store.editMap('cave', () => new PlaceObjectCommand({ placement }))
      const inUse = { problem: { kind: 'changed', names: ['Mia', 'Lamp'] } } as never
      expect(await build({ ...goes, isUndo: true })).toStrictEqual(inUse)
      await both(...ALL, 'in the room', 'in the cave')
      store.editMap('cave', () => new RemoveObjectCommand({ placement }))
      expect(await build({ ...goes, isUndo: true })).toStrictEqual(DONE)
      await both()
      await two.rig.close()
    })

    await it('refuses as a whole what no file of the game could hold, and too much for one call', async () => {
      const { two, said, build, both } = await table()
      const ropes = Array.from({ length: MAX_ENTRIES }, (_, i) =>
        comes('items', { ...LAMP, id: `rope-${i}` } as ItemDefinition),
      )
      const strange: Partial<BuiltStep>[] = [
        { records: [LAMP_COMES, comes('items', { id: 'rope' })] },
        { records: [LAMP_COMES], places: [stands('room', 1)] },
        { records: [LAMP_COMES, ...ropes] },
      ]
      for (const one of strange) expect(await build(one)).toStrictEqual({ problem: { kind: 'size' } })
      await both()
      expect(said.length).toBe(0)
      expect(await build({ records: ropes })).toStrictEqual(DONE)
      await two.rig.close()
    })
  })
}
