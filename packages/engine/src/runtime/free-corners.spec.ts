/** In every corner of a map, and on every screen, the hero gets to a place no button lies on. */
import { describe, expect, it } from '@gjsify/unit'
import { Actor, type Engine, EventEmitter, Scene } from 'excalibur'
import { PlayCameraComponent } from '../components/play-camera.component.ts'
import { TouchControlsComponent } from '../components/touch-controls.component.ts'
import { setCoveredAreas } from '../services/covered-areas.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import { buttonsOverMap, noteTouch, setTouchHand } from '../services/scene-touch.ts'
import type { TouchHand } from '../services/touch-layout.ts'
import type { UiRect } from '../services/ui-anchor.ts'
import { SessionState } from '../utils/session-state.ts'
import { PlayCameraStrategy } from './play-camera.strategy.ts'

const TILE = 16
const PHONE = { width: 360, height: 640 }
const PHONE_WIDE = { width: 640, height: 360 }
const DESKTOP = { width: 1280, height: 720 }
const LARGE = { columns: 40, rows: 40 }
/** Smaller than all of these screens, with little room beside it. */
const SMALL = { columns: 7, rows: 7 }
/** The maker's toolbar and its Stop. */
const covers = ({ width, height }: typeof PHONE): UiRect[] => [
  { x: width - 162, y: 12, width: 150, height: 58 },
  ...(width > 1000 ? [{ x: width - 97, y: height - 46, width: 85, height: 34 }] : []),
]

interface Setup {
  screen: typeof PHONE
  map: typeof LARGE
  zoom?: number
  finger?: boolean
  hand?: TouchHand
}

function run({ screen, map, zoom = 3, finger = true, hand = 'right' }: Setup) {
  const scene = new Scene()
  const engine = {
    screen: { resolution: screen, pixelRatio: 1, contentAreaOffset: { x: 0, y: 0 } },
    input: { pointers: new EventEmitter() },
    drawWidth: screen.width / zoom,
    drawHeight: screen.height / zoom,
  } as unknown as Engine
  scene.engine = engine
  SessionState.set(scene, new TouchControlsComponent(['attack', 'action']))
  applyRuntimeMode(scene, true)
  if (finger) noteTouch(engine)
  setTouchHand(engine, hand)
  setCoveredAreas(engine, covers(screen))
  const play = new PlayCameraComponent(zoom, zoom, zoom)
  Object.assign(play.group, { step: zoom, scale: zoom })
  SessionState.set(scene, play)
  scene.camera.zoom = zoom
  const size = { width: map.columns * TILE, height: map.rows * TILE }
  const hero = new Actor({ width: TILE, height: TILE })
  const tile = { width: TILE, height: TILE }
  scene.camera.addStrategy(new PlayCameraStrategy(hero, scene, { id: 'here', area: size, tile }))
  const at = (tileX: number, tileY: number) => {
    hero.pos.setTo((tileX + 0.5) * TILE, (tileY + 0.5) * TILE)
    scene.camera.runStrategies(engine, 16)
    return { x: scene.camera.pos.x, y: scene.camera.pos.y }
  }
  /** A tile on the screen. */
  const rect = (tileX: number, tileY: number): UiRect => ({
    x: (tileX * TILE - scene.camera.pos.x) * zoom + screen.width / 2,
    y: (tileY * TILE - scene.camera.pos.y) * zoom + screen.height / 2,
    width: TILE * zoom,
    height: TILE * zoom,
  })
  return { at, rect, buttons: () => buttonsOverMap(scene) }
}

const overlap = (a: UiRect, b: UiRect) =>
  a.x < b.x + b.width - 0.01 && b.x < a.x + a.width - 0.01 && a.y < b.y + b.height - 0.01 && b.y < a.y + a.height - 0.01

export default async () => {
  await describe('the corners of a map in a run', async () => {
    for (const [name, screen] of Object.entries({ PHONE, PHONE_WIDE, DESKTOP })) {
      for (const map of [LARGE, SMALL]) {
        await it(`are free around the hero: ${name}, ${map.columns} tiles`, async () => {
          for (const finger of [true, false]) {
            for (const hand of ['right', 'left'] as const) {
              const game = run({ screen, map, finger, hand })
              expect(game.buttons().length).toBe((finger ? 3 : 1) + covers(screen).length)
              const [right, bottom] = [map.columns - 1, map.rows - 1]
              for (const [x, y] of [
                [0, 0],
                [right, 0],
                [0, bottom],
                [right, bottom],
              ]) {
                game.at(x, y)
                const [beside, above] = [x === 0 ? 1 : x - 1, y === 0 ? 1 : y - 1]
                for (const tile of [
                  game.rect(x, y),
                  game.rect(beside, y),
                  game.rect(x, above),
                  game.rect(beside, above),
                ]) {
                  expect(game.buttons().filter((button) => overlap(button, tile))).toStrictEqual([])
                  expect(tile.x >= 0 && tile.y >= 0).toBe(true)
                  expect(tile.x + tile.width <= screen.width && tile.y + tile.height <= screen.height).toBe(true)
                }
              }
            }
          }
        })
      }
    }

    await it('move nothing where the hero is in the middle, and no button is near', async () => {
      expect(run({ screen: PHONE, map: LARGE }).at(20, 20)).toStrictEqual({ x: 328, y: 328 })
      const game = run({ screen: DESKTOP, map: LARGE })
      // At the lower edge, but far from the corner with the buttons: the edge of the map is the edge of the picture.
      const { y } = game.at(12, 39)
      expect(y).toBe(LARGE.rows * TILE - DESKTOP.height / 3 / 2)
    })

    await it('are walked into without a jump of the picture', async () => {
      for (const screen of [PHONE, PHONE_WIDE, DESKTOP]) {
        for (const map of [LARGE, SMALL]) {
          const game = run({ screen, map })
          const last = map.columns - 1
          const ways = [
            (t: number) => game.at(t * last, last),
            (t: number) => game.at(last, t * last),
            (t: number) => game.at(t * last, 0),
          ]
          for (const way of ways) {
            let before = way(0)
            // A pixel of the map a step.
            const steps = last * TILE
            for (let i = 1; i <= steps; i++) {
              const now = way(i / steps)
              expect(Math.hypot(now.x - before.x, now.y - before.y) < 5).toBe(true)
              before = now
            }
          }
        }
      }
    })
  })
}
