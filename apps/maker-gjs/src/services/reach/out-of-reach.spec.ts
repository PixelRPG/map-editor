import { describe, expect, it } from '@gjsify/unit'
import type { EntityDefinition, GameProjectData, MapResource } from '@pixelrpg/engine'

import { buildGameCheckup } from '../game-checkup.model.ts'
import { atOnce } from './can-be-finished.ts'
import { type OutOfReach, outOfReach } from './out-of-reach.ts'
import { readWorld } from './reach-world.ts'

const [WALL, LAKE, TABLE] = [1, 2, 3]
const sheet = {
  data: {
    sprites: [
      { id: WALL, solid: true },
      { id: LAKE, solid: true, tileProperties: { walkable: true, surface: 'water', swimmable: true } },
      { id: TABLE, solid: true, tags: ['table'] },
    ],
  },
}
const [button, body] = [{ type: 'trigger', on: 'action-button' }, { type: 'collision' }]
const words = { type: 'dialogue', text: 'Ahoy' }
const npc = { editorData: { template: 'npc' } }
type Kind = Omit<Partial<EntityDefinition>, 'components'> & { components: object[] }
const KINDS: Record<string, Kind> = {
  S: { components: [{ type: 'spawn-point' }] },
  P: { ...npc, components: [body, button, words] },
  // Sells something, or has nothing to say.
  V: { ...npc, components: [body, button, { type: 'shop', entries: [] }] },
  N: { ...npc, components: [body, button] },
  W: { ...npc, components: [body, button, words, { type: 'npc-route', behavior: 'wander' }] },
  C: { components: [body, button, words] },
  K: {
    components: [
      { type: 'trigger', on: 'walk-onto' },
      { type: 'item', itemId: 'key' },
    ],
  },
  // A plate, one with nothing on it, and one that is there only at times.
  T: {
    components: [
      { type: 'trigger', on: 'walk-off' },
      { type: 'actions', actions: [{ id: 'w', type: 'wait', seconds: 1 }] },
    ],
  },
  O: { components: [{ type: 'trigger', on: 'walk-onto' }] },
  Q: {
    components: [
      { type: 'trigger', on: 'walk-onto' },
      { type: 'item', itemId: 'key' },
      { type: 'presence', when: { type: 'flag-is', flag: 'f', equals: true } },
    ],
  },
  // Leads on, or begins by itself, or nothing ever begins it.
  D: { components: [body, button, words, { type: 'teleport', targetMapId: 'map0', targetTileX: 0, targetTileY: 0 }] },
  A: { components: [body, { type: 'trigger', on: 'map-enter' }, words] },
  E: { components: [body, words] },
  G: {
    components: [body, button, words],
    states: [{ id: 'open', when: { flag: 'f' }, components: [{ type: 'collision', blocking: false }] }],
  },
}

/** Maps drawn with letters: `#` wall, `~` water, `=` a table, `.` free, else the thing of that name; in small, it stands in a wall. */
function look(rows: string[], more: object = {}, otherRows?: string[], alsoThere: object[] = []): OutOfReach {
  const maps = [rows, ...(otherRows ? [otherRows] : [])].map((drawn, n) => {
    const cells = drawn.flatMap((row, y) => [...row].map((letter, x) => ({ letter, x, y })))
    const mapData = {
      id: `map${n}`,
      columns: drawn[0].length,
      rows: drawn.length,
      layers: [
        {
          id: 'l',
          sprites: cells.flatMap(({ letter, x, y }) => {
            const isWall = letter === '#' || (letter !== letter.toUpperCase() && letter.toUpperCase() in KINDS)
            const spriteId = isWall ? WALL : { '~': LAKE, '=': TABLE }[letter]
            return spriteId ? [{ x, y, spriteSetId: 's', spriteId }] : []
          }),
        },
      ],
      objectPlacements: [
        ...cells.flatMap(({ letter, x: tileX, y: tileY }) => {
          const defId = letter.toUpperCase()
          return defId in KINDS ? [{ id: `${defId}${tileX}${tileY}`, defId, layerId: 'l', tileX, tileY }] : []
        }),
        ...alsoThere,
      ],
    }
    return { mapData, tileMaps: () => [], getSpriteSetResource: () => sheet } as unknown as MapResource
  })
  const project = {
    startup: { initialMapId: 'map0' },
    maps: maps.map(({ mapData }) => ({ id: mapData.id })),
    entityLibrary: Object.entries(KINDS).map(([id, kind]) => ({ id, name: id, ...kind })),
    flags: [{ id: 'f', name: 'f', kind: 'yes-no', scope: 'game', initial: false }],
    ...more,
  } as unknown as GameProjectData
  const world = atOnce(readWorld({ project, maps }))
  if (!world) throw new Error('the game cannot be read')
  return atOnce(outOfReach(world))
}

const idsOf = (places: OutOfReach['shutIn']) => places.map(({ placementId }) => placementId).join()
const find = (...game: Parameters<typeof look>): string => idsOf(look(...game).shutIn)
const onWall = (...game: Parameters<typeof look>): string => idsOf(look(...game).onWall)

export default async () => {
  await describe('people, signs and chests nobody gets to', async () => {
    await it('finds somebody in a lake or a wall, who talks or sells', async () => {
      expect(find(['S....', '.~~~.', '.~P~.', '.~~~.'])).toBe('P22')
      expect(find(['S....', '.###.', '.#v#.', '.###.'], { gameSystems: { economy: { enabled: true } } })).toBe('V22')
      // The edge of the map is a wall.
      expect(find(['S.#P', '..##'])).toBe('P30')
    })

    await it('leaves alone whom one can speak to from some tile, and be it over a corner', async () => {
      expect(find(['S....', '.~~~.', '.~P~.', '.~~..'])).toBe('')
      expect(find(['S....', '.p...'])).toBe('')
    })

    await it('counts water as a way for a hero who swims', async () => {
      expect(find(['S....', '.~~~.', '.~P~.', '.~~~.'], { gameSystems: { swimming: { enabled: true } } })).toBe('')
    })

    await it('leaves alone who is spoken to over a counter, and who is behind a gate', async () => {
      expect(find(['####', '#P##', '#c##', 'S...'])).toBe('')
      expect(find(['####', '#P##', '#g##', 'S...'])).toBe('')
    })

    await it('leaves alone who sells over a table, and finds them behind three, beside it, or where a thing lies', async () => {
      const economy = { gameSystems: { economy: { enabled: true } } }
      for (const rows of [
        ['#V#', '#=#', 'S..'],
        ['#V#', '#=#', '#=#', 'S..'],
      ]) {
        expect(find(rows, economy)).toBe('')
      }
      expect(find(['#V#', '#=#', '#=#', '#=#', 'S..'], economy)).toBe('V10')
      expect(find(['#V##', '##=#', 'S...'], economy)).toBe('V10')
      expect(find(['#C#', '#=#', 'S..'])).toBe('C10')
    })

    await it('leaves alone who has nothing for the hero, unless a task asks for a talk with them', async () => {
      const rows = ['S....', '.###.', '.#N#.', '.###.']
      expect(find(rows)).toBe('')
      const tasks = [{ id: 't', title: 'T', doneWhen: { type: 'talked-to', entityId: 'N' } }]
      expect(find(rows, { tasks })).toBe('N22')
    })

    await it('finds a sign or a chest in a wall, and something to pick up', async () => {
      expect(find(['S....', '.###.', '.#C#.', '.###.'])).toBe('C22')
      expect(find(['S....', '.###.', '.#c#.', '.###.'])).toBe('C22')
      expect(find(['S....', '.~~~.', '.~K~.', '.~~~.'])).toBe('K22')
      // In the wall of a house one reads it from below.
      expect(find(['S....', '.###.', '.#c#.', '.....'])).toBe('')
    })

    await it('finds what the hero has to step on, and it lies on a wall or in water', async () => {
      expect(onWall(['S....', '.k...', '.....'])).toBe('K11')
      expect(onWall(['S....', '.t...'])).toBe('T11')
      const inWater = { id: 'wet', defId: 'K', layerId: 'l', tileX: 1, tileY: 1 }
      expect(onWall(['S....', '.~...'], {}, undefined, [inWater])).toBe('wet')
      expect(onWall(['S....', '.~...'], { gameSystems: { swimming: { enabled: true } } }, undefined, [inWater])).toBe(
        '',
      )
      // With walls all around, too, one row about it is enough.
      const [both, rows] = [
        ['S....', '.###.', '.#k#.', '.###.'],
        ['S....', '.K...'],
      ]
      expect([find(both), onWall(both)]).toStrictEqual(['K22', ''])
      expect(onWall(rows)).toBe('')
    })

    await it('leaves alone what is used from beside a wall, has nothing, is there at times, or lies under a gate', async () => {
      for (const letter of 'cpdoq') expect(`${letter}: ${onWall(['S....', `.${letter}...`])}`).toBe(`${letter}: `)
      const gate = { id: 'gate', defId: 'G', layerId: 'l', tileX: 1, tileY: 1 }
      expect(onWall(['S....', '.k...'], {}, undefined, [gate])).toBe('')
      // Beyond a wall, but the place itself is free, or one could use it from beside.
      expect(onWall(['S#..', '.#.K'])).toBe('')
      expect(onWall(['S#..', '.#.c'])).toBe('')
      // Nobody gets to the map.
      expect(onWall(['S.'], {}, ['...', '.k.'])).toBe('')
    })

    await it('leaves alone who goes about, and what has a row of its own or does not wait for the hero', async () => {
      for (const letter of 'WDAEG') {
        expect(`${letter}: ${find(['S....', '.###.', `.#${letter}#.`, '.###.'])}`).toBe(`${letter}: `)
      }
    })

    await it('leaves alone what is beyond the edge, which has a row of its own', async () => {
      const beyond = { id: 'far', defId: 'P', layerId: 'l', tileX: 9, tileY: 9 }
      expect(find(['S.'], {}, undefined, [beyond])).toBe('')
    })

    await it('says nothing of a map nobody gets to, which has a row of its own', async () => {
      expect(find(['S.'], {}, ['###', '#P#', '###'])).toBe('')
    })

    await it('is one hint that leads to each of them', async () => {
      const place = (placementId: string) => ({ mapId: 'lake', placementId, name: placementId })
      const rows = buildGameCheckup({
        playerActorId: 'h',
        startMapId: 'lake',
        maps: [{ id: 'lake', name: 'Lake' }],
        outOfReach: [place('Tom'), place('Eva')],
      })
      const link = (id: string) => ({ action: 'win.focus-placement', target: ['lake', id] })
      expect(rows.length).toBe(1)
      expect(rows[0]).toMatchObject({
        id: 'out-of-reach',
        fact: { kind: 'out-of-reach', name: 'Tom', mapName: 'Lake', others: 1 },
        severity: 'hint',
        link: link('Tom'),
      })
      expect(rows[0].places?.map((one) => one.link)).toStrictEqual([link('Tom'), link('Eva')])
    })
  })
}
