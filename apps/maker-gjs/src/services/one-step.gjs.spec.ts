import { readFileSync } from 'node:fs'

import { describe, expect, it } from '@gjsify/unit'
import {
  type GameProjectData,
  type MapData,
  type ObjectPlacement,
  PlaceObjectCommand,
  renamedThing,
} from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'

import { libraryStepWords } from '../widgets/library-step-words.ts'
import { stepWithLibrary } from './library-step.ts'
import type { ProjectStoreEvents } from './project-store-events.ts'
import type { ProjectStore } from './project-store.ts'
import { gameOnDisk, type Person } from './random-game.test-data.ts'
import { renamedFrom, takeAlong } from './same-name.ts'
import { Two } from './two-people.test-data.ts'

const says = (id: string, speaker: string) => ({ id, type: 'show-text', text: 'Hm.', speaker })
const does = (...actions: unknown[]) => ({ components: [{ type: 'actions', actions }] })
const placed = (id: string, tileX: number, more: object) => ({ id, layerId: 'ground', tileX, tileY: 2, ...more })

const EVENTS = [
  'entity-library-changed',
  'routines-changed',
  'items-changed',
  'things-changed',
  'closed-map-edited',
  'languages-changed',
] as const satisfies readonly (keyof ProjectStoreEvents)[]

/** What `store` writes and says while `run` runs. */
function counted(store: ProjectStore, run: () => void) {
  const io = (store as unknown as { io: { writeText(path: string, text: string): boolean } }).io
  const { writeText } = io
  const counts: Record<string, number> = { writes: 0 }
  io.writeText = (path, text) => {
    counts.writes++
    return writeText(path, text)
  }
  const stops = EVENTS.map((event) =>
    store.on(event, (payload?: unknown) => {
      const name = [event, ...Object.values(payload ?? {})].join(' ')
      counts[name] = (counts[name] ?? 0) + 1
    }),
  )
  run()
  for (const stop of stops) stop()
  io.writeText = writeText
  return counts
}

/**
 * Two people with a game where Holm speaks everywhere: with their own words, twice in a scene and in each of two
 * routines, and on both maps, of which the host has `room` open. A voice nobody knows speaks beside them.
 */
async function everywhere() {
  const game = await gameOnDisk()
  Object.assign(game.data, {
    languages: { default: 'en', others: ['de'] },
    entityLibrary: [
      ...(game.data.entityLibrary ?? []),
      { id: 'holm', name: 'Holm', components: [{ type: 'dialogue', lines: ['Hm.'], speaker: 'Holm' }] },
      { id: 'scene', name: 'Scene', ...does(says('a', 'Holm'), says('b', 'Mrs Pell'), says('c', 'Holm')) },
    ],
    routines: ['r1', 'r2'].map((id) => ({ id, name: id, actions: [says('a', 'Holm')] })),
  } as unknown as GameProjectData)
  const put = (id: string, things: unknown[]) =>
    (game.maps.get(id)?.mapData as MapData).objectPlacements?.push(...(things as never[]))
  const own = { defId: 'scene', overrides: does(says('a', 'Holm'), says('b', 'Holm')) }
  put('room', [placed('one', 1, own), placed('two', 2, own), placed('three', 3, own)])
  put('cave', [placed('four', 1, own), placed('five', 2, own)])
  const two = await Two.meet(1, game)
  await two.host.side.openMap('room')
  await two.guest.side.openMap('cave')
  const { store } = two.host
  const rename = (name: string, by: Person = two.host) => {
    const now = by.store.findEntity('holm')
    if (now) by.store.upsertEntity(renamedThing(now, name), 'cast')
  }
  const engine = () => {
    const { engine } = two.host.side
    if (!engine) throw new Error('no map is open')
    return engine
  }
  /** As the window does it. */
  const arrow = (which: 'undo' | 'redo') =>
    stepWithLibrary(store, which, engine().nextStep(which), () => engine()[which]())
  /** The arrow, and what is said of it. */
  const arrowSays = (which: 'undo' | 'redo') => {
    const step = engine().nextStep(which)
    arrow(which)
    return step && libraryStepWords(store, which, step)
  }
  /** Everybody's name for who speaks, with how often: in the lists of the project, in the room, in the cave. */
  const speakers = ({ side, store: own }: Person) =>
    [[own.data?.entityLibrary, own.data?.routines], side.map('room'), side.map('cave')].map((where) => {
      const all = (JSON.stringify(where).match(/(?<="speaker":")[^"]*/g) ?? []).filter((name) => name !== 'Mrs Pell')
      return [...new Set(all)].map((name) => `${name} ${all.length / (new Set(all).size || 1)}`).join()
    })
  const all = (name: string) => [`${name} 5`, `${name} 6`, `${name} 4`]
  /** Both have the same, and that is `wanted`. */
  const both = async (wanted: string[]) => {
    await two.quiet()
    expect([two.host, two.guest].map(speakers)).toStrictEqual([wanted, wanted])
    expect([two.host, two.guest].map(({ store: own }) => own.findEntity('holm')?.name)).toStrictEqual(
      [wanted, wanted].map(([first]) => first.replace(/ \d+$/, '')),
    )
    for (const id of ['room', 'cave']) expect(two.guest.side.digest(id)).toBe(two.host.side.digest(id))
  }
  return { two, store, rename, arrow, arrowSays, engine, speakers, all, both }
}

export default async () => {
  await describe('A new name for somebody who speaks everywhere', async () => {
    await it('is one write, one word for each kind and one step, and on the disk when the call returns', async () => {
      const { two, store, rename, engine } = await everywhere()
      const counts = counted(store, () => {
        rename('Hill')
        const { entityLibrary, routines } = JSON.parse(readFileSync(store.resource?.path ?? '', 'utf8'))
        expect(JSON.stringify([entityLibrary, routines])).not.toContain('"Holm"')
      })
      expect(counts).toStrictEqual({
        writes: 1,
        'entity-library-changed cast': 1,
        'routines-changed': 1,
        'things-changed': 1,
        'closed-map-edited cave': 1,
      })
      engine().undo()
      expect(engine().canUndo()).toBe(false)
      await two.rig.close()
    })

    await it('goes to the friend once for each entry and each thing, however often Holm speaks there', async () => {
      const { two, rename } = await everywhere()
      const { session } = two.host.side
      if (!session) throw new Error('nobody is there')
      const sent: string[] = []
      const { sendProjectOp, sendMapEdit } = session
      session.sendProjectOp = (build, to) => {
        sent.push('entry')
        sendProjectOp.call(session, build, to)
      }
      session.sendMapEdit = (mapId, ...rest) => {
        sent.push(mapId)
        sendMapEdit.call(session, mapId, ...rest)
      }
      rename('Hill')
      expect(sent.sort()).toStrictEqual(['cave', 'cave', 'entry', 'entry', 'entry', 'entry'])
      await two.rig.close()
    })

    await it('is the same at both, goes back with one undo on the map, and comes again with one redo', async () => {
      const { two, rename, arrowSays, all, both } = await everywhere()
      await both(all('Holm'))
      rename('Hill')
      await both(all('Hill'))
      expect(arrowSays('undo')).toBe('The name is “Holm” now')
      await both(all('Holm'))
      expect(arrowSays('redo')).toBe('The name is “Hill” now')
      await both(all('Hill'))
      await two.rig.close()
    })

    await it('is written and said once when it goes back, too', async () => {
      const { two, store, rename, arrow } = await everywhere()
      rename('Hill')
      const counts = counted(store, () => arrow('undo'))
      expect([counts.writes, counts['entity-library-changed game'], counts['routines-changed']]).toStrictEqual([
        1, 1, 1,
      ])
      await two.rig.close()
    })

    await it('leaves what was done on the map before it, and what somebody wrote since', async () => {
      const { two, store, rename, arrow, engine } = await everywhere()
      const placement = { id: 'chair', layerId: 'ground', tileX: 5, tileY: 5, defId: 'h1' }
      engine().executeCommand(new PlaceObjectCommand({ placement }))
      rename('Hill')
      const scene = store.findEntity('scene')
      if (scene) store.upsertEntity({ ...scene, name: 'Other scene' }, 'game')
      arrow('undo')
      const chair = () => two.host.side.map('room').objectPlacements?.some(({ id }) => id === 'chair')
      expect([store.findEntity('holm')?.name, store.findEntity('scene')?.name, chair()]).toStrictEqual([
        'Holm',
        'Other scene',
        true,
      ])
      arrow('undo')
      expect(chair()).toBe(false)
      await two.rig.close()
    })

    await it('stays when a friend gave another one since', async () => {
      const { two, rename, arrowSays, all, both } = await everywhere()
      rename('Hill')
      await two.quiet()
      rename('Pond', two.guest)
      await both(all('Pond'))
      expect(arrowSays('undo')).toBe(null)
      await both(all('Pond'))
      await two.rig.close()
    })

    await it('can go back where it was given last, and no more on a map where there was an older one', async () => {
      const { two, rename, arrow, engine, all, both } = await everywhere()
      rename('Hill')
      await two.host.side.openMap('cave')
      rename('Pond')
      await two.host.side.openMap('room')
      expect(engine().canUndo()).toBe(false)
      await two.host.side.openMap('cave')
      arrow('undo')
      await both(all('Hill'))
      await two.rig.close()
    })

    await it('is saved and said as well where no map is open, and is no step there', async () => {
      const { two, store, rename, all, both } = await everywhere()
      two.host.side.closeMap()
      const counts = counted(store, () => rename('Hill'))
      expect([counts.writes, counts['closed-map-edited room'], counts['closed-map-edited cave']]).toStrictEqual([
        1, 1, 1,
      ])
      await both(all('Hill'))
      await two.rig.close()
    })

    await it('is one step also while the map is still being built', async () => {
      const { two, rename, arrow, engine, all, both } = await everywhere()
      const opening = two.host.side.switchMap('cave')
      rename('Hill')
      await opening
      await until(() => engine().canUndo())
      await both(all('Hill'))
      arrow('undo')
      await both(all('Holm'))
      await two.rig.close()
    })
  })

  await describe('Other things that follow a name', async () => {
    await it('"Rename there too" is one write and one step, and its Undo one write', async () => {
      const { two, store, arrow, engine } = await everywhere()
      const [before] = [store.findEntity('scene')]
      if (!before) throw new Error('no scene')
      for (const mapId of ['room', 'cave'])
        for (const { id } of two.host.side.map(mapId).objectPlacements?.filter(({ defId }) => defId === 'scene') ?? [])
          store.changePlacement(mapId, id, (now) => ({ ...now, overrides: { ...now.overrides, name: 'Scene' } }))
      store.upsertEntity({ ...before, name: 'Play' }, 'game')
      const names = () =>
        ['room', 'cave'].flatMap((id) =>
          (two.host.side.map(id).objectPlacements ?? []).flatMap(({ overrides }) => overrides?.name ?? []),
        )
      const others = ['one', 'two', 'four', 'five'].map((id) => ({
        kind: 'placement' as const,
        mapId: id.startsWith('f') ? 'cave' : 'room',
        id,
      }))
      const newest = engine().nextStep('undo')
      let offer: ReturnType<typeof takeAlong> = null
      const there = counted(store, () => (offer = takeAlong(store, renamedFrom(store, before), others)))
      expect(there).toStrictEqual({ writes: 0, 'things-changed': 1, 'closed-map-edited cave': 1 })
      expect(names()).toStrictEqual(['Play', 'Play', 'Scene', 'Play', 'Play'])
      arrow('undo')
      expect([engine().nextStep('undo'), names()]).toStrictEqual([newest, Array(5).fill('Scene')])
      arrow('redo')
      const back = counted(store, () => offer?.undo())
      expect([back.writes, back['things-changed'], names()]).toStrictEqual([1, 1, Array(5).fill('Scene')])
      await two.rig.close()
    })

    await it('another first language is one write, each kind is said once, and no arrow takes it back', async () => {
      const { two, store, engine } = await everywhere()
      const own = { defId: 'h1', overrides: { name: 'Play', names: { de: 'Stück' } } }
      for (const mapId of ['room', 'cave'])
        store.editMap(mapId, () => new PlaceObjectCommand({ placement: placed('hero', 5, own) as ObjectPlacement }))
      for (const id of ['holm', 'scene', 'h1']) {
        const one = store.findEntity(id)
        if (one) store.upsertEntity({ ...one, names: { de: `${one.name} (de)` } }, 'game')
      }
      const newest = engine().nextStep('undo')
      const counts = counted(store, () => store.setLanguages({ default: 'de', others: ['en'] }))
      expect(counts).toStrictEqual({
        writes: 1,
        'entity-library-changed game': 1,
        'things-changed': 1,
        'closed-map-edited cave': 1,
        'languages-changed': 1,
      })
      const names = two.host.side.map('room').objectPlacements?.flatMap(({ overrides }) => overrides?.name ?? [])
      expect([names, engine().nextStep('undo')]).toStrictEqual([['Stück'], newest])
      expect(store.findEntity('h1')?.name.endsWith('(de)')).toBe(true)
      await two.rig.close()
    })

    await it('what was done before something broke is saved and said all the same', async () => {
      const { two, store } = await everywhere()
      const before = store.findEntity('scene')
      const counts = counted(store, () => {
        expect(() =>
          store.asOneStep(() => {
            if (before) store.upsertEntity({ ...before, names: { de: 'Szene' } }, 'game')
            throw new Error('broken')
          }),
        ).toThrow()
      })
      expect(counts).toStrictEqual({ writes: 1, 'entity-library-changed game': 1 })
      const after = counted(store, () => store.upsertRoutine({ id: 'r3', name: 'r3', actions: [] }))
      expect(after).toStrictEqual({ writes: 1, 'routines-changed': 1 })
      await two.rig.close()
    })
  })
}
