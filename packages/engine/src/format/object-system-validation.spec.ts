import { describe, expect, it } from '@gjsify/unit'

import type { EntityDefinition, GameProjectData, MapData, SpriteSetData } from '../types'
import { GameProjectFormat } from './GameProjectFormat'
import { MapFormat } from './MapFormat'
import { SpriteSetFormat } from './SpriteSetFormat'

function makeProject(overrides: Partial<GameProjectData> = {}): GameProjectData {
  return {
    version: '1.0.0',
    id: 'p',
    name: 'P',
    startup: { initialMapId: 'm', initialX: 0, initialY: 0, initialDirection: 'down' },
    maps: [{ id: 'm', name: 'M', path: './m.json', type: 'map' }],
    spriteSets: [{ id: 's', path: './s.json', type: 'spriteset', firstGid: 1 }],
    ...overrides,
  }
}

function makeMap(overrides: Partial<MapData> = {}): MapData {
  return {
    id: 'm',
    name: 'M',
    version: '1.0.0',
    tileWidth: 16,
    tileHeight: 16,
    columns: 4,
    rows: 4,
    layers: [{ id: 'l1', name: 'Layer 1', visible: true, sprites: [] }],
    spriteSets: [{ id: 's', path: '../spritesets/s.json', type: 'spriteset', firstGid: 1 }],
    ...overrides,
  }
}

function makeSpriteSet(overrides: Partial<SpriteSetData> = {}): SpriteSetData {
  return {
    version: '1.0.0',
    id: 's',
    name: 'S',
    image: { id: 'main', path: 's.png', type: 'image' },
    spriteWidth: 16,
    spriteHeight: 16,
    columns: 4,
    rows: 4,
    margin: 0,
    spacing: 0,
    sprites: [{ id: 0, col: 0, row: 0, name: 'Grass' }],
    ...overrides,
  }
}

export default async () => {
  await describe('GameProjectFormat — entityLibrary', async () => {
    await it('accepts a project without an entityLibrary (optional field)', async () => {
      expect(GameProjectFormat.validate(makeProject())).toBe(true)
    })

    await it('accepts a project with a valid entityLibrary', async () => {
      const project = makeProject({
        entityLibrary: [
          { id: 'apple', name: 'Apple', components: [{ type: 'item', itemId: 'apple' }] },
          {
            id: 'cave',
            name: 'Cave',
            components: [
              { type: 'trigger', on: 'walk-onto' },
              { type: 'teleport', targetMapId: 'm', targetTileX: 0, targetTileY: 0 },
            ],
          },
        ],
      })
      expect(GameProjectFormat.validate(project)).toBe(true)
    })

    await it('rejects a non-array entityLibrary', async () => {
      const project = makeProject({ entityLibrary: 'oops' as unknown as GameProjectData['entityLibrary'] })
      expect(() => GameProjectFormat.validate(project)).toThrow(/entityLibrary must be an array/)
    })

    await it('rejects structurally-malformed entries', async () => {
      const project = makeProject({
        entityLibrary: [{ id: 'broken', name: 'Bad' }] as unknown as GameProjectData['entityLibrary'],
      })
      expect(() => GameProjectFormat.validate(project)).toThrow(/Invalid entity definition at entityLibrary\[0\]/)
    })

    await it('rejects an unregistered component type loudly', async () => {
      const project = makeProject({
        entityLibrary: [{ id: 'weird', name: 'Weird', components: [{ type: 'fancy' }] }],
      })
      expect(() => GameProjectFormat.validate(project)).toThrow(/unregistered component type "fancy"/)
    })

    await it('opens and saves one of a newer maker as it is', async () => {
      const weird = { id: 'weird', name: 'Weird', components: [{ type: 'fancy', n: 1 }] }
      const states = [{ id: 's', components: [{ type: 'fancy', n: 2 }] }]
      for (const entry of [weird, { ...weird, components: [], states }]) {
        const text = GameProjectFormat.serialize(makeProject({ entityLibrary: [entry] }))
        expect(GameProjectFormat.open(text).entityLibrary).toStrictEqual([entry])
      }
    })

    await it('saves none that has another fault as well, or a type no maker has', async () => {
      const fancy = { type: 'fancy' }
      const wrong = { type: 'shop', stock: 'x' }
      for (const components of [[fancy, wrong], [wrong], [fancy, { type: 'constructor' }]]) {
        const project = makeProject({ entityLibrary: [{ id: 'weird', name: 'Weird', components }] })
        expect(() => GameProjectFormat.serialize(project)).toThrow(/Invalid entity definition at entityLibrary\[0\]/)
      }
    })

    await it('takes the word of who checked an entity already, and checks every other when it saves', async () => {
      const known = { id: 'known', name: 'Known', components: [{ type: 'shop', stock: 'x' }] }
      const other = { ...known, id: 'other' }
      const saved = (...entityLibrary: EntityDefinition[]) =>
        GameProjectFormat.serialize(makeProject({ entityLibrary }), new Map([[known, null]]))
      expect(JSON.parse(saved(known)).entityLibrary).toStrictEqual([known])
      expect(() => saved(known, other)).toThrow(/Invalid entity definition at entityLibrary\[1\] \("other"\)/)
      const refused = new Map([[known, 'no good']])
      expect(() => GameProjectFormat.serialize(makeProject({ entityLibrary: [known] }), refused)).toThrow(/no good/)
    })

    await it('rejects duplicate library ids', async () => {
      const project = makeProject({
        entityLibrary: [
          { id: 'x', name: 'A', components: [] },
          { id: 'x', name: 'B', components: [] },
        ],
      })
      expect(() => GameProjectFormat.validate(project)).toThrow(/Duplicate entity definition id "x"/)
    })

    await it('refuses every other list that is none, or has an entry that is unreadable or there twice', async () => {
      const entries = {
        credits: { id: 'x', role: 'art', name: 'Ada' },
        sounds: { id: 'x', name: 'Bell', path: './sounds/bell.ogg', kind: 'sfx' },
        flags: { id: 'x', name: 'Lit', kind: 'yes-no', initial: false, scope: 'game' },
        items: { id: 'x', name: 'Bell', kind: 'thing' },
        routines: { id: 'x', name: 'Scene', actions: [] },
        tasks: { id: 'x', title: 'Find the bell', steps: [], doneWhen: { type: 'flag-is', flag: 'x', equals: true } },
      }
      for (const [list, entry] of Object.entries(entries)) {
        const refusal = (value: unknown) => {
          try {
            GameProjectFormat.validate(makeProject({ [list]: value }))
          } catch (error) {
            return (error as Error).message
          }
          return null
        }
        const what = list.slice(0, -1)
        expect(refusal({})).toBe(`Game project ${list} must be an array`)
        expect(refusal([entry, null])).toContain(`Invalid ${what} at ${list}[1]: `)
        expect(refusal([entry, entry])).toBe(`Duplicate ${what} id "x" in ${list}`)
        expect(refusal([entry])).toBe(null)
      }
    })
  })

  await describe('MapFormat — objectPlacements', async () => {
    await it('accepts a map without placements (optional field)', async () => {
      expect(() => MapFormat.validate(makeMap())).not.toThrow()
    })

    await it('accepts placements referencing valid layers', async () => {
      const map = makeMap({
        objectPlacements: [
          { id: 'p1', layerId: 'l1', tileX: 1, tileY: 2, defId: 'apple' },
          {
            id: 'p2',
            layerId: 'l1',
            tileX: 3,
            tileY: 0,
            inline: { id: 'p2-def', name: 'Sign', components: [{ type: 'trigger', on: 'action-button' }] },
          },
        ],
      })
      expect(() => MapFormat.validate(map)).not.toThrow()
    })

    await it('rejects placements pointing at unknown layers (catches orphaned refs)', async () => {
      const map = makeMap({
        objectPlacements: [{ id: 'p1', layerId: 'ghost-layer', tileX: 0, tileY: 0, defId: 'apple' }],
      })
      expect(() => MapFormat.validate(map)).toThrow(/references unknown layer "ghost-layer"/)
    })

    await it('rejects duplicate placement ids within a map', async () => {
      const map = makeMap({
        objectPlacements: [
          { id: 'dup', layerId: 'l1', tileX: 0, tileY: 0, defId: 'apple' },
          { id: 'dup', layerId: 'l1', tileX: 1, tileY: 1, defId: 'apple' },
        ],
      })
      expect(() => MapFormat.validate(map)).toThrow(/Duplicate object placement id "dup"/)
    })

    await it('rejects placements that violate the defId / inline mutual exclusion', async () => {
      const map = makeMap({
        objectPlacements: [
          {
            id: 'p1',
            layerId: 'l1',
            tileX: 0,
            tileY: 0,
            defId: 'apple',
            inline: { id: 'inline-def', name: 'Apple', components: [] },
          },
        ],
      })
      expect(() => MapFormat.validate(map)).toThrow(/Invalid object placement/)
    })

    await it('rejects an inline definition with an unregistered component type', async () => {
      const map = makeMap({
        objectPlacements: [
          {
            id: 'p1',
            layerId: 'l1',
            tileX: 0,
            tileY: 0,
            inline: { id: 'bad', name: 'Bad', components: [{ type: 'bogus' }] },
          },
        ],
      })
      expect(() => MapFormat.validate(map)).toThrow(/inline definition is invalid/)
    })

    await it('warns (but does not throw) for a placement outside the map bounds', async () => {
      // 4×4 map (makeMap) — tileX 9 is off-map. A soft warning keeps the
      // map loadable/savable while surfacing the integrity issue.
      const map = makeMap({
        objectPlacements: [{ id: 'oob', layerId: 'l1', tileX: 9, tileY: 1, defId: 'apple' }],
      })
      const warnings: string[] = []
      const originalWarn = console.warn
      console.warn = (...args: unknown[]) => {
        warnings.push(args.map((a) => String(a)).join(' '))
      }
      try {
        expect(() => MapFormat.validate(map)).not.toThrow()
      } finally {
        console.warn = originalWarn
      }
      expect(warnings.some((w) => w.includes('oob') && w.includes('outside'))).toBe(true)
    })
  })

  await describe('MapFormat — layer plane + elevation', async () => {
    const captureWarnings = (fn: () => void): string[] => {
      const warnings: string[] = []
      const originalWarn = console.warn
      console.warn = (...args: unknown[]) => {
        warnings.push(args.map((a) => String(a)).join(' '))
      }
      try {
        fn()
      } finally {
        console.warn = originalWarn
      }
      return warnings
    }

    await it('accepts each of the three planes and a plane-less legacy layer', async () => {
      const map = makeMap({
        layers: [
          { id: 'g', name: 'G', visible: true, plane: 'ground' },
          { id: 'h', name: 'H', visible: true, plane: 'hero' },
          { id: 'o', name: 'O', visible: true, plane: 'overlay' },
          { id: 'legacy', name: 'L', visible: true },
        ],
      })
      expect(() => MapFormat.validate(map)).not.toThrow()
    })

    await it('rejects an unknown plane instead of silently rendering it as ground', async () => {
      const map = makeMap({
        layers: [{ id: 'roofs', name: 'Roofs', visible: true, plane: 'overlay ' as 'overlay' }],
      })
      expect(() => MapFormat.validate(map)).toThrow(/unknown plane/)
    })

    await it('accepts elevation 0 silently and warns for a storey above 0 (typed, not rendered yet)', async () => {
      const flat = makeMap({ layers: [{ id: 'g', name: 'G', visible: true, elevation: 0 }] })
      expect(captureWarnings(() => MapFormat.validate(flat))).toStrictEqual([])

      const deck = makeMap({ layers: [{ id: 'deck', name: 'Deck', visible: true, plane: 'ground', elevation: 1 }] })
      const warnings = captureWarnings(() => expect(() => MapFormat.validate(deck)).not.toThrow())
      expect(warnings.some((w) => w.includes('deck') && w.includes('Floor 1 is not rendered yet'))).toBe(true)
    })

    await it('rejects a negative or fractional elevation', async () => {
      const negative = makeMap({ layers: [{ id: 'g', name: 'G', visible: true, elevation: -1 }] })
      expect(() => MapFormat.validate(negative)).toThrow(/integer ≥ 0/)
      const fractional = makeMap({ layers: [{ id: 'g', name: 'G', visible: true, elevation: 0.5 }] })
      expect(() => MapFormat.validate(fractional)).toThrow(/integer ≥ 0/)
    })

    await it('warns (but does not throw) for the deleted properties.z convention', async () => {
      const map = makeMap({ layers: [{ id: 'decor', name: 'Decor', visible: true, properties: { z: 7 } }] })
      const warnings = captureWarnings(() => expect(() => MapFormat.validate(map)).not.toThrow())
      expect(warnings.some((w) => w.includes('decor') && w.includes('properties.z'))).toBe(true)
    })
  })

  await describe('SpriteSetFormat — worldHeight', async () => {
    await it('is a height, or absent', async () => {
      expect(SpriteSetFormat.validate({ ...makeSpriteSet(), worldHeight: 24 })).toBe(true)
      for (const worldHeight of [0, -3, Number.NaN, '24' as unknown as number]) {
        expect(() => SpriteSetFormat.validate({ ...makeSpriteSet(), worldHeight })).toThrow()
      }
    })
  })

  await describe('SpriteSetFormat — pieces', async () => {
    await it('takes blocks of whole cells, and nothing else', async () => {
      const piece = { col: 0, row: 3, columns: 1, rows: 2 }
      expect(SpriteSetFormat.validate({ ...makeSpriteSet(), pieces: [piece] })).toBe(true)
      for (const wrong of [
        { ...piece, rows: 0 },
        { ...piece, col: -1 },
        { ...piece, columns: 1.5 },
        { ...piece, rows: 1e9 },
        { col: 0 },
        null,
      ])
        expect(() => SpriteSetFormat.validate({ ...makeSpriteSet(), pieces: [wrong] as never })).toThrow()
      expect(() => SpriteSetFormat.validate({ ...makeSpriteSet(), pieces: {} as never })).toThrow()
    })
  })

  await describe('SpriteSetFormat — tileProperties', async () => {
    await it('accepts a sprite-set without tile properties', async () => {
      expect(SpriteSetFormat.validate(makeSpriteSet())).toBe(true)
    })

    await it('accepts sprites with tile properties', async () => {
      const set = makeSpriteSet({
        sprites: [
          {
            id: 0,
            col: 0,
            row: 0,
            name: 'Water',
            tileProperties: { walkable: false, surface: 'water', footstepSound: 'splash' },
          },
        ],
      })
      expect(SpriteSetFormat.validate(set)).toBe(true)
    })

    await it('rejects malformed tileProperties shapes', async () => {
      const set = makeSpriteSet({
        sprites: [
          {
            id: 0,
            col: 0,
            row: 0,
            tileProperties: { walkable: 'maybe' as unknown as boolean },
          },
        ],
      })
      expect(() => SpriteSetFormat.validate(set)).toThrow(/Invalid tileProperties on sprite at index 0/)
    })
  })
}
