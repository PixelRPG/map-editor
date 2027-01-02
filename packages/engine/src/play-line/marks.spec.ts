import { describe, expect, it } from '@gjsify/unit'
import type { SpriteSetData } from '../types/data/SpriteSetData.ts'
import type { GameProjectData, MapData } from '../types/data/index.ts'
import { fileMark, gameMark, mapMark, sheetMark } from './marks.ts'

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
      expect(mapMark(map({ zones: [], editorData: { a: 1 } }))).toBe(mapMark(map()))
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

    await it('is another one for another map: a thing moved, a tile, the order of what lies on each other', async () => {
      const [first, second, third] = [1, 2, 1].map((spriteId, i) => ({ x: i === 2 ? 1 : 0, y: 0, spriteId }))
      const ground = (sprites: unknown[]) =>
        map({
          layers: [
            { id: 'ground', sprites },
            { id: 'top', sprites: [] },
          ],
        })
      const plain = mapMark(map())
      // Where the tiles stand in the file says nothing.
      expect(mapMark(ground([third, first, second]))).toBe(plain)
      const others = [
        ground([second, first, third]),
        ground([first, second]),
        map({
          layers: [
            { id: 'top', sprites: [] },
            { id: 'ground', sprites: [first, second, third] },
          ],
        }),
        map({
          objectPlacements: [
            { id: 't1', tileX: 1, tileY: 0 },
            { id: 't2', tileX: 0, tileY: 0 },
          ],
        }),
      ].map(mapMark)
      expect(new Set([plain, ...others]).size).toBe(5)
    })

    await it('is another one for a sheet with other walls, and the same wherever its picture lies', async () => {
      const walls = sheet({ sprites: [{ id: 0, tileProperties: { walkable: false } }, { id: 1 }] })
      expect(sheetMark(walls)).not.toBe(sheetMark(sheet()))
      const [here, there] = ['a.png', 'data:image/png;base64,AAAA'].map((path) => sheet({ image: { id: 'i', path } }))
      expect(sheetMark(here)).toBe(sheetMark(there))
    })
    await it('is another one for a file with one bit changed, two words swapped or one byte more', async () => {
      const bytes = Uint8Array.from({ length: 103 }, (_, i) => (i * 7) % 251)
      const changed = [0, 50, 102].map((at) => bytes.map((byte, i) => (i === at ? byte ^ 1 : byte)))
      const swapped = Uint8Array.from([...bytes.slice(4, 8), ...bytes.slice(0, 4), ...bytes.slice(8)])
      const marks = [bytes, ...changed, swapped, Uint8Array.from([...bytes, 0])].map(fileMark)
      expect(new Set(marks).size).toBe(6)
      expect(fileMark(bytes.slice())).toBe(marks[0])
    })
  })
}
