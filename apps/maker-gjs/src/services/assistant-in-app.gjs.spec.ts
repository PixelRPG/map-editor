/** What an assistant builds on the maps of somebody who works on them, alone or with a friend. GJS only: the words come from `gettext`. */
import { describe, expect, it, on } from '@gjsify/unit'
import {
  AddLayerCommand,
  type Command,
  type Engine,
  type MapData,
  type ObjectPlacement,
  PaintCellsCommand,
} from '@pixelrpg/engine'
import { DOM_AVAILABLE } from '@pixelrpg/engine/played-project'
import { until } from '@pixelrpg/engine/until'

import { AssistantInApp } from './assistant-in-app.ts'
import type { BuiltStep, PlaceChange } from './built-step.ts'
import type { FigureOutcome } from './figure-door.ts'
import { noFiles } from './no-files.test-data.ts'
import { paintedBetween } from './painted-between.ts'
import type { LoadedProject } from './project-loader.ts'
import { ProjectStore } from './project-store.ts'
import { stroke, twoGames } from './two-games.test-data.ts'
import type { UndoOffer } from './undo-toasts.ts'

const copyOf = <T>(value: T): T => JSON.parse(JSON.stringify(value))
const tile = (x: number, y: number, spriteId: number) => ({ x, y, spriteSetId: 'terrain', spriteId })
const CALLER: ObjectPlacement = { id: 'caller', defId: 'caller', layerId: 'ground', tileX: 1, tileY: 0 }
const DONE: FigureOutcome = { step: null }

/** The room is open here, the cave is not. A friend has the cave open. */
async function table({ isOpen = true } = {}) {
  const rig = await twoGames()
  const { host, guest } = rig
  if (isOpen) await host.openMap('room')
  await rig.join()
  await guest.openMap('cave')
  const { resource } = host
  if (!resource) throw new Error('no game')
  resource.spriteSets.set('terrain', { data: { id: 'terrain', name: 'Terrain', sprites: [] }, sprites: {} } as never)
  const store = new ProjectStore(noFiles())
  store.setProject({ resource, editHistories: host.histories } as unknown as LoadedProject)
  store.setCollabSession(host.session)
  const asked = { isStroking: false, pointedAt: [] as Command[], opened: [] as string[], waits: false }
  const engine = () => {
    const { engine: real } = host
    if (!real) return null
    return Object.assign(Object.create(real) as Engine, {
      isStroking: () => asked.isStroking,
      pointAt: (command: Command) => void asked.pointedAt.push(command),
      isEditable: (command: Command) => !(asked.waits && command instanceof AddLayerCommand),
    })
  }
  store.liveEngine = engine
  const said: { words: string; offer?: UndoOffer; show?: () => void }[] = []
  const app = new AssistantInApp({
    store,
    toasts: {
      showBuilt: (words, offer, show) => void said.push({ words, offer, show }),
      showToast: (words) => void said.push({ words }),
      showDeleted: () => {},
    },
    engine,
    saveMaps: () => null,
    openMap: (mapId, ready) => {
      asked.opened.push(mapId)
      ready()
    },
    openPage: ({ action, target }) => void asked.opened.push(`${action} ${target}`),
  })
  const maps = () => {
    host.collect()
    return copyOf([host.map('room'), host.map('cave')])
  }
  /** What a call is that turns the maps as they are now into what `work` makes of them. */
  const stepTo = (work: (room: MapData, cave: MapData) => void, more: Partial<BuiltStep> = {}): BuiltStep => {
    const [before, after] = [maps(), maps()]
    work(after[0], after[1])
    const places = after.flatMap((map, i): PlaceChange[] => {
      const [was, is] = [before[i], map].map(
        ({ objectPlacements = [] }) => new Map(objectPlacements.map((p) => [p.id, p])),
      )
      return [...new Set([...was.keys(), ...is.keys()])]
        .map((id) => ({ mapId: map.id, id, before: was.get(id) ?? null, after: is.get(id) ?? null }))
        .filter((one) => JSON.stringify(one.before) !== JSON.stringify(one.after))
    })
    return copyOf({
      why: 'a path',
      painted: after.flatMap((map, i) => paintedBetween(before[i], map) ?? []),
      places,
      records: [],
      systems: [],
      ...more,
    })
  }
  const build = (step: BuiltStep) => app.do({ do: 'build', step })
  /** The friend has the same maps. */
  const isSame = () => ['room', 'cave'].every((id) => host.digest(id) === guest.digest(id))
  return { rig, host, guest, store, app, asked, said, maps, stepTo, build, isSame }
}

type Table = Awaited<ReturnType<typeof table>>

/** Two tiles of the room and one of the cave, and the caller goes from the cave to the room. */
const both = ({ stepTo }: Table) =>
  stepTo((room, cave) => {
    room.layers[0].sprites = [tile(2, 2, 7), tile(3, 2, 7)]
    cave.layers[0].sprites = [tile(4, 4, 8)]
    cave.objectPlacements = cave.objectPlacements?.filter(({ id }) => id !== 'caller')
    room.objectPlacements = room.objectPlacements?.map((one) => (one.id === 'caller' ? { ...one, tileX: 5 } : one))
  })

const steps = ({ host }: Table, mapId: string) => host.histories.open(mapId).cursor

export default async () => {
  await on('Gjs', async () => {
    if (!DOM_AVAILABLE) return
    await describe('an assistant at the open game', async () => {
      await it('builds on two maps as one step, which the friend gets and one undo takes back', async () => {
        const t = await table()
        const before = t.maps()
        expect(await t.build(both(t))).toStrictEqual(DONE)
        const after = t.maps()
        expect(after[0].layers[0].sprites?.length).toBe(2)
        expect(after[1].objectPlacements?.map(({ id }) => id)).toStrictEqual(['counter'])
        expect([steps(t, 'room'), steps(t, 'cave')]).toStrictEqual([1, 0])
        await until(t.isSame)
        expect(t.said.map(({ words }) => words)).toStrictEqual(['An assistant built: a path'])

        const step = t.host.engine?.nextStep('undo') as Command
        t.host.engine?.undo()
        expect(t.maps()).toStrictEqual(before)
        expect(t.app.wordsOfStep(step, 'undo')).toBe('Taken back: what the assistant built')
        expect(t.app.wordsOfStep(stroke(0, 1), 'undo')).toBe(null)
        // The message names what is gone, so it goes as well.
        expect(t.said[0].offer?.left()).toBe(false)
        await until(t.isSame)

        t.host.engine?.redo()
        expect(t.maps()).toStrictEqual(after)
        expect(t.app.wordsOfStep(step, 'redo')).toBe('There again: what the assistant built')
        await until(t.isSame)
        await t.rig.close()
      })

      await it('is taken back by its message after the person worked on, and what they did stays', async () => {
        const t = await table()
        await t.build(both(t))
        t.host.paint(0, 3)
        t.host.paint(1, 4)
        t.said[0].offer?.undo()
        const [room, cave] = t.maps()
        expect(room.layers[0].sprites?.map(({ x, spriteId }) => [x, spriteId])).toStrictEqual([
          [0, 3],
          [1, 4],
        ])
        expect(cave.objectPlacements?.length).toBe(2)
        await until(t.isSame)
        // The arrow goes on with their own, and there is a way forward again.
        t.host.engine?.undo()
        expect(t.host.row('room')).toStrictEqual({ 0: 3 })
        await until(t.isSame)
        expect(t.said.length).toBe(1)
        await t.rig.close()
      })

      await it('stays as a whole when somebody changed the same since, and says so', async () => {
        const t = await table()
        await t.build(both(t))
        t.host.engine?.executeCommand(stroke(0, 3))
        t.store.changePlacement('room', 'caller', (now) => ({ ...now, tileX: 4 }))
        const then = t.maps()
        t.said[0].offer?.undo()
        expect(t.maps()).toStrictEqual(then)
        expect(t.said[1].words).toBe('Some of it was changed or used since, so all of it stays.')
        await t.rig.close()
      })

      await it('leaves a new layer there once somebody else has painted on it', async () => {
        const t = await table()
        await t.build(
          t.stepTo((room) => {
            room.layers.push({ ...room.layers[0], id: 'roof', name: 'Roof', sprites: [tile(1, 1, 5)] })
          }),
        )
        const { payload } = stroke(4, 2)
        const cells = payload.cells.map((cell) => ({ ...cell, layerId: 'roof' }))
        t.host.engine?.executeCommand(new PaintCellsCommand({ ...payload, layerId: 'roof', cells }))
        const then = t.maps()
        t.said[0].offer?.undo()
        expect(t.maps()).toStrictEqual(then)
        expect(t.said[1].words).toBe('Some of it was changed or used since, so all of it stays.')
        await t.rig.close()
      })

      await it('leaves every map as it was when one part of a call cannot be done', async () => {
        const t = await table()
        const refused = async (step: BuiltStep, problem: object) => {
          const before = JSON.stringify(t.maps())
          expect(await t.build(step)).toStrictEqual({ problem } as never)
          expect(JSON.stringify(t.maps())).toBe(before)
        }
        // Somebody painted one of the tiles, and somebody moved the caller, after the assistant had looked.
        const late = both(t)
        t.store.editMap('cave', () => {
          const other = stroke(4, 2)
          const [cell] = other.payload.cells
          return Object.assign(other, { payload: { ...other.payload, cells: [{ ...cell, tileY: 4 }] } })
        })
        t.store.changePlacement('room', 'caller', (now) => ({ ...now, tileX: 3 }))
        await refused(late, { kind: 'changed', names: ['1 tile of cave', 'caller'] })

        // Friends play, and a part of it has to wait: so does all that came with it.
        const layered = t.stepTo((room) => {
          room.layers.push({ ...room.layers[0], id: 'roof', name: 'Roof', sprites: [tile(1, 1, 5)] })
          room.objectPlacements = [CALLER]
        })
        t.asked.waits = true
        await refused(layered, { kind: 'run' })
        t.asked.waits = false
        t.asked.isStroking = true
        await refused(layered, { kind: 'busy' })
        t.asked.isStroking = false

        // What no file could hold, or what is not in this game.
        const strange: ((room: MapData) => void)[] = [
          (room) => void room.layers[0].sprites?.push({ ...tile(1, 1, 5), spriteSetId: 'nowhere' }),
          (room) => void room.objectPlacements?.push({ ...CALLER, id: 'x', defId: 'nobody' }),
          (room) => void room.objectPlacements?.push({ ...CALLER, id: 'x', layerId: 'nowhere' }),
          (room) => void room.objectPlacements?.push({ ...CALLER, id: 'x', tileY: 60 }),
        ]
        for (const work of strange) await refused(t.stepTo(work), { kind: 'size' })
        const [paint] = layered.painted
        const beside = { ...paint, cells: paint.cells.map((cell) => ({ ...cell, tileX: 9 })) }
        await refused({ ...layered, painted: [beside] }, { kind: 'size' })
        await refused({ why: 'nothing', painted: [], places: [], records: [], systems: [] }, { kind: 'size' })
        expect(await t.build(layered)).toStrictEqual(DONE)
        await until(t.isSame)
        await t.rig.close()
      })

      await it('builds on closed maps too, and the map that is opened later can undo it', async () => {
        const t = await table({ isOpen: false })
        const before = t.maps()
        // The two games compare their maps now and then, and would mend what was never sent.
        const sent: string[] = []
        const { session } = t.host
        const send = session.sendMapEdit.bind(session)
        session.sendMapEdit = (mapId, command, direction, origin) => {
          sent.push([mapId, command.kind, direction, origin].join(' '))
          send(mapId, command, direction, origin)
        }
        await t.build(both(t))
        expect(sent).toStrictEqual([
          'room tile.cells apply ai-assistant',
          'cave tile.cells apply ai-assistant',
          'cave object.remove apply ai-assistant',
          'room object.place apply ai-assistant',
        ])
        expect([steps(t, 'room'), steps(t, 'cave')]).toStrictEqual([1, 0])
        t.said[0].show?.()
        expect([t.asked.opened, t.asked.pointedAt.length]).toStrictEqual([['room'], 0])
        await until(t.isSame)
        t.said[0].offer?.undo()
        expect(t.maps()).toStrictEqual(before)
        await until(t.isSame)

        await t.build(both(t))
        // Its message takes it back where the person is, and the arrow there brings it again.
        await t.host.openMap('cave')
        const after = t.maps()
        t.said[1].offer?.undo()
        expect(t.maps()).toStrictEqual(before)
        t.host.engine?.redo()
        expect(t.maps()).toStrictEqual(after)
        t.said[1].show?.()
        expect(t.asked.opened.at(-1)).toBe('cave')
        expect(t.asked.pointedAt.length).toBe(1)
        await until(t.isSame)
        await t.rig.close()
      })

      await it('says what it took back, and an undo of that brings it again', async () => {
        const t = await table()
        await t.build(t.stepTo((room) => void Object.assign(room.layers[0], { sprites: [tile(2, 2, 7)] })))
        await t.build(
          t.stepTo((room) => void Object.assign(room.layers[0], { sprites: [] }), {
            isUndo: true,
            why: 'x'.repeat(80),
          }),
        )
        expect(t.said[1].words).toBe(`An assistant took back: ${'x'.repeat(59)}…`)
        const step = t.host.engine?.nextStep('undo') as Command
        expect(t.app.wordsOfStep(step, 'undo')).toBe('There again: what the assistant built')
        await t.rig.close()
      })
    })
  })
}
