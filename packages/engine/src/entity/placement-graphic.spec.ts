import { describe, expect, it } from '@gjsify/unit'
import {
  Actor,
  Animation,
  GraphicsGroup,
  type GraphicsGrouping,
  type ImageSource,
  Polygon,
  Rectangle,
  Sprite,
} from 'excalibur'
import type { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import type { ComponentData, EntityDefinition } from '../types/data/index.ts'
import { figureAnchorY } from '../services/actor-tile.ts'
import { type MovingSprite, movingSprite } from '../services/moving-sprite.ts'
import {
  applyPlacementGraphic,
  buildPlacementGraphic,
  fitContainScale,
  frameInset,
  markerColorFor,
} from './placement-graphic.ts'
import { buildVisualGraphic } from './visual-graphic.ts'

const fakeMapResource = {
  mapData: { tileWidth: 16, tileHeight: 16, layers: [] },
  getSpriteSetResource: () => undefined,
} as unknown as MapResource

/** Minimal Sprite stand-in: just the surface buildVisualGraphic touches. */
const fakeSprite = (width = 16, height = 32): Sprite => {
  const sprite = { width, height, clone: () => fakeSprite(width, height) }
  return sprite as unknown as Sprite
}

/**
 * A character appearance sheet the way C5 ships it: roles live in the
 * sheet-owned `characterAnimations`, the engine-level `animations`
 * lookup stays empty (verified: the starter hero has
 * `animations: []`).
 */
const fakeCharacterSheet = {
  sprites: { 0: fakeSprite(), 1: fakeSprite() },
  animations: {},
  data: {
    characterAnimations: [
      {
        id: 'idle-down',
        frames: [
          { spriteId: 0, duration: 200 },
          { spriteId: 1, duration: 200 },
        ],
      },
    ],
  },
} as unknown as SpriteSetResource

const characterMapResource = {
  mapData: { tileWidth: 16, tileHeight: 16, layers: [] },
  getSpriteSetResource: (id: string) => (id === 'people-child' ? fakeCharacterSheet : undefined),
} as unknown as MapResource

/** A map whose every sheet has one real picture of this size. */
const mapWithPicture = (width: number, height: number, data: object = {}) => {
  const sheet = { sprites: { 0: new Rectangle({ width, height }) }, animations: {}, data }
  return { ...characterMapResource, getSpriteSetResource: () => sheet } as unknown as MapResource
}

/** Unwrap a GraphicsGrouping | Graphic member to its Graphic. */
const memberGraphic = (group: GraphicsGroup, index: number) => {
  const member = group.members[index]
  return member && 'graphic' in member ? member.graphic : member
}

export default async () => {
  await describe('fitContainScale', async () => {
    await it('scales down to fit, preserving aspect', async () => {
      // 32×48 NPC cell into a 14×14 box → bound by height.
      expect(fitContainScale(32, 48, 14, 14)).toBe(14 / 48)
    })

    await it('scales up small content to cell size', async () => {
      expect(fitContainScale(4, 4, 14, 14)).toBe(3.5)
    })

    await it('returns 1 for degenerate inputs', async () => {
      expect(fitContainScale(0, 16, 14, 14)).toBe(1)
      expect(fitContainScale(16, 16, 0, 14)).toBe(1)
    })
  })

  await describe('frameInset', async () => {
    await it('is 1px on 16px tiles and grows with tile size', async () => {
      expect(frameInset(16, 16)).toBe(1)
      expect(frameInset(32, 32)).toBe(2)
      expect(frameInset(8, 8)).toBe(1)
    })
  })

  await describe('markerColorFor', async () => {
    await it('falls back for components without a marker colour', async () => {
      expect(markerColorFor([{ type: 'collision' }])).toBe('#ff9966')
      expect(markerColorFor([])).toBe('#ff9966')
    })

    await it('resolves by priority — teleport wins over trigger', async () => {
      const both = markerColorFor([
        { type: 'trigger', on: 'walk-onto' },
        { type: 'teleport', targetMapId: 'm', targetTileX: 0, targetTileY: 0 },
      ])
      expect(both).toBe(markerColorFor([{ type: 'teleport', targetMapId: 'm', targetTileX: 0, targetTileY: 0 }]))
    })
  })

  await describe('buildVisualGraphic', async () => {
    await it('resolves a character appearance via the sheet-owned characterAnimations', async () => {
      // A placed Cast NPC's visual component (characterToEntity output).
      const visual: ComponentData = {
        type: 'visual',
        spriteSetId: 'people-child',
        spriteId: 0,
        animationId: 'idle-down',
      }
      const graphic = buildVisualGraphic(visual, characterMapResource)
      expect(graphic instanceof Animation).toBe(true)
      expect((graphic as Animation).frames.length).toBe(2)
    })

    await it('falls back to the static sprite for an unknown animation id', async () => {
      const visual: ComponentData = { type: 'visual', spriteSetId: 'people-child', spriteId: 0, animationId: 'ghost' }
      const graphic = buildVisualGraphic(visual, characterMapResource)
      expect(graphic !== null).toBe(true)
      expect(graphic instanceof Animation).toBe(false)
      expect(graphic?.height).toBe(32)
    })

    await it('returns null when the sprite set is missing', async () => {
      const visual: ComponentData = { type: 'visual', spriteSetId: 'ghost-set', spriteId: 0 }
      expect(buildVisualGraphic(visual, characterMapResource)).toBe(null)
    })
  })

  await describe('buildPlacementGraphic', async () => {
    // Raster graphics (Rectangle / Polygon) need a DOM canvas — present
    // under GJS / the browser, absent on a bare Node run (same gate as
    // spawn-placement.spec.ts).
    const domAvailable = typeof document !== 'undefined'

    await it('builds a tile-sized framed group with a type marker for a sprite-less def', async () => {
      if (!domAvailable) return
      const def: EntityDefinition = { id: 'w', name: 'Wall', components: [{ type: 'collision' }] }
      const group = buildPlacementGraphic(def, fakeMapResource, 16, 16)
      expect(group instanceof GraphicsGroup).toBe(true)
      expect(group.members.length).toBe(2)
      expect(memberGraphic(group, 0) instanceof Rectangle).toBe(true)
      expect(memberGraphic(group, 1) instanceof Polygon).toBe(true)
      expect(group.width).toBe(16)
      expect(group.height).toBe(16)
    })

    await it('shows a flag where the hero begins, and only there', async () => {
      if (!domAvailable) return
      const members = (spawnId?: string) =>
        buildPlacementGraphic(
          { id: 's', name: 'S', components: [{ type: 'spawn-point', ...(spawnId && { spawnId }) }] },
          fakeMapResource,
          16,
          16,
        ).members.length
      // The frame, then a pole with its cloth or one diamond.
      expect([members(), members('player'), members('shopkeeper')]).toStrictEqual([3, 3, 2])
    })

    await it('falls back to the marker when the visual sprite set is missing', async () => {
      if (!domAvailable) return
      const def: EntityDefinition = {
        id: 'npc',
        name: 'Npc',
        components: [{ type: 'visual', spriteSetId: 'ghost-set', spriteId: 0 }],
      }
      const group = buildPlacementGraphic(def, fakeMapResource, 16, 16)
      expect(group.members.length).toBe(2)
      expect(memberGraphic(group, 1) instanceof Polygon).toBe(true)
    })

    await it('renders a placed Cast NPC with its appearance animation, not the marker', async () => {
      if (!domAvailable) return
      // characterToEntity output for a Cast character — the C6 "Cast NPCs
      // placeable" path. Must resolve the sheet's idle-down animation
      // instead of the diamond fallback.
      const def: EntityDefinition = {
        id: 'hero',
        name: 'Hero',
        components: [
          { type: 'visual', spriteSetId: 'people-child', spriteId: 0, animationId: 'idle-down' },
          { type: 'movement', tilesPerSec: 4 },
        ],
        editorData: { template: 'character' },
      }
      const group = buildPlacementGraphic(def, characterMapResource, 16, 16)
      expect(group.members.length).toBe(2)
      const content = memberGraphic(group, 1)
      expect(content instanceof Animation).toBe(true)
      expect(content instanceof Polygon).toBe(false)
    })

    await it('shows somebody taller than a tile as large as in the game, on the tile where they stand', async () => {
      if (!domAvailable) return
      const drawn = (data: object) => {
        const visual = { type: 'visual', spriteSetId: 'king', spriteId: 0 }
        const def: EntityDefinition = { id: 'king', name: 'King', components: [visual] }
        const actor = new Actor()
        applyPlacementGraphic(actor, def, mapWithPicture(16, 32, data))
        const group = actor.graphics.current as GraphicsGroup
        const { offset, graphic } = group.members[1] as GraphicsGrouping
        // Everything that asks for the tile gets the tile.
        expect([group.width, group.height, actor.graphics.anchor.y]).toStrictEqual([16, 16, 0.5])
        return { top: offset.y, height: graphic.height * graphic.scale.y }
      }
      // A run holds the picture so far above the middle of the tile.
      const { characterAnimations } = fakeCharacterSheet.data
      expect(drawn({ characterAnimations })).toStrictEqual({ top: 8 - 32 * figureAnchorY(32, 16), height: 32 })
      // A tall door is held in its middle.
      expect(drawn({})).toStrictEqual({ top: -8, height: 32 })
    })

    await it('fits a picture no larger than a tile into the frame', async () => {
      if (!domAvailable) return
      const def: EntityDefinition = {
        id: 'k',
        name: 'K',
        components: [{ type: 'visual', spriteSetId: 'a', spriteId: 0 }],
      }
      expect(memberGraphic(buildPlacementGraphic(def, mapWithPicture(16, 16), 16, 16), 1)?.scale.y).toBe(14 / 16)
    })

    await it('runtime mode: sprite-less placement renders nothing (no frame, no marker)', async () => {
      if (!domAvailable) return
      const def: EntityDefinition = { id: 'tp', name: 'Door', components: [{ type: 'trigger', on: 'walk-onto' }] }
      const group = buildPlacementGraphic(def, fakeMapResource, 16, 16, undefined, { runtime: true })
      expect(group.members.length).toBe(0)
    })

    await it('runtime mode: sprite placement shows only the sprite, no editor frame', async () => {
      if (!domAvailable) return
      const def: EntityDefinition = {
        id: 'hero',
        name: 'Hero',
        components: [{ type: 'visual', spriteSetId: 'people-child', spriteId: 0, animationId: 'idle-down' }],
      }
      const group = buildPlacementGraphic(def, characterMapResource, 16, 16, undefined, { runtime: true })
      expect(group.members.length).toBe(1)
      expect(memberGraphic(group, 0) instanceof Rectangle).toBe(false) // no cell frame
      expect(memberGraphic(group, 0) instanceof Animation).toBe(true)
    })

    await it('a picture that moves begins where the thing stands, as on the ground', async () => {
      if (!domAvailable) return
      const image = { width: 32, height: 16, isLoaded: true, ready: new Promise(() => {}) } as unknown as ImageSource
      const at = (x: number) => new Sprite({ image, sourceView: { x, y: 0, width: 16, height: 16 } })
      const frames = [0, 1].map((spriteId) => ({ spriteId, duration: 250 }))
      const sheet = { sprites: { 0: movingSprite(at(0), { frames }, (id) => at(id * 16)) }, animations: {}, data: {} }
      const map = { ...characterMapResource, getSpriteSetResource: () => sheet } as unknown as MapResource
      const components: ComponentData[] = [{ type: 'visual', spriteSetId: 'garden', spriteId: 0 }]
      const cells = [
        [8, 8],
        [56, 24],
      ].map(([x, y]) => {
        const actor = new Actor({ x, y })
        applyPlacementGraphic(actor, { id: 'lamp', name: 'Lamp', components }, map, undefined, { runtime: true })
        return (memberGraphic(actor.graphics.current as GraphicsGroup, 0) as MovingSprite).cell
      })
      expect(cells).toStrictEqual([
        { x: 0, y: 0 },
        { x: 3, y: 1 },
      ])
    })

    await it('runtime mode: sprite keeps native pixel scale (same as the hero)', async () => {
      if (!domAvailable) return
      const def: EntityDefinition = {
        id: 'hero',
        name: 'Hero',
        components: [{ type: 'visual', spriteSetId: 'people-child', spriteId: 0, animationId: 'idle-down' }],
      }
      const group = buildPlacementGraphic(def, characterMapResource, 16, 16, undefined, { runtime: true })
      const sprite = memberGraphic(group, 0) as Animation
      expect(sprite.scale.x).toBe(1)
      expect(sprite.scale.y).toBe(1)
    })
  })
}
