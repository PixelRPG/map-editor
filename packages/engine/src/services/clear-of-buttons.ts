import type { Extent } from '../utils/play-camera.ts'
import type { UiRect } from './ui-anchor.ts'

/** So many tiles around the hero are kept free: whatever stands there is what one taps next. */
const AROUND_TILES = 1
/** Over so many tiles before a button the view begins to give way, so it glides and never jumps. */
const RUN_UP_TILES = 3

export interface ClearRequest {
  /** The ground that has to be free: the tiles around the hero, as far as the map goes. */
  readonly ground: UiRect
  /** What lies over the map. */
  readonly buttons: readonly UiRect[]
  readonly screen: Extent
  /** One tile, in the same pixels as all the rest. */
  readonly tile: Extent
}

/** The tiles around the one at `feet`, in world pixels, cut off at the edge of the map. */
export function groundAround(feet: { readonly x: number; readonly y: number }, map: UiRect, tile: Extent): UiRect {
  const [x0, x1] = around(feet.x, map.x, map.width, tile.width)
  const [y0, y1] = around(feet.y, map.y, map.height, tile.height)
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

/** It follows the feet by the pixel, or the view would hop from tile to tile. */
function around(at: number, start: number, length: number, tile: number): [number, number] {
  const reach = (AROUND_TILES + 0.5) * tile
  const end = start + length
  return [Math.min(Math.max(at - reach, start), end), Math.max(Math.min(at + reach, end), start)]
}

/**
 * How far the picture has to move on the screen so that no button lies on
 * `ground`; `{ x: 0, y: 0 }` nearly everywhere, because only beside an edge of the
 * map the hero leaves the middle of the screen.
 *
 * All buttons of a corner count as one, down to the corner itself. The way out of it
 * is the shorter one, up or down on a phone held upright and sideways on a wide
 * screen, and grows with every step the hero takes towards it. So it depends on
 * where the hero stands and on nothing else: no timer, and no jump.
 */
export function clearOfButtons({ ground, buttons, screen, tile }: ClearRequest): { x: number; y: number } {
  const move = { left: 0, right: 0, up: 0, down: 0 }
  for (const corner of corners(buttons, screen)) {
    const { rect, isRight, isBottom } = corner
    const inX = isRight ? ground.x + ground.width - rect.x : rect.x + rect.width - ground.x
    const inY = isBottom ? ground.y + ground.height - rect.y : rect.y + rect.height - ground.y
    if (rect.height / screen.height <= rect.width / screen.width) {
      const way = isBottom ? 'up' : 'down'
      move[way] = Math.max(move[way], inY * nearness(inX, RUN_UP_TILES * tile.width))
    } else {
      const way = isRight ? 'left' : 'right'
      move[way] = Math.max(move[way], inX * nearness(inY, RUN_UP_TILES * tile.height))
    }
  }
  return { x: move.right - move.left, y: move.down - move.up }
}

/** 0 as long as `inside` is a whole run-up short of the button, 1 from its edge on, slow at both ends. */
function nearness(inside: number, runUp: number): number {
  const t = Math.min(1, Math.max(0, 1 + inside / runUp))
  return t * t * (3 - 2 * t)
}

interface Corner {
  readonly rect: UiRect
  readonly isRight: boolean
  readonly isBottom: boolean
}

function corners(buttons: readonly UiRect[], screen: Extent): Corner[] {
  return [true, false].flatMap((isRight) =>
    [true, false].flatMap((isBottom) => {
      const here = buttons.filter(
        ({ x, y, width, height }) =>
          x + width / 2 > screen.width / 2 === isRight && y + height / 2 > screen.height / 2 === isBottom,
      )
      if (here.length === 0) return []
      const x = isRight ? Math.min(...here.map((rect) => rect.x)) : 0
      const y = isBottom ? Math.min(...here.map((rect) => rect.y)) : 0
      const right = isRight ? screen.width : Math.max(...here.map((rect) => rect.x + rect.width))
      const bottom = isBottom ? screen.height : Math.max(...here.map((rect) => rect.y + rect.height))
      return [{ rect: { x, y, width: right - x, height: bottom - y }, isRight, isBottom }]
    }),
  )
}
