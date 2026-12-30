import { describe, expect, it } from '@gjsify/unit'
import type { SpriteSetData } from '../types/data/SpriteSetData.ts'
import type { GameProjectData, MapData } from '../types/data/index.ts'
import { gameMark, mapMark } from './marks.ts'

type Json = Record<string, unknown>

/** The same with every object written the other way round. */
function turned(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(turned)
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value)
      .reverse()
      .map(([key, one]) => [key, turned(one)]),
  )
}

const project = (over: Json = {}) =>
  ({
    id: 'p',
    name: 'P',
    maps: [
      { id: 'a', name: 'A', path: 'maps/a.json' },
      { id: 'b', name: 'B', path: 'maps/b.json' },
    ],
    entityLibrary: [
      { id: 'x', components: [{ type: 'actions', actions: [{ id: '1', text: 'one\ntwo' }, { id: '2' }] }] },
    ],
    ...over,
  }) as unknown as GameProjectData

const map = (over: Json = {}) =>
  ({
    id: 'a',
    columns: 2,
    rows: 1,
    layers: [
      {
        id: 'ground',
        sprites: [
          { x: 0, y: 0, spriteId: 1 },
          { x: 0, y: 0, spriteId: 2 },
          { x: 1, y: 0, spriteId: 1 },
        ],
      },
      { id: 'top', sprites: [] },
    ],
    objectPlacements: [
      { id: 't1', tileX: 0, tileY: 0 },
      { id: 't2', tileX: 1, tileY: 0 },
    ],
    ...over,
  }) as unknown as MapData
const sheet = (over: Json = {}) => ({ id: 's', sprites: [{ id: 0 }, { id: 1 }], ...over }) as unknown as SpriteSetData

export default async () => {
  await describe('the sign of a game', async () => {
    await it('is the same in whatever order it was written, and whatever ends its lines', async () => {
      const plain = project()
      expect(gameMark(turned(plain) as GameProjectData)).toBe(gameMark(plain))
      expect(gameMark(project({ maps: [...plain.maps].reverse() }))).toBe(gameMark(plain))
      const windows = JSON.parse(JSON.stringify(plain).replaceAll('\\n', '\\r\\n')) as GameProjectData
      expect(gameMark(windows)).toBe(gameMark(plain))
    })

    await it('is the same where another app leaves out what is empty, or writes it', async () => {
      const plain = project()
      expect(gameMark(project({ items: [], notes: null, startup: {}, editorData: { zoom: 3 } }))).toBe(gameMark(plain))
      expect(mapMark(map({ zones: [], editorData: { a: 1 } }), [])).toBe(mapMark(map(), []))
    })

    await it('is another one for another game', async () => {
      const plain = project()
      const others = [
        project({ id: 'q' }),
        project({ maps: plain.maps.slice(1) }),
        // Two steps of a list the other way round do something else.
        project({
          entityLibrary: [{ id: 'x', components: [{ type: 'actions', actions: [{ id: '2' }, { id: '1' }] }] }],
        }),
        project({ entityLibrary: [] }),
      ].map(gameMark)
      expect(new Set([gameMark(plain), ...others]).size).toBe(5)
    })

    await it('is another one for another map: a thing moved, a tile, the order of what lies on each other, the sheet', async () => {
      const [first, second, third] = [1, 2, 1].map((spriteId, i) => ({ x: i === 2 ? 1 : 0, y: 0, spriteId }))
      const ground = (sprites: unknown[]) =>
        map({
          layers: [
            { id: 'ground', sprites },
            { id: 'top', sprites: [] },
          ],
        })
      const plain = mapMark(map(), [sheet()])
      // Where the tiles stand in the file says nothing.
      expect(mapMark(ground([third, first, second]), [sheet()])).toBe(plain)
      const others = [
        mapMark(ground([second, first, third]), [sheet()]),
        mapMark(ground([first, second]), [sheet()]),
        mapMark(
          map({
            layers: [
              { id: 'top', sprites: [] },
              { id: 'ground', sprites: [first, second, third] },
            ],
          }),
          [sheet()],
        ),
        mapMark(
          map({
            objectPlacements: [
              { id: 't1', tileX: 1, tileY: 0 },
              { id: 't2', tileX: 0, tileY: 0 },
            ],
          }),
          [sheet()],
        ),
        mapMark(map(), [sheet({ sprites: [{ id: 0, tileProperties: { walkable: false } }, { id: 1 }] })]),
        mapMark(map(), [undefined]),
      ]
      expect(new Set([plain, ...others]).size).toBe(7)
    })
  })
}
