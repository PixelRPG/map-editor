import { type ActionData, type GameProjectData, type MapData, renamedThing } from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'

import { type Difference, differenceBetween } from './difference.ts'
import { Draft } from './draft.ts'
import { Names } from './names.ts'
import { renameIn } from './names-changed.ts'
import { resize } from './sizes.ts'
import { withStepIds } from './step-ids.ts'
import { takeBack } from './taken-back.ts'
import { readPlacedRows, withRowsChanged, writeRows } from './talk-rows.ts'

const mapCalled = (id: string): MapData => ({
  ...{ id, name: id, version: '1.0.0', tileWidth: 16, tileHeight: 16, columns: 4, rows: 4, objectPlacements: [] },
  layers: [{ id: 'ground', name: 'Ground', visible: true, sprites: [] }],
})
const personCalled = (id: string, name: string, says = 'Hello') => ({
  ...{ id, name },
  components: [{ type: 'actions', actions: [{ type: 'show-text', id: 'hello', speaker: name, text: says }] }],
})
const game = (): Draft =>
  new Draft({
    data: {
      ...{ id: 'game', name: 'Game', version: '1.0.0', spriteSets: [], startup: { initialMapId: 'meadow' } },
      maps: ['meadow', 'cave'].map((id) => ({ id, name: id, path: `./maps/${id}.json`, type: 'map' })),
      entityLibrary: [personCalled('ann', 'Ann'), personCalled('ben', 'Ben'), personCalled('cleo', 'Cleo')],
      playerActorId: 'ann',
    } as unknown as GameProjectData,
    maps: ['meadow', 'cave'].map(mapCalled),
  })
const NO_SHEETS = new Map()

/** What is there, or what was said against it, once `call` is taken back out of a game where `since` came after it. */
function takenBackAfter(call: (draft: Draft) => void, since: (draft: Draft) => void = () => {}, before = game()) {
  const then = new Draft(before)
  call(then)
  // As an undo of another day reads it.
  const difference: Difference = JSON.parse(JSON.stringify(differenceBetween(before, then, NO_SHEETS)))
  const now = new Draft(then)
  since(now)
  try {
    takeBack(now, difference, 'b1', NO_SHEETS)
  } catch (error) {
    return { now, said: (error as Error).message }
  }
  return { now, said: null }
}

const person = ({ data }: Draft, id: string) => data.entityLibrary?.find((one) => one.id === id)
const change = ({ data }: Draft, id: string, to: object) => {
  data.entityLibrary = data.entityLibrary?.map((one) => (one.id === id ? { ...one, ...to } : one))
}
const rename = (draft: Draft, id: string, name: string) => {
  const { data } = draft
  data.entityLibrary = data.entityLibrary?.map((one) => (one.id === id ? renamedThing(one, name) : one))
}
/** Puts a row above the others of a talk, as `build` does. */
function sayFirst(draft: Draft, id: string, gold: number): void {
  const telling = { names: new Names(draft), speaker: person(draft, id)?.name ?? '' }
  const components = person(draft, id)?.components.map((one) => {
    if (one.type !== 'actions') return one
    const before = one.actions as ActionData[]
    const row = { 'before 0': { when: { gold }, say: `${gold}!` } }
    const rows = withRowsChanged(writeRows(before, telling), row, 'talk')
    return { ...one, actions: withStepIds(readPlacedRows(rows, telling), before) }
  })
  change(draft, id, { components })
}
const remove = ({ data }: Draft, id: string) => {
  data.entityLibrary = data.entityLibrary?.filter((one) => one.id !== id)
}
/** Makes the meadow, which is four by four, so wide. */
const widen = ({ maps }: Draft, columns: number) => resize(maps[0], { columns, rows: 4 }, NO_SHEETS)
const putAt = ({ maps }: Draft, id: string, tileX: number) => {
  const others = maps[0].objectPlacements?.filter((one) => one.id !== id) ?? []
  maps[0].objectPlacements = [...others, { id, defId: 'ben', tileX, tileY: 0, layerId: 'ground' }]
}
const paint = ({ maps }: Draft, x: number, spriteId: number) => {
  const others = maps[0].layers[0].sprites?.filter((one) => one.x !== x) ?? []
  maps[0].layers[0].sprites = [...others, { x, y: 0, spriteSetId: 'sheet', spriteId }]
}
const beginOn = ({ data }: Draft, initialMapId: string) => {
  data.startup = { ...data.startup, initialMapId }
}
const takeAway = ({ data, maps }: Draft, id: string) => {
  data.maps = data.maps.filter((one) => one.id !== id)
  maps.splice(
    maps.findIndex((one) => one.id === id),
    1,
  )
}

export default async () => {
  await describe('build: the undo of a piece of work', async () => {
    await it('names all that was changed again since, each once, and how to go on', async () => {
      const { said } = takenBackAfter(
        (draft) => {
          change(draft, 'ben', { name: 'Bert' })
          renameIn(draft, 'cave', 'Den')
          renameIn(draft, null, 'Tale')
          draft.data.playerActorId = 'ben'
          beginOn(draft, 'cave')
        },
        (draft) => {
          change(draft, 'ben', { name: 'Bob' })
          renameIn(draft, 'cave', 'Hole')
          renameIn(draft, null, 'Story')
          draft.data.playerActorId = 'cleo'
          draft.newMap('Isle', (id) => mapCalled(id))
          beginOn(draft, 'isle')
        },
      )
      expect(said).toBe(
        'The same was changed again since "b1": "Bert", the name of the game, the name of cave, who the hero is, ' +
          'where the game begins. Take that back first, or make it as it should be with "change".',
      )
    })

    await it('says nothing where somebody took the same back by hand', async () => {
      const { now, said } = takenBackAfter(
        (draft) => {
          renameIn(draft, 'cave', 'Den')
          draft.data.playerActorId = 'ben'
          beginOn(draft, 'cave')
        },
        (draft) => {
          renameIn(draft, 'cave', 'cave')
          draft.data.playerActorId = 'ann'
          beginOn(draft, 'meadow')
        },
      )
      expect(said).toBe(null)
      expect(now.data.startup.initialMapId).toBe('meadow')
    })

    await it('takes back a talk of somebody who got another name since, and the name stays', async () => {
      const { now, said } = takenBackAfter(
        (draft) => sayFirst(draft, 'ben', 500),
        (draft) => rename(draft, 'ben', 'Bob'),
      )
      expect(said).toBe(null)
      expect(person(now, 'ben')).toStrictEqual(personCalled('ben', 'Bob') as never)
    })

    await it('refuses to take a row away that another one was put above since', async () => {
      const { said } = takenBackAfter(
        (draft) => sayFirst(draft, 'ben', 500),
        (draft) => sayFirst(draft, 'ben', 600),
      )
      expect(said).toContain('since "b1": "Ben". ')
    })

    await it('leaves whoever was removed since where they are, and brings back whom the call removed', async () => {
      const gone = takenBackAfter(
        (draft) => change(draft, 'ben', { name: 'Bert' }),
        (draft) => remove(draft, 'ben'),
      )
      expect(gone.said).toBe(null)
      expect(person(gone.now, 'ben')).toBe(undefined)
      expect(person(takenBackAfter((draft) => remove(draft, 'ben')).now, 'ben')?.name).toBe('Ben')
    })

    await it('lets the game begin on a map again that comes back with the same undo', async () => {
      const { now, said } = takenBackAfter((draft) => {
        beginOn(draft, 'cave')
        takeAway(draft, 'meadow')
      })
      expect(said).toBe(null)
      expect(now.data.startup.initialMapId).toBe('meadow')
      expect(now.maps.map(({ id }) => id)).toStrictEqual(['cave', 'meadow'])
    })

    await it('takes a new map away again on which the same call lets the game begin', async () => {
      const { now, said } = takenBackAfter((draft) => beginOn(draft, draft.newMap('Isle', (id) => mapCalled(id)).id))
      expect(said).toBe(null)
      expect(now.data.startup.initialMapId).toBe('meadow')
      expect(now.data.maps.map(({ id }) => id)).toStrictEqual(['meadow', 'cave'])
    })

    await it('says so when the map the game began on is gone', async () => {
      const { said } = takenBackAfter(
        (draft) => beginOn(draft, 'cave'),
        (draft) => takeAway(draft, 'meadow'),
      )
      expect(said).toContain('since "b1": the map meadow, where the game began and which is gone. ')
    })

    await it('takes new room away with all the call put there, and refuses where more is there since', async () => {
      const grown = (draft: Draft) => {
        widen(draft, 6)
        putAt(draft, 'guard', 5)
        paint(draft, 5, 1)
      }
      const { now, said } = takenBackAfter(grown)
      expect(said).toBe(null)
      expect(now.maps[0].columns).toBe(4)
      expect(now.maps[0].objectPlacements).toStrictEqual([])
      const more = takenBackAfter(grown, (draft) => putAt(draft, 'guest', 4))
      expect(more.said).toContain('since "b1": what is on the new part of meadow. ')
    })

    await it('says nothing of the new room where the map has another size since', async () => {
      const { said } = takenBackAfter(
        (draft) => {
          widen(draft, 6)
          paint(draft, 1, 1)
        },
        (draft) => {
          widen(draft, 7)
          putAt(draft, 'guest', 5)
          paint(draft, 1, 2)
        },
      )
      expect(said).toContain('since "b1": the size of meadow, 1 tile of meadow. ')
    })

    await it('puts somebody back on a part that was cut off after they had gone', async () => {
      const before = game()
      putAt(before, 'guard', 3)
      const { now, said } = takenBackAfter(
        (draft) => {
          putAt(draft, 'guard', 1)
          widen(draft, 2)
        },
        undefined,
        before,
      )
      expect(said).toBe(null)
      expect(now.maps[0].columns).toBe(4)
      expect(now.maps[0].objectPlacements?.map(({ tileX }) => tileX)).toStrictEqual([3])
    })
  })
}
