/** What one sees of a thing that is carried: over the head, on its way there and back, and as it gives way. */

import { describe, expect, it } from '@gjsify/unit'
import { Actor, GraphicsGroup, Scene, type Sprite, vec } from 'excalibur'
import {
  CarriableComponent,
  CarriesComponent,
  FigureLayersComponent,
  PlayerActorComponent,
  PlayerComponent,
  RuntimeModeComponent,
  TileTransformComponent,
} from '../components/index.ts'
import { drawnSprite, spriteOf } from '../services/drawn-sprite.fixture.ts'
import { moveFigure, setFigureLayer } from '../services/figure-layers.ts'
import { cellOf, figureSheet, roleOf } from '../services/figure-sheet.fixture.ts'
import { showHero, standHero } from '../services/hero-picture.ts'
import type { CharacterDefinition } from '../types/data/index.ts'
import { buildCharacterAnimations } from '../utils/character.ts'
import { SessionState } from '../utils/session-state.ts'
import { CarriedLookSystem } from './carried-look.system.ts'

const FULL = Array.from({ length: 16 }, () => '#'.repeat(16))
/** Something low, with empty room below it. */
const FLOAT = [...Array(8).fill('.'.repeat(16)), ...Array(4).fill('#'.repeat(16)), ...Array(4).fill('.'.repeat(16))]

/** Somebody with two eyes: only then can one tell the colour of their hands. */
function face(): Sprite {
  const canvas = document.createElement('canvas') as HTMLCanvasElement
  canvas.width = canvas.height = 16
  const pen = canvas.getContext('2d') as CanvasRenderingContext2D
  pen.fillStyle = '#e0b090'
  pen.fillRect(0, 0, 16, 16)
  pen.fillStyle = '#301810'
  for (const x of [5, 10]) pen.fillRect(x, 6, 1, 2)
  return spriteOf(canvas, 16, 16)
}

/** `hero` looks like picture 0, walks with 1 and has 2 for a thing over the head. */
function drawnCarrying(hero: Actor): PlayerActorComponent {
  const sheet = figureSheet([4, 3, 4], roleOf('idle-down', 0), roleOf('walk-down', 1, 0), roleOf('carry-down', 2))
  const built = buildCharacterAnimations({ id: 'h', spriteSetId: 'figure' } as CharacterDefinition, sheet)
  const pc = new PlayerActorComponent(built?.animations ?? {}, 'down', 64, 'idle-down', 0)
  if (built) pc.carrying = built.carrying
  hero.addComponent(pc)
  standHero(hero, pc)
  return pc
}

function rig({ rows = FULL, reducedMotion = false } = {}) {
  const scene = new Scene()
  SessionState.set(scene, new RuntimeModeComponent())
  const hero = new Actor({ x: 40, y: 40, width: 16, height: 16 })
  hero.graphics.use(drawnSprite(FULL))
  hero.addComponent(new PlayerComponent('local'))
  const thing = new Actor({ x: 56, y: 40, width: 16, height: 16 })
  // As a thing on a map has its picture.
  thing.graphics.use(new GraphicsGroup({ members: [{ offset: vec(0, 0), graphic: drawnSprite(rows) }] }))
  thing.addComponent(new CarriableComponent())
  thing.addComponent(new TileTransformComponent(3, 2, 'ground'))
  scene.add(hero)
  scene.add(thing)
  const system = new CarriedLookSystem(() => reducedMotion)
  system.onInitialize(scene.world, scene)
  const frame = (ms = 0) => system.onUpdate(ms)
  frame()
  return {
    hero,
    thing,
    frame,
    lift() {
      thing.removeComponent(TileTransformComponent, true)
      hero.addComponent(new CarriesComponent(thing, 'ground', { tileX: 3, tileY: 2 }))
      frame()
    },
    putDown() {
      hero.removeComponent(CarriesComponent, true)
      thing.addComponent(new TileTransformComponent(3, 2, 'ground'))
      frame()
    },
    /** Where it is drawn over the hero, from their middle. */
    over() {
      const layer = hero.get(FigureLayersComponent)?.layers.carried
      // The head of somebody who fills the picture is at its top.
      return layer ? [Math.round(layer.x), Math.round(layer.y - 8)] : null
    },
    /** How far from its tile it is drawn. */
    away() {
      const move = thing.get(FigureLayersComponent)?.move
      return move ? [Math.round(move.x ?? 0), Math.round(move.y ?? 0)] : null
    },
  }
}

export default async () => {
  await describe('what one sees of a carried thing', async () => {
    if (typeof document === 'undefined') return

    await it('comes from its tile, goes up in a hop and lies on the head, once and not twice', async () => {
      const { thing, frame, lift, over } = rig()
      lift()
      expect([over(), thing.graphics.isVisible]).toStrictEqual([[16, 0], false])
      frame(130)
      const [x, y] = over() ?? []
      expect([x > 0 && x < 16, y < -11]).toStrictEqual([true, true])
      frame(130)
      expect(over()).toStrictEqual([0, -15])
    })

    await it('lies on the head by what is drawn of it, though its picture has empty room below', async () => {
      const { frame, lift, over } = rig({ rows: FLOAT })
      lift()
      frame(300)
      expect(over()).toStrictEqual([0, -11])
    })

    await it('goes back to its tile from there, and then stands as before', async () => {
      const { hero, thing, frame, lift, putDown, away, over } = rig()
      lift()
      frame(300)
      putDown()
      expect([over(), away(), thing.graphics.isVisible]).toStrictEqual([null, [-16, -15], true])
      frame(200)
      expect(away()).toBe(null)
      expect(hero.get(FigureLayersComponent)?.layers.hands ?? null).toBe(null)
    })

    await it('does not hop for somebody who wants less motion', async () => {
      const { frame, lift, over } = rig({ reducedMotion: true })
      lift()
      for (let i = 0; i < 6; i++) {
        frame(45)
        expect((over() ?? [0, 0])[1] >= -15).toBe(true)
      }
    })

    await it('raises the arms in the frame in which the hands take hold, and lowers them in the one in which they let go', async () => {
      const { hero, frame, lift, putDown } = rig()
      drawnCarrying(hero)
      const now = () => [cellOf(hero), hero.get(FigureLayersComponent)?.layers.hands !== undefined]
      lift()
      expect(now()).toStrictEqual(['0', false])
      frame(300)
      expect(now()).toStrictEqual(['2', true])
      putDown()
      expect(now()).toStrictEqual(['0', false])
    })

    await it('moves with the head where nobody drew the steps, and leaves whoever has fallen by then as they lie', async () => {
      const { hero, frame, lift, putDown } = rig()
      const pc = drawnCarrying(hero)
      const move = () => hero.get(FigureLayersComponent)?.move
      lift()
      frame(300)
      expect(move() ?? null).toBe(null)
      showHero(hero, 'walk-down')
      frame(16)
      expect([cellOf(hero), move()?.y]).toStrictEqual(['2', -1])
      putDown()
      expect([cellOf(hero), move() ?? null]).toStrictEqual(['1', null])
      lift()
      frame(300)
      expect([pc.currentRole, move()?.y]).toStrictEqual(['walk-down', -1])
      moveFigure(hero, { x: 0, y: 3, turn: 1 })
      putDown()
      expect(move()?.y).toBe(3)
    })

    await it('is held up past a hat, also one that is put on meanwhile', async () => {
      const { hero, frame, lift } = rig()
      hero.graphics.use(face())
      lift()
      frame(300)
      const handsHeight = () => hero.get(FigureLayersComponent)?.layers.hands?.picture.height ?? 0
      const bare = handsHeight()
      expect(bare > 0).toBe(true)
      setFigureLayer(hero, 'head', { picture: drawnSprite(['####', '####']), at: 'head', x: 0, y: -1 })
      frame(16)
      expect(handsHeight() - bare).toBe(4)
    })

    await it('slides where somebody needs its tile, and does not jump', async () => {
      const { thing, frame, away } = rig()
      thing.pos.y -= 16
      frame()
      expect(away()).toStrictEqual([0, 16])
      frame(80)
      const [, half] = away() ?? []
      expect(half > 0 && half < 16).toBe(true)
      frame(200)
      expect(away()).toBe(null)
    })
  })
}
