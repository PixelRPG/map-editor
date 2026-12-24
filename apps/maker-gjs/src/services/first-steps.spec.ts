import { describe, expect, it } from '@gjsify/unit'
import type { Command, EntityDefinition, GameProjectData, MapData, ObjectPlacement } from '@pixelrpg/engine'

import type { FirstStepId, FirstStepsProgress } from './first-steps.model.ts'
import { FirstSteps } from './first-steps.ts'
import { type FirstStepsStore, parseFirstSteps, withFirstSteps } from './first-steps-store.ts'

const HOME = '/games/one/game-project.json'

const says = (text: string) => [{ type: 'actions', actions: [{ id: 'a', type: 'show-text', text: { en: text } }] }]

const thing = (id: string, template: string, components: unknown[]): EntityDefinition =>
  ({ id, name: id, components, editorData: { template } }) as EntityDefinition

const gives = (itemId: string) => [
  {
    type: 'actions',
    actions: [
      { id: 'a', type: 'give-item', itemId, qty: 1 },
      { id: 'b', type: 'set-flag', flag: 'chest-open', value: true },
    ],
  },
]

const at = (id: string, defId: string, extra: Partial<ObjectPlacement> = {}): ObjectPlacement => ({
  id,
  defId,
  layerId: 'ground',
  tileX: 1,
  tileY: 1,
  ...extra,
})

/** One small game with a sign, and one person who works on it. */
function world(store: { all: FirstStepsStore } = { all: {} }) {
  const map = { objectPlacements: [at('sign-1', 'sign')] } as unknown as MapData
  const data = {
    editorData: { firstSteps: { mapId: 'forest', signId: 'sign-1' } },
    items: [{ id: 'gem', name: 'Gem' }],
    entityLibrary: [
      thing('sign', 'sign', says('Hello')),
      thing('chest', 'chest', gives('gem')),
      thing('bare-chest', 'chest', gives('')),
      thing('door', 'door', []),
    ],
  } as unknown as GameProjectData
  const finished: [FirstStepId, boolean][] = []
  const steps = new FirstSteps({
    data: () => data,
    map: (id) => (id === 'forest' ? map : undefined),
    load: (path) => store.all[path] ?? null,
    save: (path, progress) => {
      store.all = withFirstSteps(store.all, path, progress)
    },
    finished: (step, isLast) => finished.push([step, isLast]),
  })
  /** The engine applies a command, then says so. */
  const place = (placement: ObjectPlacement, origin?: string, mapId = 'forest'): Command => {
    const placements = map.objectPlacements as ObjectPlacement[]
    const index = placements.findIndex(({ id }) => id === placement.id)
    const replaced = index < 0 ? undefined : placements[index]
    if (index < 0) placements.push(placement)
    else placements[index] = placement
    const command = { kind: 'object.place', payload: { placement, replaced } } as unknown as Command
    steps.commandDone(mapId, command, origin)
    return command
  }
  const paint = (kind = 'tile.paint', payload: unknown = {}, origin?: string, mapId = 'forest'): Command => {
    const command = { kind, payload } as unknown as Command
    steps.commandDone(mapId, command, origin)
    return command
  }
  const rewrite = (id: string, components: unknown[], byThePerson = true): void => {
    const entry = data.entityLibrary?.find((def) => def.id === id) as EntityDefinition
    entry.components = components as EntityDefinition['components']
    steps.libraryChanged(byThePerson)
  }
  steps.open(HOME)
  return { data, map, steps, finished, place, paint, rewrite, store, done: () => finished.map(([step]) => step) }
}

/** What finishes each task, by the person. */
const DO: Record<Exclude<FirstStepId, 'open-chest'>, (w: ReturnType<typeof world>) => void> = {
  'read-sign': (w) => w.steps.thingSetOff('sign-1'),
  'own-text': (w) => void w.place(at('sign-1', 'sign', { overrides: { components: says('Mine') as never } })),
  paint: (w) => void w.paint(),
  chest: (w) => void w.place(at('c1', 'chest')),
}
const openChest = (w: ReturnType<typeof world>, id = 'c1') => {
  w.steps.thingSetOff(id)
  w.steps.flagSet('chest-open', true, id)
}

export default async () => {
  await describe('first steps', async () => {
    await it('shows no task without a mark, or when its map or sign is gone', async () => {
      const w = world()
      expect(w.steps.current?.number).toBe(1)
      w.map.objectPlacements = []
      expect(w.steps.current).toBe(null)
      expect(w.steps.mapId).toBe(null)
      for (const firstSteps of [undefined, null, true, {}, { mapId: 'gone', signId: 'sign-1' }]) {
        w.data.editorData = { firstSteps } as never
        w.steps.open(HOME)
        expect(w.steps.current).toBe(null)
      }
      w.steps.open(null)
      expect(w.steps.current).toBe(null)
    })

    await it('turns each task done by its own event and by no other', async () => {
      for (const [step, act] of Object.entries(DO)) {
        const w = world()
        act(w)
        expect(w.done()).toStrictEqual([step as FirstStepId])
      }
      const w = world()
      w.place(at('c1', 'chest'))
      openChest(w)
      expect(w.done()).toStrictEqual(['chest', 'open-chest'])
    })

    await it('takes the tasks in any order and says which was the last', async () => {
      const w = world()
      DO.chest(w)
      openChest(w)
      expect(w.steps.current?.number).toBe(1)
      DO.paint(w)
      DO['read-sign'](w)
      expect(w.steps.current).toStrictEqual({ id: 'own-text', number: 2, total: 5, folded: false })
      DO['own-text'](w)
      expect(w.steps.current).toBe(null)
      expect(w.steps.mapId).toBe(null)
      expect(w.finished.map(([, last]) => last)).toStrictEqual([false, false, false, false, true])
    })

    await it('counts one paint command of the person, not an eraser', async () => {
      for (const [kind, payload, counts] of [
        ['tile.fill', {}, true],
        ['tile.cells', { label: { verb: 'stamp' } }, true],
        ['tile.cells', {}, true],
        ['tile.cells', { label: { verb: 'erase' } }, false],
        ['tile.erase', {}, false],
        ['layer.add', {}, false],
      ] as const) {
        const w = world()
        w.paint(kind, payload)
        expect(w.done().length).toBe(counts ? 1 : 0)
      }
    })

    await it('does not count what the assistant did, not even when the person redoes it', async () => {
      const w = world()
      const command = w.paint('tile.paint', {}, 'assistant')
      w.steps.commandDone('forest', command)
      w.place(at('c1', 'chest'), 'assistant')
      openChest(w)
      w.place(at('sign-1', 'sign', { overrides: { components: says('Beep') as never } }), 'assistant')
      expect(w.done()).toStrictEqual([])
      // Moving the sign afterwards does not make its words the person's.
      w.place({ ...(w.map.objectPlacements?.[0] as ObjectPlacement), tileX: 5 })
      expect(w.done()).toStrictEqual([])
    })

    await it('does not count work on another map', async () => {
      const w = world()
      w.paint('tile.paint', {}, undefined, 'cave')
      w.place(at('c1', 'chest'), undefined, 'cave')
      expect(w.done()).toStrictEqual([])
    })

    await it('wants new words on the sign, not none and not the old ones', async () => {
      const w = world()
      const write = (text: string) => w.place(at('sign-1', 'sign', { overrides: { components: says(text) as never } }))
      write('  ')
      write('Hello')
      expect(w.done()).toStrictEqual([])
      write('My sign')
      expect(w.done()).toStrictEqual(['own-text'])
    })

    await it('takes words written in the Library, but only the person’s', async () => {
      const w = world()
      w.rewrite('sign', says('From a friend'), false)
      w.rewrite('door', says('Creak'))
      expect(w.done()).toStrictEqual([])
      w.rewrite('sign', says('From me'))
      expect(w.done()).toStrictEqual(['own-text'])
    })

    await it('waits for something in the chest', async () => {
      const w = world()
      w.place(at('c1', 'bare-chest'))
      expect(w.done()).toStrictEqual([])
      expect(w.steps.emptyChestId).toBe('c1')
      openChest(w)
      expect(w.done()).toStrictEqual([])
      w.place(at('c1', 'bare-chest', { overrides: { components: gives('gem') as never } }))
      expect(w.done()).toStrictEqual(['chest'])
      expect(w.steps.emptyChestId).toBe(null)

      const library = world()
      library.place(at('c1', 'bare-chest'))
      library.rewrite('bare-chest', gives('gem'))
      expect(library.done()).toStrictEqual(['chest'])
    })

    await it('takes only the own flag of the own chest, set by opening it in this run', async () => {
      const w = world()
      ;(w.map.objectPlacements as ObjectPlacement[]).push(at('old', 'chest'))
      w.place(at('c1', 'chest'))
      openChest(w, 'old')
      // By hand, in the Game memory.
      w.steps.flagSet('chest-open', true, 'c1')
      w.steps.thingSetOff('c1')
      w.steps.flagSet('another', true, 'c1')
      w.steps.flagSet('chest-open', false, 'c1')
      w.steps.flagSet('chest-open', true)
      w.steps.runStarted()
      w.steps.flagSet('chest-open', true, 'c1')
      expect(w.done()).toStrictEqual(['chest'])
      openChest(w)
      expect(w.done()).toStrictEqual(['chest', 'open-chest'])
    })

    await it('goes on where it stopped, and starts a second copy at the first task', async () => {
      const store = { all: {} as FirstStepsStore }
      const first = world(store)
      DO['read-sign'](first)
      first.place(at('c1', 'bare-chest'))
      first.steps.fold(true)

      const again = world({ all: parseFirstSteps(JSON.stringify(store.all)) })
      expect(again.steps.current).toStrictEqual({ id: 'own-text', number: 2, total: 5, folded: true })
      again.steps.open('/games/two/game-project.json')
      expect(again.steps.current).toStrictEqual({ id: 'read-sign', number: 1, total: 5, folded: false })
    })

    await it('compares the sign with what it said at the first visit', async () => {
      const store = { all: {} as FirstStepsStore }
      world(store)
      expect(store.all[HOME].signTexts).toStrictEqual(['Hello'])
    })
  })

  await describe('first steps store', async () => {
    const progress: FirstStepsProgress = { done: ['paint'], signTexts: ['Hi'], chests: ['c1'], folded: true }

    await it('reads a damaged file as nothing done', async () => {
      for (const text of ['{', '[]', 'null', '7', '{"/a":3}', '{"/a":{"done":"paint"}}']) {
        expect(parseFirstSteps(text)).toStrictEqual({})
      }
      const odd = parseFirstSteps('{"/a":{"done":["paint","fly",1],"signTexts":[2],"chests":[],"folded":"yes"}}')
      expect(odd['/a']).toStrictEqual({ done: ['paint'], signTexts: [], chests: [], folded: false })
    })

    await it('keeps projects apart and forgets the oldest', async () => {
      let store = withFirstSteps({}, '/a', progress)
      expect(parseFirstSteps(JSON.stringify(store))).toStrictEqual({ '/a': progress })
      for (let i = 0; i < 40; i++) store = withFirstSteps(store, `/${i}`, progress)
      expect(Object.keys(store).length).toBe(32)
      expect(store['/a']).toBeUndefined()
    })
  })
}
