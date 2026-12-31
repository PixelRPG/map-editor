import { describe, expect, it } from '@gjsify/unit'

import { Ways, type WaysHost } from './ways.ts'

const ENTITIES = [
  { id: 'ann', name: 'Ann', components: [], editorData: { template: 'character' } },
  { id: 'sign', name: 'Sign', components: [] },
]

/** The page `view` is open; a map comes up when `arrive` is called. */
function setUp(view = 'world') {
  const log: string[] = []
  const note =
    (words: string) =>
    (...args: unknown[]) =>
      void log.push([words, ...args.filter((arg) => typeof arg === 'string')].join(' '))
  const state = { arrive: () => {} }
  const router = {
    currentView: view,
    setView: (next: string) => {
      router.currentView = next
      log.push(`page ${next}`)
    },
  }
  const scenes = {
    currentSceneId: null as string | null,
    open: (mapId: string, ready: () => void) => {
      state.arrive = () => {
        scenes.currentSceneId ??= mapId
        router.currentView = 'map'
        ready()
      }
    },
  }
  const lists = {
    revealAction: note('step in the Library'),
    focusCharacter: note('person'),
    focusObject: note('thing'),
  }
  const ways = new Ways({
    window: { get_visible_dialog: () => null },
    store: {
      data: { entityLibrary: ENTITIES },
      findEntity: (id: string) => ENTITIES.find((entity) => entity.id === id) ?? null,
      mapDatas: () => [],
    },
    scenes,
    router,
    mapView: () => ({ arriveAt: note('arrive at'), revealAction: note('step on the map') }),
    libraryView: () => ({ castView: lists, objectsView: lists }),
    gameView: () => ({ showRoutineAction: note('step of') }),
    act: note('do'),
    choose: note('choose'),
    takeArrow: note('arrow'),
    showLibrary: note('chip'),
  } as unknown as WaysHost)
  return { ways, log, scenes, arrive: () => state.arrive() }
}

export default async () => {
  await describe('Ways', async () => {
    await it('leads to a thing on a map once the map is up, with nothing in the hand', async () => {
      const { ways, log, arrive } = setUp()
      ways.toLink({ action: 'win.focus-placement', target: ['garden', 'p-sign'] })
      expect(log).toStrictEqual([])
      arrive()
      expect(log).toStrictEqual(['arrow', 'arrive at p-sign'])
    })

    await it('chooses nothing when somebody opened another map meanwhile', async () => {
      const { ways, log, scenes, arrive } = setUp()
      ways.toPlacement('garden', 'p-sign')
      scenes.currentSceneId = 'kitchen'
      arrive()
      expect(log).toStrictEqual([])
    })

    await it('opens the Game page before a task, and no page before a thing', async () => {
      const task = setUp()
      task.ways.toLink({ action: 'win.edit-task', target: 'find-key' })
      expect(task.log).toStrictEqual(['page game', 'do edit-task find-key'])
      const thing = setUp()
      thing.ways.toLink({ action: 'win.open-object', target: 'sign' })
      expect(thing.log).toStrictEqual(['do open-object sign'])
    })

    await it('knows a character from a thing, and leads nowhere to what is gone', async () => {
      const { ways, log } = setUp()
      for (const id of ['ann', 'sign', 'gone']) ways.toEntity(id)
      expect(log).toStrictEqual(['do open-character ann', 'do open-object sign'])
    })

    await it('leads back to what asked on the map', async () => {
      const { ways, log } = setUp('map')
      const place = { path: [], action: 'talk' }
      ways.toAction({ kind: 'entity', id: 'ann' }, place, () => {})
      ways.toAction({ kind: 'routine', id: 'dance' }, place, () => {})
      expect(log).toStrictEqual(['chip characters', 'person ann', 'step in the Library', 'page game', 'step of dance'])
    })
  })
}
