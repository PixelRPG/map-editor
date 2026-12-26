import { describe, expect, it } from '@gjsify/unit'
import { CollisionPreset, REQUIRED_ROLES, type SpriteSetData, type SpriteSetReference } from '@pixelrpg/engine'

import {
  buildImportedSpriteSetData,
  orderSpriteSetReferences,
  withImagePath,
  writeTileBridge,
  writeTileCollision,
  writeTileSurface,
} from './project-store-sprite-sets.ts'

const ref = (id: string, firstGid: number): SpriteSetReference => ({
  id,
  path: `./spritesets/${id}.json`,
  type: 'spriteset',
  firstGid,
})

const spriteSet = (overrides: Partial<SpriteSetData> = {}): SpriteSetData =>
  ({
    version: '1.0.0',
    id: 'source',
    name: 'Source',
    image: { id: 'main', type: 'image', path: 'whatever/the-user-picked.png' },
    spriteWidth: 16,
    spriteHeight: 16,
    columns: 2,
    rows: 1,
    sprites: [
      { id: 0, col: 0, row: 0 },
      { id: 1, col: 1, row: 0 },
    ],
    ...overrides,
  }) as unknown as SpriteSetData

export default async () => {
  await describe('orderSpriteSetReferences', async () => {
    await it('reports null when the order is already current', async () => {
      const refs = [ref('a', 1), ref('b', 2)]
      expect(orderSpriteSetReferences(refs, ['a', 'b'])).toBeNull()
    })

    await it('reorders to the given ids', async () => {
      const refs = [ref('a', 1), ref('b', 2), ref('c', 3)]
      expect(orderSpriteSetReferences(refs, ['c', 'a', 'b'])?.map((r) => r.id)).toStrictEqual(['c', 'a', 'b'])
    })

    await it('keeps unlisted references in their relative order at the end', async () => {
      const refs = [ref('a', 1), ref('b', 2), ref('c', 3)]
      expect(orderSpriteSetReferences(refs, ['c'])?.map((r) => r.id)).toStrictEqual(['c', 'a', 'b'])
    })
  })

  await describe('withImagePath', async () => {
    await it('repoints the image without dropping its other fields', async () => {
      const out = withImagePath(spriteSet(), 'hero.png')
      expect(out.image?.path).toBe('hero.png')
      expect(out.image?.id).toBe('main')
      expect(out.image?.type).toBe('image')
    })

    await it('synthesises an image reference when the source carries none', async () => {
      const out = withImagePath(spriteSet({ image: undefined }), 'hero.png')
      expect(out.image?.id).toBe('main')
      expect(out.image?.path).toBe('hero.png')
    })
  })

  await describe('buildImportedSpriteSetData', async () => {
    await it('adopts the project id, pins the image and defaults to a tileset', async () => {
      const out = buildImportedSpriteSetData(spriteSet(), 'hero-2', 'hero-2.png')
      expect(out.id).toBe('hero-2')
      expect(out.image?.path).toBe('hero-2.png')
      expect(out.kind).toBe('tileset')
      expect(out.characterAnimations).toBeUndefined()
    })

    await it('seeds every required role on a character sheet', async () => {
      const out = buildImportedSpriteSetData(spriteSet({ kind: 'character' }), 'hero', 'hero.png')
      expect(out.characterAnimations).toHaveLength(REQUIRED_ROLES.length)
      expect(out.characterAnimations?.map((a) => a.id)).toStrictEqual([...REQUIRED_ROLES])
      expect(out.characterAnimations?.[0]?.frames).toHaveLength(1)
    })

    await it('keeps animations the source already carried', async () => {
      const existing = [{ id: 'idle-down', frames: [{ spriteId: 7, duration: 120 }] }]
      const out = buildImportedSpriteSetData(
        spriteSet({ kind: 'character', characterAnimations: existing as never }),
        'hero',
        'hero.png',
      )
      expect(out.characterAnimations).toHaveLength(1)
      expect(out.characterAnimations?.[0]?.frames[0]?.spriteId).toBe(7)
    })

    await it('leaves the source descriptor untouched', async () => {
      const source = spriteSet()
      buildImportedSpriteSetData(source, 'hero', 'hero.png')
      expect(source.id).toBe('source')
      expect(source.image?.path).toBe('whatever/the-user-picked.png')
    })
  })

  await describe('writeTileSurface', async () => {
    await it('sets a surface, preserving sibling tile properties', async () => {
      const def = { id: 0, col: 0, row: 0, tileProperties: { walkable: true } } as SpriteSetData['sprites'][number]
      writeTileSurface(def, 'grass')
      expect(def.tileProperties?.surface).toBe('grass')
      expect(def.tileProperties?.walkable).toBe(true)
    })

    await it('drops tileProperties entirely once the surface was its only key', async () => {
      const def = { id: 0, col: 0, row: 0 } as SpriteSetData['sprites'][number]
      writeTileSurface(def, 'stone')
      writeTileSurface(def, null)
      expect(def.tileProperties).toBeUndefined()
    })

    await it('clears only the surface when other tile properties remain', async () => {
      const def = {
        id: 0,
        col: 0,
        row: 0,
        tileProperties: { surface: 'stone', walkable: false },
      } as SpriteSetData['sprites'][number]
      writeTileSurface(def, null)
      expect(def.tileProperties?.surface).toBeUndefined()
      expect(def.tileProperties?.walkable).toBe(false)
    })

    await it('is a no-op when clearing a sprite that never had a surface', async () => {
      const def = { id: 0, col: 0, row: 0, tileProperties: { walkable: true } } as SpriteSetData['sprites'][number]
      writeTileSurface(def, null)
      expect(def.tileProperties?.walkable).toBe(true)
    })
  })

  await describe('writeTileCollision', async () => {
    const tile = (fields: Partial<SpriteSetData['sprites'][number]> = {}) =>
      ({ id: 0, col: 0, row: 0, ...fields }) as SpriteSetData['sprites'][number]

    await it('writes a half-tile shape sized from the sheet grid', async () => {
      const def = tile()
      writeTileCollision(def, CollisionPreset.HalfBottom, 32, 32)
      expect(def.solid).toBe(true)
      expect(def.colliders?.length).toBe(1)
      expect(def.colliders?.[0]).toStrictEqual({
        type: 'rectangle',
        width: 32,
        height: 16,
        offset: { x: 0, y: 16 },
      })
    })

    await it('drops the shapes again when the tile becomes a whole-tile wall', async () => {
      const def = tile()
      writeTileCollision(def, CollisionPreset.CornerTopLeft, 16, 16)
      writeTileCollision(def, CollisionPreset.Wall, 16, 16)
      expect(def.solid).toBe(true)
      expect(def.colliders).toBeUndefined()
    })

    await it('drops the shapes and the wall flag for Free', async () => {
      const def = tile()
      writeTileCollision(def, CollisionPreset.HalfLeft, 16, 16)
      writeTileCollision(def, CollisionPreset.Free, 16, 16)
      expect(def.solid).toBe(false)
      expect(def.colliders).toBeUndefined()
    })

    await it('leaves a custom shape untouched', async () => {
      const shapes = [{ type: 'circle', radius: 4 }] as SpriteSetData['sprites'][number]['colliders']
      const def = tile({ solid: true, colliders: shapes })
      writeTileCollision(def, CollisionPreset.Custom, 16, 16)
      expect(def.colliders).toBe(shapes)
      expect(def.solid).toBe(true)
    })

    await it('makes a whole wall a bridge one can walk on, and keeps railings', async () => {
      const water = tile({ solid: true, tileProperties: { surface: 'water', swimmable: true, walkable: false } })
      writeTileBridge(water, true)
      expect(water.solid).toBe(false)
      expect(water.tileProperties).toStrictEqual({ surface: 'water', carries: true })

      const railing = tile()
      writeTileCollision(railing, CollisionPreset.HalfTop, 16, 16)
      writeTileBridge(railing, true)
      expect(railing.solid).toBe(true)
      expect(railing.colliders?.length).toBe(1)
      writeTileBridge(railing, false)
      expect(railing.tileProperties).toBeUndefined()
    })

    await it('a wall is no bridge any more, a half one still is', async () => {
      const def = tile()
      writeTileBridge(def, true)
      writeTileCollision(def, CollisionPreset.HalfLeft, 16, 16)
      expect(def.tileProperties?.carries).toBe(true)
      writeTileCollision(def, CollisionPreset.Wall, 16, 16)
      expect(def.tileProperties).toBeUndefined()
    })
  })
}
