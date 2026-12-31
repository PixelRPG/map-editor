/** What people and enemies hold and wear is seen on them, in a run and on the map in the editor. */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Scene, type Sprite, vec } from 'excalibur'
import { FigureLayersComponent } from '../components/figure-layers.component.ts'
import { GearLookComponent } from '../components/gear-look.component.ts'
import { OutfitComponent } from '../components/outfit.component.ts'
import { applyPlacementGraphic } from '../entity/placement-graphic.ts'
import { outfitSpec } from '../entity/specs/outfit.ts'
import { buildPlacementEntity } from '../entity/spawn-placement.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { drawnSprite } from '../services/drawn-sprite.fixture.ts'
import { topOf } from '../services/figure-layers.ts'
import { standFigure, turnFigure, walkFigure } from '../services/figure-picture.ts'
import { figurePoints } from '../services/figure-points.ts'
import { figureSheet, roleOf } from '../services/figure-sheet.fixture.ts'
import { areaOf, middleInside } from '../services/placed-picture.ts'
import type { ComponentData, EntityDefinition, SheetPoints } from '../types/data/index.ts'
import { GearLookSystem } from './gear-look.system.ts'

const TILE = 16
const SPOON = ['##....', '###...', '.##...', '...#..', '....#.', '.....#']
const HAT = Array.from({ length: 8 }, () => '#'.repeat(12))
/** Cells: front, left, asleep, a step to the front. */
const ROLES = [roleOf('idle-down', 0), roleOf('idle-left', 1), roleOf('walk-down', 3, 0), roleOf('sleeps', 2)]

function rig({ runtime = true, points = undefined as SheetPoints | undefined } = {}) {
  const scene = new Scene()
  const people = figureSheet([4, 4, 9, 3], ...ROLES)
  Object.assign(people.data as object, { points })
  const lamp = figureSheet([4])
  const sheets: Record<string, SpriteSetResource> = { people, others: figureSheet([4, 4, 9, 3], ...ROLES), lamp }
  const map = {
    mapData: { tileWidth: TILE, tileHeight: TILE },
    getSpriteSetResource: (id: string) => sheets[id],
    getTileMapForPlane: () => undefined,
  } as unknown as MapResource
  const apron = Object.assign(figureSheet([8, 8, 8, 8], roleOf('idle-down', 0), roleOf('idle-left', 1)), {
    isLoaded: true,
  }) as SpriteSetResource
  const pictures: Record<string, Sprite> = { spoon: drawnSprite(SPOON), hat: drawnSprite(HAT) }
  const looks = {
    icon: (id: string) => pictures[id],
    sheet: (id: string, figure: string) => (id === 'apron' && figure === 'people' ? apron : null),
  }
  const system = new GearLookSystem(looks, map)
  system.onInitialize(scene.world, scene)
  const definition = (outfit: object, visual: object = {}, ...more: ComponentData[]): EntityDefinition => ({
    id: 'somebody',
    name: 'Somebody',
    components: [
      { type: 'visual', spriteSetId: 'people', spriteId: 0, ...visual },
      { type: 'outfit', ...outfit },
      ...more,
    ],
  })
  const place = (def: EntityDefinition): Actor => {
    const at = { id: 'here', tileX: 2, tileY: 2, layerId: 'ground' }
    const actor = buildPlacementEntity(at, def, map, new Map(), undefined, { runtime }) as Actor
    scene.add(actor)
    system.onUpdate(16)
    return actor
  }
  return {
    system,
    looks,
    map,
    pictures,
    /** Somebody puts the hand and the head right. */
    putRight: (now: SheetPoints) => Object.assign(people.data as object, { points: now }),
    definition,
    place,
    /** Somebody with `outfit`, as they are drawn in the first frame. */
    dressed: (...of: Parameters<typeof definition>) => place(definition(...of)),
    step: () => system.onUpdate(16),
  }
}

const layersOf = (actor: Actor) => actor.get(FigureLayersComponent)?.layers ?? {}
const seenOn = (actor: Actor) => Object.keys(layersOf(actor)).sort()

export default async () => {
  await describe('the outfit of a definition', async () => {
    const build = (data: object) =>
      outfitSpec.build(
        { type: 'outfit', ...data },
        {} as Parameters<typeof outfitSpec.build>[1],
      ) as OutfitComponent | null

    await it('has the items by the place, and nothing for a place without one', async () => {
      expect(build({ hand: 'spoon', head: '', body: 7 })?.itemIds).toStrictEqual({ hand: 'spoon' })
      expect(build({})).toBe(null)
    })

    await it('offers things for the place alone', async () => {
      expect(outfitSpec.fields.map(({ key, slot }) => [key, slot])).toStrictEqual([
        ['hand', 'hand'],
        ['head', 'head'],
        ['body', 'body'],
        ['charm', 'charm'],
      ])
    })
  })

  await describe('people and enemies with things on them', async () => {
    if (typeof document === 'undefined') return

    await it('are seen with them from the first frame, before they ever walked', async () => {
      const { dressed } = rig()
      const granny = dressed({ hand: 'spoon', head: 'hat', body: 'apron' })
      expect(seenOn(granny)).toStrictEqual(['body', 'head', 'held'])
      const { hand, head } = figurePoints(granny)
      // Their hair begins in row 4 of 16, and their hand is on their right.
      expect([head, hand.x]).toStrictEqual([{ x: -0.5, y: -4 }, -5])
    })

    await it('look the same as before without any', async () => {
      const { dressed } = rig()
      const nobody = dressed({})
      expect([nobody.has(OutfitComponent), nobody.has(FigureLayersComponent)]).toStrictEqual([false, false])
    })

    await it('have clothes only from a sheet drawn for them', async () => {
      const { dressed } = rig()
      expect(seenOn(dressed({ body: 'apron', charm: 'hat' }, { spriteSetId: 'others' }))).toStrictEqual([])
    })

    await it('turn with them, and the clothes go up with the step', async () => {
      const { dressed, map, step } = rig()
      const granny = dressed({ hand: 'spoon', body: 'apron' })
      const front = layersOf(granny).body
      turnFigure(granny, map, 'left')
      step()
      const side = layersOf(granny).body
      expect([side === front, side !== undefined]).toStrictEqual([false, true])
      walkFigure(granny, map, 'down')
      step()
      expect(layersOf(granny).body?.ofStep?.(granny)?.y).toBe(-1)
      standFigure(granny)
      step()
      expect(layersOf(granny).body?.ofStep?.(granny)?.y).toBe(0)
    })

    await it('look to the side their author chose', async () => {
      const { dressed } = rig()
      const left = dressed({ hand: 'spoon' }, {}, { type: 'npc-route', behavior: 'still', facing: 'left' })
      expect(left.get(GearLookComponent)?.shown.held?.facing).toBe('left')
    })

    await it('have the hand where somebody put it on the sheet', async () => {
      const { dressed } = rig({ points: { down: { hand: { x: 6, y: 10 } } } })
      expect(figurePoints(dressed({ hand: 'spoon' })).hand).toStrictEqual({ x: 6, y: 2 })
    })

    await it('keep the hat and no clothes while they sleep, and put them on when they get up', async () => {
      const { dressed, map, step } = rig()
      const sleeper = dressed({ head: 'hat', body: 'apron' }, { spriteId: 2, animationId: 'sleeps' })
      expect([seenOn(sleeper), figurePoints(sleeper).head.y]).toStrictEqual([['head'], 1])
      turnFigure(sleeper, map, 'down')
      step()
      expect([seenOn(sleeper), figurePoints(sleeper).head.y]).toStrictEqual([['body', 'head'], -4])
    })

    await it('may be a thing with one picture, which wears a hat and holds something', async () => {
      const { dressed } = rig()
      expect(seenOn(dressed({ hand: 'spoon', head: 'hat', body: 'apron' }, { spriteSetId: 'lamp' }))).toStrictEqual([
        'head',
        'held',
      ])
    })

    await it('have nothing on where nothing is seen of them', async () => {
      for (const runtime of [true, false]) {
        const { place } = rig({ runtime })
        const components = [{ type: 'outfit', hand: 'spoon', head: 'hat' }]
        expect(seenOn(place({ id: 'start', name: 'Start', components }))).toStrictEqual([])
      }
    })

    await it('change with another picture of theirs', async () => {
      const { definition, place, map, step } = rig()
      const outfit = { body: 'apron' }
      const granny = place(definition(outfit))
      applyPlacementGraphic(granny, definition(outfit, { spriteSetId: 'others' }), map, undefined, { runtime: true })
      const sprite = granny.getComponents().find((one) => 'spriteSetId' in one)
      Object.assign(sprite ?? {}, { spriteSetId: 'others' })
      step()
      expect(seenOn(granny)).toStrictEqual([])
    })

    await it('are lower for a hat than for the empty rows over their hair', async () => {
      const { dressed } = rig()
      const [bare, hatted] = [dressed({ hand: 'spoon' }), dressed({ head: 'hat' })]
      // The frame begins four rows over the hair, and the hat needs no more than those.
      expect([topOf(bare) - bare.pos.y, topOf(hatted) - hatted.pos.y]).toStrictEqual([-8, -8])
    })

    await it('are bare when the system goes', async () => {
      const { dressed, system } = rig()
      const granny = dressed({ hand: 'spoon', head: 'hat', body: 'apron' })
      system.dispose()
      expect(seenOn(granny)).toStrictEqual([])
    })
  })

  await describe('somebody with things on them on the map in the editor', async () => {
    if (typeof document === 'undefined') return

    await it('is dressed as in the game, as much smaller as they are', async () => {
      const { dressed } = rig({ runtime: false })
      const granny = dressed({ hand: 'spoon', head: 'hat', body: 'apron' })
      expect(seenOn(granny)).toStrictEqual(['body', 'head', 'held'])
      // Fourteen of the sixteen px of a tile are inside its frame.
      expect(areaOf(granny)).toStrictEqual({ x: -7, y: -7, width: 14, height: 14 })
      const { picture, y } = layersOf(granny).body?.ofStep?.(granny) ?? {}
      expect([picture?.width, picture?.height, y]).toStrictEqual([14, 14, 0])
      expect(figurePoints(granny).head.y).toBe(-3.5)
    })

    await it('wears what an item looks like by now', async () => {
      const { dressed, system, looks, pictures, step } = rig({ runtime: false })
      const granny = dressed({ head: 'hat' })
      const before = layersOf(granny).head?.picture
      pictures.hat = drawnSprite(['######', '######'])
      step()
      expect(layersOf(granny).head?.picture === before).toBe(true)
      system.takePictures(looks)
      step()
      expect([layersOf(granny).head === undefined, layersOf(granny).head?.picture === before]).toStrictEqual([
        false,
        false,
      ])
    })

    await it('has the hand where somebody puts it meanwhile', async () => {
      const { dressed, system, looks, putRight, step } = rig({ runtime: false })
      const granny = dressed({ hand: 'spoon' })
      const hand = () => figurePoints(granny).hand
      expect(hand().y).toBeGreaterThan(0)
      putRight({ down: { hand: { x: 0, y: 2 } } })
      system.takePictures(looks)
      step()
      // Two of sixteen px from the upper edge of a picture fourteen high.
      expect(hand()).toStrictEqual({ x: 0, y: -5.25 })
    })
  })

  await describe('the middle of somebody', async () => {
    if (typeof document === 'undefined') return

    await it('is over the feet for one taller than a tile, also in water', async () => {
      const { dressed } = rig()
      const { graphics } = dressed({ hand: 'spoon' })
      const tall = drawnSprite(Array.from({ length: 24 }, () => '#'.repeat(16)))
      const at = (cutPx: number) => {
        graphics.anchor.y = 0.75
        const shown = tall.clone()
        shown.sourceView.height = shown.destSize.height = 24 - cutPx
        graphics.use(shown, { offset: vec(0, -cutPx * 0.75) })
        return middleInside({ graphics }).y
      }
      expect([at(0), at(6)]).toStrictEqual([-6, -6])
    })
  })
}
