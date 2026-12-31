/** What is seen where things were taken away, for the specs about it. */

import type { Actor, Scene } from 'excalibur'
import { LeftBehindComponent } from '../components/index.ts'

const TILE = 16

/** As a device shows it: whose place it is, and the tile it is drawn on. */
export const leftBehindOn = (scene: Scene): string[] =>
  scene.world.entities
    .filter((one): one is Actor => one.has(LeftBehindComponent) && one.isActive)
    .map((one) => {
      const [x, y] = [one.pos.x, one.pos.y].map((at) => Math.floor(at / TILE))
      return `${one.get(LeftBehindComponent)?.placementId} ${x},${y}`
    })
    .sort()
