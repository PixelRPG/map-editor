/** What one sees of a thing that is carried: over the head, on its way there and back, and as it gives way. */

import { describe, expect, it } from '@gjsify/unit'
import { Actor, EventEmitter, GraphicsGroup, Scene, type Sprite, vec } from 'excalibur'
import {
  CarriableComponent,
  CarriesComponent,
  FigureLayersComponent,
  PlacementIdComponent,
  PlayerComponent,
  RuntimeModeComponent,
  TileTransformComponent,
} from '../components/index.ts'
import { drawnSprite, spriteOf } from '../services/drawn-sprite.fixture.ts'
import { setFigureLayer } from '../services/figure-layers.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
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
  thing.addComponent(new PlacementIdComponent('stone'))
  const events = new EventEmitter<EngineEventMap>()
  const system = new CarriedLookSystem(events, () => reducedMotion)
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
    /** It is thrown three tiles to the right; `isLate`: one hears of it after one sees it there. */
    throws(isLate = false) {
      const say = () => events.emit(EngineEvent.THING_THROWN, { playerId: 'local', placementId: 'stone', steps: 3 })
      hero.removeComponent(CarriesComponent, true)
      thing.pos.x = 88
      thing.addComponent(new TileTransformComponent(5, 2, 'ground'))
      if (!isLate) say()
      frame()
      if (isLate) say()
      frame()
    },
    /** Where its shadow is on the map, from the tile of the hero to the one it lands on. */
    shadow() {
      const { layers, move } = thing.get(FigureLayersComponent) ?? {}
      const at = layers?.shadow
      return at
        ? [Math.round(thing.pos.x + (move?.x ?? 0) + at.x), Math.round(thing.pos.y + (move?.y ?? 0) + at.y)]
        : null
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

    await it('flies in a bow when it is thrown, and its shadow goes along the ground', async () => {
      for (const isLate of [false, true]) {
        const { thing, frame, lift, throws, away, shadow } = rig()
        lift()
        frame(300)
        throws(isLate)
        // None on the hero themselves.
        expect([away(), shadow()]).toStrictEqual([[-48, -15], null])
        frame(150)
        const [x, y] = away() ?? []
        expect([x > -40 && x < -8, y < -14]).toStrictEqual([true, true])
        const [along, ground] = shadow() ?? []
        expect([along > 48 && along < 80, ground > 40 && ground <= 47]).toStrictEqual([true, true])
        frame(300)
        expect([away(), shadow(), thing.get(FigureLayersComponent)]).toStrictEqual([null, null, undefined])
      }
    })

    await it('goes straight down when it is thrown for somebody who wants less motion', async () => {
      const { frame, lift, throws, away } = rig({ reducedMotion: true })
      lift()
      frame(300)
      throws()
      for (let i = 0; i < 7; i++) {
        frame(45)
        expect((away() ?? [0, 0])[1] >= -15).toBe(true)
      }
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
