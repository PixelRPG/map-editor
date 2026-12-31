import { describe, expect, it } from '@gjsify/unit'
import type { ComponentData, EntityDefinition, GameProjectData, MapResource } from '@pixelrpg/engine'

import { buildGameCheckup } from '../game-checkup.model.ts'
import { atOnce } from './can-be-finished.ts'
import { readWorld } from './reach-world.ts'
import { type StartAnswer, startShutIn } from './start-shut-in.ts'

const sheet = { data: { sprites: [{ id: 1, solid: true }] } }
const [press, step] = ['action-button', 'walk-onto'].map((on): ComponentData => ({ type: 'trigger', on }))
const body: ComponentData = { type: 'collision' }
const away: ComponentData = { type: 'teleport', targetMapId: 'map1', targetTileX: 0, targetTileY: 0 }
const does = (type: string, more: object = {}) =>
  ({ type: 'actions', actions: [{ id: 'a', type, ...more }] }) as unknown as ComponentData
const start: ComponentData = { type: 'spawn-point' }

const KINDS: Record<string, Pick<EntityDefinition, 'components' | 'states'>> = {
  S: { components: [start] },
  // A door, a sign, one who gives a key, a gate for it, what happens by itself, and the end.
  D: { components: [step, away] },
  T: { components: [press, does('show-text', { text: 'Hello' })] },
  K: { components: [press, does('give-item', { itemId: 'key' })] },
  G: {
    components: [body, press],
    states: [
      { id: 'open', when: { type: 'has-item', itemId: 'key' }, components: [{ type: 'collision', blocking: false }] },
    ],
  },
  A: {
    components: [
      { type: 'trigger', on: 'auto' },
      does('teleport', { targetMapId: 'map1', targetTileX: 0, targetTileY: 0 }),
    ],
  },
  E: { components: [press, does('end-game')] },
  // An end that waits for the key.
  W: { components: [press, does('end-game'), { type: 'presence', when: { type: 'has-item', itemId: 'key' } }] },
  O: { components: [press, { type: 'not-known-here' }] },
}

/** Maps drawn with letters: `#` wall, `.` free, else the thing of that name; `s` is a start in a wall. */
function find(rows: string[], more: object = {}): StartAnswer | null {
  const maps = [rows, ['...']].map((drawn, n) => {
    const cells = drawn.flatMap((row, y) => [...row].map((letter, x) => ({ letter, x, y })))
    const isWall = ({ letter }: { letter: string }) => letter === '#' || letter === 's'
    const mapData = {
      id: `map${n}`,
      columns: drawn[0].length,
      rows: drawn.length,
      layers: [{ id: 'l', sprites: cells.filter(isWall).map(({ x, y }) => ({ x, y, spriteSetId: 's', spriteId: 1 })) }],
      objectPlacements: cells.flatMap(({ letter, x: tileX, y: tileY }) => {
        const defId = letter.toUpperCase()
        return defId in KINDS ? [{ id: `${defId}${tileX}${tileY}`, defId, layerId: 'l', tileX, tileY }] : []
      }),
    }
    return { mapData, tileMaps: () => [], getSpriteSetResource: () => sheet } as unknown as MapResource
  })
  const project = {
    startup: { initialMapId: 'map0' },
    maps: maps.map(({ mapData }) => ({ id: mapData.id })),
    items: [{ id: 'key', name: 'Key' }],
    entityLibrary: Object.entries(KINDS).map(([id, kind]) => ({ id, name: id, ...kind })),
    ...more,
  } as unknown as GameProjectData
  const world = atOnce(readWorld({ project, maps }))
  if (!world) throw new Error('the game cannot be read')
  return atOnce(startShutIn(world))
}

const idsOf = (answer: StartAnswer | null) =>
  answer?.why === 'shut-in' ? answer.ways.map(({ placementId }) => placementId).join() : (answer?.why ?? '')

export default async () => {
  await describe('where the game begins', async () => {
    await it('is shut in where walls are before every door', async () => {
      expect(find(['S.#D', '..#.'])).toStrictEqual({
        why: 'shut-in',
        mapId: 'map0',
        start: { mapId: 'map0', placementId: 'S00', owner: { kind: 'thing', id: 'S' } },
        isOfDoors: true,
        ways: [{ mapId: 'map0', placementId: 'D30', owner: { kind: 'thing', id: 'D' } }],
      })
      // Somebody to talk to is no way out.
      expect(idsOf(find(['ST#D', '..#D']))).toBe('D30,D31')
      expect(find(['S..D', '..#.'])).toBe(null)
      expect(find(['S.#D', '..#D', '...D'])).toBe(null)
    })

    await it('is shut in on a map without doors where nothing can be got to', async () => {
      expect(idsOf(find(['S.#T', '..#K']))).toBe('T30,K31')
      expect(find(['ST#T', '..#K'])).toBe(null)
      expect(find(['S...'])).toBe(null)
    })

    await it('is not shut in by a gate, whether its key is there or missing', async () => {
      expect(find(['SKG.D', '###.#'])).toBe(null)
      expect(find(['S.G.D', '###.#'])).toBe(null)
    })

    await it('is not shut in where the game goes on by itself, or ends there', async () => {
      expect(find(['SA#D', '..#.'])).toBe(null)
      expect(find(['SE#D', '..#.'])).toBe(null)
    })

    await it('is shut in also where the end is near, and waits for what is behind the wall', async () => {
      expect(idsOf(find(['SW#D', '..#K']))).toBe('D30')
    })

    await it('says nothing where a part of the game is switched off or not known', async () => {
      expect(find(['SO#D', '..#.'])).toBe(null)
    })

    await it('may be in a wall, and then the hero walks out or cannot', async () => {
      const answer = find(['s..D'])
      expect(answer).toMatchObject({ why: 'wall', isForEver: false })
      expect(find(['s#.', '##.'])).toMatchObject({ why: 'wall', isForEver: true })
      expect(idsOf(find(['s#D', '##.']))).toBe('D20')
    })

    await it('is told in the Checkup, and what other rows say of it is not said twice', async () => {
      const shut = find(['S.#D', '..#.'])
      const wall = { kind: 'no-end', why: 'door', name: 'D', mapName: 'Isle', endMapName: 'Sea' } as const
      const noEnd = { row: { id: 'no-end', fact: wall, severity: 'problem', link: null } } as const
      const maps = [{ id: 'map0', name: 'Isle' }]
      const rows = (more: object) =>
        buildGameCheckup({ playerActorId: 'h', startMapId: 'map0', maps, start: shut, noEnd, ...more })
      expect(rows({}).filter(({ severity }) => severity === 'problem')).toStrictEqual([
        {
          id: 'start-shut-in',
          fact: { kind: 'start-shut-in', mapName: 'Isle', isOfDoors: true },
          severity: 'problem',
          link: { action: 'win.focus-placement', target: ['map0', 'S00'] },
        },
      ])
      const walledIn = [{ mapId: 'map0', placementId: 'D30', name: 'D', walled: 'around' }]
      const ids = rows({ walledIn }).map(({ id }) => id)
      expect(ids.includes('start-shut-in')).toBe(false)
      expect(ids.includes('no-end')).toBe(true)
      const inWall = rows({ start: find(['s..D']), noEnd: null }).find(({ id }) => id === 'starts-in-wall')
      expect(inWall?.severity).toBe('hint')
    })
  })
}
