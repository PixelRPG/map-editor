/** New maps an assistant makes in a game that is open, with a friend beside. GJS only: the words come from `gettext`. */
import GLib from '@girs/glib-2.0'
import { describe, expect, it } from '@gjsify/unit'
import {
  type Engine,
  type EntityDefinition,
  type MapData,
  PaintCellsCommand,
  type ObjectPlacement,
  PlaceObjectCommand,
} from '@pixelrpg/engine'
import { withDoorTargetComponents } from '@pixelrpg/gjs/door-target'

import { libraryStepWords } from '../widgets/library-step-words.ts'
import { AssistantInApp } from './assistant-in-app.ts'
import type { BuiltStep, PlaceChange } from './built-step.ts'
import type { FigureOutcome } from './figure-door.ts'
import { stepWithLibrary } from './library-step.ts'
import { mapReferenceFor } from './project-store-maps.ts'
import { gameOnDisk, LAND, type Person } from './random-game.test-data.ts'
import { type MapChange, mapTurned, MAX_NEW_MAPS, MAX_NEW_TILES } from './step-maps.ts'
import { type ChangedRecord, turned } from './step-records.ts'
import { Two } from './two-people.test-data.ts'
import type { UndoOffer } from './undo-toasts.ts'

const DONE: FigureOutcome = { step: null }
const MIA = {
  id: 'mia',
  name: 'Mia',
  editorData: { template: 'character' },
  components: [],
} as unknown as EntityDefinition
const MIA_COMES: ChangedRecord = { list: 'entityLibrary', id: 'mia', before: null, after: MIA }

const thing = (id: string, tileX: number, what: Partial<ObjectPlacement>) =>
  ({ id, layerId: 'ground', tileX, tileY: 2, ...what }) as ObjectPlacement
const door = (targetMapId: string, tileX = 1) => {
  const id = `to-${targetMapId}-${tileX}`
  const to = { type: 'teleport', targetMapId, targetTileX: 1, targetTileY: 1 } as const
  return thing(id, tileX, { inline: { id, name: 'Door', components: withDoorTargetComponents([], to) } })
}
const mia = (tileX = 4) => thing(`mia-${tileX}`, tileX, { defId: 'mia' })
const stands = (mapId: string, after: ObjectPlacement): PlaceChange => ({ mapId, id: after.id, before: null, after })
const turnedPlace = ({ before, after, ...one }: PlaceChange): PlaceChange => ({ ...one, before: after, after: before })

/** The host has the room open, the guest the cave. */
async function table() {
  const two = await Two.meet(1, await gameOnDisk())
  await two.host.side.openMap('room')
  await two.guest.side.openMap('cave')
  const { store, side } = two.host
  const asked = { opened: [] as string[], isWaiting: false, later: 0 }
  const said: { words: string; offer?: UndoOffer; show?: () => void }[] = []
  const { engine } = side
  if (!engine) throw new Error('no map is open')
  engine.mayChangeProject = () => !asked.isWaiting
  store.on('notice', ({ kind }) => void (kind === 'maps-wait' && asked.later++))
  const app = new AssistantInApp({
    store,
    toasts: {
      showBuilt: (words, offer, show) => void said.push({ words, offer, show }),
      showToast: (words) => void said.push({ words }),
      showDeleted: () => {},
    },
    engine: () => Object.assign(Object.create(engine) as Engine, { pointAt: () => {} }),
    saveMaps: () => null,
    openMap: (mapId, ready) => {
      asked.opened.push(mapId)
      ready()
    },
    openPage: ({ target }) => void asked.opened.push(String(target)),
  })
  const build = (more: Partial<BuiltStep>) =>
    app.do({
      do: 'build',
      step: { why: 'a hut', painted: [], places: [], maps: [], records: [], systems: [], ...more },
    })
  const arrow = (which: 'undo' | 'redo') => {
    const step = engine.nextStep(which)
    if (!step) return 'no step'
    stepWithLibrary(store, which, step, () => engine[which]())
    return libraryStepWords(store, which, step)
  }
  /** A map like the room, with these on it. */
  const comes = (id: string, name: string, ...objectPlacements: ObjectPlacement[]): MapChange => {
    const room = store.mapNow('room') as MapData
    const data = structuredClone({ ...room, id, name, objectPlacements })
    return { id, before: null, after: { reference: mapReferenceFor(id, name, `./maps/${id}.json`), data } }
  }
  const has = ({ store: own }: Person) => [
    ...(own.findEntity('mia') ? ['mia'] : []),
    ...own
      .mapDatas()
      .flatMap(({ id, objectPlacements = [] }) => [
        ...(['room', 'cave'].includes(id) ? [] : [id]),
        ...objectPlacements.flatMap((one) => (/^(to|mia)-/.test(one.id) ? `${one.id} in ${id}` : [])),
      ]),
  ]
  const both = async (...wanted: string[]) => {
    await two.quiet()
    expect([two.host, two.guest].map((one) => has(one).sort())).toStrictEqual([wanted.sort(), wanted.sort()])
  }
  const file = (id: string) => `${GLib.path_get_dirname(store.resource?.path ?? '')}/maps/${id}.json`
  const isThere = (id: string) => GLib.file_test(file(id), GLib.FileTest.EXISTS)
  return { two, store, asked, said, build, arrow, both, comes, file, isThere }
}

type Table = Awaited<ReturnType<typeof table>>

/** Mia in a hut with a cellar, and the door in the room that leads there. */
const hutOf = ({ comes }: Table) => ({
  records: [MIA_COMES],
  maps: [comes('hut', 'Hut', door('room'), door('cellar', 2), mia()), comes('cellar', 'Cellar', door('hut'))],
  places: [stands('room', door('hut'))],
})
const HUT = [
  'mia',
  'hut',
  'cellar',
  'to-room-1 in hut',
  'to-cellar-2 in hut',
  'mia-4 in hut',
  'to-hut-1 in cellar',
  'to-hut-1 in room',
]

export default async () => {
  await describe('an assistant makes maps in the open game', async () => {
    await it('with who stands there and the door, in one step that goes and comes as a whole', async () => {
      const t = await table()
      // A friend never has the map without who stands there.
      const first: boolean[] = []
      const { store: theirs } = t.two.guest
      theirs.on('maps-changed', ({ added }) => void (added === 'hut' && first.push(theirs.findEntity('mia') !== null)))
      expect(await t.build(hutOf(t))).toStrictEqual(DONE)
      await t.both(...HUT)
      expect([first, t.isThere('hut'), t.isThere('cellar')]).toStrictEqual([[true], true, true])
      expect(t.arrow('undo')).toBe(null)
      await t.both()
      expect([t.isThere('hut'), t.isThere('cellar')]).toStrictEqual([false, false])
      // Nobody deleted them.
      expect(t.store.maps.mapsToBringBack()).toStrictEqual([])
      expect(t.arrow('redo')).toBe(null)
      await t.both(...HUT)
      t.said[0].offer?.undo()
      await t.both()
      expect(t.said.map(({ words }) => words)).toStrictEqual(['An assistant built: a hut'])
      await t.two.rig.close()
    })

    await it('comes again at its place among the maps that were made since', async () => {
      const t = await table()
      await t.build(hutOf(t))
      t.store.maps.createMap('Late', { columns: 4, rows: 4 })
      const order = () => t.store.data?.maps.map(({ id }) => id).slice(-3)
      const before = order()
      expect(before?.slice(0, 2)).toStrictEqual(['hut', 'cellar'])
      t.arrow('undo')
      t.arrow('redo')
      expect(order()).toStrictEqual(before)
      await t.two.rig.close()
    })

    await it('without a door it is no step of a map, and the message takes it back', async () => {
      const t = await table()
      await t.build({ maps: [t.comes('hut', 'Hut')] })
      await t.both('hut')
      expect([t.arrow('undo'), t.said[0].offer?.left()]).toStrictEqual(['no step', true])
      t.said[0].offer?.undo()
      await t.both()
      expect([t.said[0].offer?.left(), t.said.length]).toStrictEqual([false, 1])
      await t.two.rig.close()
    })

    await it('leaves on Undo a map somebody worked on, with who lives there, and says so', async () => {
      const t = await table()
      await t.build(hutOf(t))
      await t.two.quiet()
      const more = mia(6)
      t.two.guest.store.editMap('hut', () => new PlaceObjectCommand({ placement: more }))
      await t.two.quiet()
      t.said[0].offer?.undo()
      await t.both(...HUT, 'mia-6 in hut')
      expect(t.said[1].words).toBe('Some of it was changed or used since, so all of it stays.')
      // The cellar stays because the hut leads there, and Mia because she stands there.
      expect(t.arrow('undo')).toBe('Undone, but “Hut” stays: changed since then.')
      await t.both(...HUT.slice(0, -1), 'mia-6 in hut')
      expect(t.arrow('redo')).toBe(null)
      await t.both(...HUT, 'mia-6 in hut')
      await t.two.rig.close()
    })

    await it('leaves a map that another door leads to, and one the game begins on', async () => {
      const t = await table()
      await t.build(hutOf(t))
      t.store.editMap('cave', () => new PlaceObjectCommand({ placement: door('cellar', 5) }))
      expect(t.arrow('undo')).toBe('Undone, but “Cellar” stays: still used in another place.')
      await t.both(...HUT.slice(0, -1), 'to-cellar-5 in cave')
      await t.two.rig.close()

      const other = await table()
      await other.build({ ...hutOf(other), maps: [other.comes('hut', 'Hut', mia())] })
      other.store.maps.setStartMap('hut')
      expect(other.arrow('undo')).toBe('Undone, but “Hut” stays: still used in another place.')
      await other.both('mia', 'hut', 'mia-4 in hut')
      await other.two.rig.close()
    })

    await it('loses nothing of what a friend does there in the same moment as the Undo', async () => {
      const t = await table()
      const { two } = t
      await t.build(hutOf(t))
      await two.quiet()
      two.hold('guest')
      two.hold('host')
      const waves = [{ spriteSetId: LAND, spriteId: 4 }]
      const cells = [{ layerId: 'ground', tileX: 0, tileY: 0, sprites: waves, previousSprites: [] }]
      const paint = new PaintCellsCommand({ layerId: 'ground', label: { verb: 'paint' }, cells })
      two.guest.store.editMap('hut', () => paint)
      t.arrow('undo')
      await two.hear('guest')
      await two.hear('host')
      await t.both()
      // The friend, whose work it is, finds the map among the deleted ones, and both have it again with that work.
      expect(two.guest.store.maps.mapsToBringBack().map(({ reference }) => reference.id)).toContain('hut')
      two.guest.store.maps.bringMapBack('hut')
      await two.quiet()
      for (const { store } of [two.host, two.guest]) {
        const painted = store.mapNow('hut')?.layers[0].sprites?.filter(({ x, y }) => x === 0 && y === 0)
        expect(painted?.map(({ spriteId }) => spriteId)).toStrictEqual([4])
      }
      await two.rig.close()
    })

    await it('does nothing when the file of the second map cannot be written', async () => {
      const t = await table()
      // No file can be written where a folder is.
      GLib.mkdir_with_parents(t.file('cellar'), 0o755)
      const unsaved = { problem: { kind: 'unsaved' } } as FigureOutcome
      expect(await t.build(hutOf(t))).toStrictEqual(unsaved)
      await t.both()
      expect([t.isThere('hut'), t.said.length, t.arrow('undo')]).toStrictEqual([false, 0, 'no step'])
      GLib.rmdir(t.file('cellar'))
      expect(await t.build(hutOf(t))).toStrictEqual(DONE)

      // And the same when it comes again.
      t.arrow('undo')
      GLib.mkdir_with_parents(t.file('cellar'), 0o755)
      t.arrow('redo')
      await t.both()
      expect(t.isThere('hut')).toBe(false)
      GLib.rmdir(t.file('cellar'))
      t.arrow('redo')
      await t.both(...HUT)
      await t.two.rig.close()
    })

    await it('leaves a map to who deleted it, whatever the arrows do', async () => {
      const t = await table()
      await t.build({ maps: [t.comes('hut', 'Hut')], places: [stands('room', door('hut'))] })
      t.store.maps.removeMap('hut')
      t.arrow('undo')
      await t.both()
      t.arrow('redo')
      await t.both('to-hut-1 in room')
      expect(t.store.maps.mapsToBringBack().map(({ reference }) => reference.id)).toStrictEqual(['hut'])
      await t.two.rig.close()
    })

    await it('waits while friends play, and so do the arrows', async () => {
      const t = await table()
      t.asked.isWaiting = true
      expect(await t.build(hutOf(t))).toStrictEqual({ problem: { kind: 'run' } })
      await t.both()
      t.asked.isWaiting = false
      await t.build(hutOf(t))
      t.asked.isWaiting = true
      t.arrow('undo')
      expect(t.asked.later).toBe(1)
      t.said[0].offer?.undo()
      expect(t.said.at(-1)?.words).toBe('That cannot be undone right now.')
      await t.both(...HUT)
      t.asked.isWaiting = false
      t.arrow('undo')
      await t.both()
      await t.two.rig.close()
    })

    await it('shows the map with the door, and else the new one', async () => {
      const t = await table()
      await t.build({ records: [MIA_COMES], maps: [t.comes('hut', 'Hut')] })
      await t.build({ maps: [t.comes('shed', 'Shed')], places: [stands('cave', door('shed'))] })
      for (const { show } of t.said) show?.()
      expect(t.asked.opened).toStrictEqual(['hut', 'cave'])
      await t.two.rig.close()
    })

    await it('takes out only what a call brought, and that not while somebody works there', async () => {
      const t = await table()
      const call = hutOf(t)
      await t.build(call)
      const goes = {
        records: call.records.map(turned),
        maps: call.maps.map(mapTurned),
        places: call.places.map(turnedPlace),
      }
      for (const one of [goes, { maps: goes.maps }])
        expect(await t.build(one)).toStrictEqual({ problem: { kind: 'size' } })
      t.store.maps.renameMap('hut', 'House')
      const names = ['House', 'Cellar']
      expect(await t.build({ ...goes, isUndo: true })).toStrictEqual({ problem: { kind: 'changed', names } } as never)
      await t.both(...HUT)
      t.store.maps.renameMap('hut', 'Hut')
      expect(await t.build({ ...goes, isUndo: true })).toStrictEqual(DONE)
      await t.both()
      // That was a step of its own, which the arrow takes back.
      t.arrow('undo')
      await t.both(...HUT)
      await t.two.rig.close()
    })

    await it('refuses as a whole what no game could hold, a name that is taken, and too many', async () => {
      const t = await table()
      const hut = t.comes('hut', 'Hut')
      const { reference, data } = hut.after ?? t.comes('hut', 'Hut').after!
      const like = (change: object, listed: object = {}): MapChange => ({
        ...hut,
        after: { reference: { ...reference, ...listed }, data: { ...data, ...change } },
      })
      const sprites = Array.from({ length: MAX_NEW_TILES + 1 }, () => ({ x: 0, y: 0, spriteSetId: LAND, spriteId: 1 }))
      const many = Array.from({ length: MAX_NEW_MAPS + 1 }, (_, i) => t.comes(`hut-${i}`, `Hut ${i}`))
      const strange = [
        [hut, hut],
        [like({}, { path: './maps/room.json' })],
        [like({}, { path: '../hut.json' })],
        [like({}, { name: 3 })],
        [like({}, { names: 3 })],
        [like({ layers: 3 })],
        [like({ columns: 513 })],
        [like({ rows: 513 })],
        [like({ layers: [{ ...data.layers[0], sprites }] })],
        [like({ spriteSets: [] })],
        [like({ spriteSets: [...(data.spriteSets ?? []), { id: 'no', path: '../no.json', type: 'spriteset' }] })],
        [like({ objectPlacements: [mia()] })],
        [like({ objectPlacements: [thing('x', 1, { layerId: 'no', inline: MIA })] })],
        [like({ objectPlacements: [thing('x', 900, { inline: MIA })] })],
        [like({ objectPlacements: [thing('x', 1, { inline: { id: 'x' } as EntityDefinition })] })],
        [{ ...t.comes('../hut', 'Hut') }],
        many,
      ]
      for (const maps of strange) expect(await t.build({ maps })).toStrictEqual({ problem: { kind: 'size' } })
      await t.both()
      expect(t.said.length).toBe(0)

      const isTaken = { problem: { kind: 'changed', names: ['Hut'] } } as never
      await t.build({ maps: [hut] })
      expect(await t.build({ maps: [hut] })).toStrictEqual(isTaken)
      t.store.maps.removeMap('hut')
      expect(await t.build({ maps: [hut] })).toStrictEqual(isTaken)
      await t.two.rig.close()
    })
  })
}
