import { describe, expect, it } from '@gjsify/unit'
import type { ComponentData, Condition, EntityDefinition, GameProjectData, MapResource } from '@pixelrpg/engine'

import { atOnce } from './can-be-finished.ts'
import { gatesThatMatter, heldGates } from './held-gates.ts'
import { readWorld } from './reach-world.ts'

const WALL = 1
const sheet = { data: { sprites: [{ id: WALL, solid: true }] } }

type Kind = Pick<EntityDefinition, 'components' | 'states'>
type Step = Record<string, unknown>
const on = (mode: string, more: object = {}): ComponentData => ({ type: 'trigger', on: mode, ...more })
const does = (...actions: Step[]) =>
  ({ type: 'actions', actions: actions.map((action, i) => ({ id: `s${i}`, ...action })) }) as ComponentData
const sets = (flag: string, value = true): Step => ({ type: 'set-flag', flag, value })
const ifOther = (step: Step): Step => ({
  type: 'if',
  condition: { flag: 'other' },
  // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
  then: [step],
})
const body: ComponentData = { type: 'collision' }
const gate = (when: Condition, ...more: ComponentData[]): Kind => ({
  components: [body, ...more],
  states: [{ id: 'open', when, components: [{ type: 'collision', blocking: false }] }],
})
/** Down for as long as somebody stands on it. */
const plate = (flag: string): Kind[] => [
  { components: [on('walk-onto'), does(sets(flag))] },
  { components: [on('walk-off'), does(sets(flag, false))] },
]

/** What a letter on a map stands for; several things stand on one tile. */
const THINGS: Record<string, Kind[]> = {
  S: [{ components: [{ type: 'spawn-point' }] }],
  P: plate('down'),
  G: [gate({ flag: 'down' })],
}

/** The gates one hero alone never gets through, as `gate by plate, how many it takes`. */
function held(rows: string[], things: Record<string, Kind[]> = {}, more: Partial<GameProjectData> = {}): string[] {
  const kinds = { ...THINGS, ...things }
  const entityLibrary = Object.entries(kinds).flatMap(([letter, all]) =>
    all.map((kind, i) => ({ id: `${letter}${i}`, name: letter, ...kind })),
  )
  const cells = rows.flatMap((row, y) => [...row].map((letter, x) => ({ letter, x, y })))
  const sprites = cells.flatMap(({ letter, x, y }) =>
    letter === '#' ? [{ x, y, spriteSetId: 's', spriteId: WALL }] : [],
  )
  const objectPlacements = cells.flatMap(({ letter, x, y }) =>
    (kinds[letter] ?? []).map((_kind, i) => ({ id: `${letter}${i}`, defId: `${letter}${i}`, tileX: x, tileY: y })),
  )
  const layers = [{ id: 'l', visible: true, sprites }]
  const map = {
    mapData: { id: 'one', columns: rows[0].length, rows: rows.length, layers, objectPlacements },
    tileMaps: () => [],
    getTileMapForLayer: () => undefined,
    getSpriteSetResource: () => sheet,
  } as unknown as MapResource
  const project = {
    startup: { initialMapId: 'one' },
    maps: [{ id: 'one' }],
    entityLibrary,
    flags: ['down', 'other'].map((id) => ({ id, name: id, kind: 'yes-no', scope: 'game', initial: false })),
    ...more,
  } as unknown as GameProjectData
  const world = atOnce(readWorld({ project, maps: [map] }))
  if (!world) throw new Error('the game cannot be read')
  return atOnce(gatesThatMatter(world, heldGates(world))).map(
    ({ gate, plate, needs }) => `${gate.place.placementId} by ${plate.place.placementId}, ${needs}`,
  )
}

const FAR = ['SP..#..', '....G..', '....#..']
const HELD = ['G0 by P0, 2']

export default async () => {
  await describe('a gate that is open only while somebody stands on a plate', async () => {
    await it('is told when the plate is not beside it', async () => {
      expect(held(FAR)).toStrictEqual(HELD)
    })

    await it('is none when one steps from the plate right into it', async () => {
      expect(held(['S...#..', '...PG..', '....#..'])).toStrictEqual([])
      expect(held(['S..P#..', '....G..', '....#..'])).toStrictEqual([])
    })

    await it('is none with another way round it, or with nothing behind it', async () => {
      expect(held(['SP..#..', '....G..', '.......'])).toStrictEqual([])
      expect(held(['SP..###', '....G##', '....###'])).toStrictEqual([])
    })

    await it('is none when something else opens it, or lets the plate stay down', async () => {
      const others: Kind[] = [
        { components: [on('action-button'), does(sets('down'))] },
        { components: [on('walk-onto'), does(sets('down'))] },
        { components: [on('action-button'), does(ifOther(sets('down')))] },
      ]
      for (const other of others) expect(held(['SP.X#..', '....G..', '....#..'], { X: [other] })).toStrictEqual([])
      const routines = [{ id: 'r', name: 'r', actions: [{ id: 'a', ...sets('down') }] }]
      expect(held(FAR, {}, { routines } as unknown as GameProjectData)).toStrictEqual([])
      const items = [{ id: 'horn', name: 'Horn', kind: 'thing', use: { actions: [{ id: 'a', ...sets('down') }] } }]
      expect(held(FAR, {}, { items } as unknown as GameProjectData)).toStrictEqual([])
    })

    await it('is none when a step takes the gate away', async () => {
      const away = does({ type: 'go-away', target: 'placement', targetPlacementId: 'G0' })
      expect(
        held(['SP.X#..', '....G..', '....#..'], { X: [{ components: [on('action-button'), away] }] }),
      ).toStrictEqual([])
    })

    await it('is none when the plate comes up late, only once or only at times', async () => {
      const down = plate('down')[0]
      const ups: Kind[] = [
        { components: [on('walk-off'), does({ type: 'wait', ms: 3000 }, sets('down', false))] },
        { components: [on('walk-off', { once: true }), does(sets('down', false))] },
        { components: [on('walk-off'), does(sets('down', false)), { type: 'presence', when: { flag: 'other' } }] },
        { components: [on('walk-off'), does(sets('down', false), sets('down'))] },
      ]
      for (const up of ups) expect(held(FAR, { P: [down, up] })).toStrictEqual([])
      expect(held(FAR, { P: [down] })).toStrictEqual([])
    })

    await it('is none when the plate itself leads somebody away', async () => {
      const leads = does(sets('down'), { type: 'move-route', target: 'player', throughWalls: true, steps: [] })
      expect(held(FAR, { P: [{ components: [on('walk-onto'), leads] }, plate('down')[1]] })).toStrictEqual([])
    })

    await it('is none where somebody else who walks could stand in it and keep it open', async () => {
      const rows = ['SP.X#..', '....G..', '....#..']
      const does1 = (step: Step): Kind[] => [{ components: [on('action-button'), does(step)] }]
      const walks = { type: 'move-route', target: 'placement', targetPlacementId: 'X0', steps: [] }
      const walkers: Kind[][] = [
        [{ components: [{ type: 'npc-route', behavior: 'wander' }] }],
        does1({ type: 'friend-join', target: 'self' }),
        does1(walks),
        does1(ifOther(walks)),
      ]
      for (const walker of walkers) expect(held(rows, { X: walker })).toStrictEqual([])
      const routines = [{ id: 'r', name: 'r', actions: [{ id: 'a', ...walks }] }]
      expect(held(FAR, {}, { routines } as unknown as GameProjectData)).toStrictEqual([])
      const enemies = { 'combat-action': { enabled: true } }
      for (const type of ['hostile', 'hurtbox']) {
        const fights = { X: [{ components: [{ type }] }] }
        expect(held(rows, fights, { gameSystems: enemies } as unknown as GameProjectData)).toStrictEqual([])
      }
      expect(held(rows, { X: [{ components: [{ type: 'npc-route', behavior: 'still' }] }] })).toStrictEqual(HELD)
    })

    await it('is none when its condition can hold without the plate', async () => {
      const any: Condition = { type: 'any', of: [{ flag: 'down' }, { flag: 'other' }] }
      // Nothing sets the other one here, but that is for another row to say.
      expect(held(FAR, { G: [gate(any)] })).toStrictEqual([])
      expect(held(FAR, { G: [gate({ flag: 'down', equals: false })] })).toStrictEqual([])
    })

    await it('says how many it takes when two plates have to be down at once', async () => {
      const both: Condition = { type: 'all', of: [{ flag: 'down' }, { flag: 'other' }] }
      const two = { G: [gate(both)], Q: plate('other') }
      expect(held(['SP..#..', '....G..', 'Q...#..'], two)).toStrictEqual(['G0 by P0, 3'])
      const one = [{ components: [on('walk-onto'), does(sets('down'), sets('other'))] }]
      const up = [{ components: [on('walk-off'), does(sets('down', false), sets('other', false))] }]
      expect(held(FAR, { G: [gate(both)], P: [...one, ...up] })).toStrictEqual(HELD)
    })
  })
}
