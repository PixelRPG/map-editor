import { Actor, Color, Rectangle, type Scene } from 'excalibur'
import { zFor } from '../components/index.ts'
import type { MapData } from '../types/data/index.ts'

const DASH = 2
const LIGHT = Color.fromRGB(255, 255, 255, 0.5)
const DARK = Color.fromRGB(0, 0, 0, 0.35)

/** Dashes that are light and dark by turns: one of the two is to be seen on grass, on snow and on dark earth. */
class FaintOutline extends Rectangle {
  constructor(width: number, height: number) {
    super({ width, height, color: Color.Transparent, lineWidth: 1 })
  }

  override execute(ctx: CanvasRenderingContext2D): void {
    ctx.lineWidth = 1
    ctx.setLineDash([DASH, DASH])
    for (const [colour, offset] of [[LIGHT, 0] as const, [DARK, DASH] as const]) {
      ctx.strokeStyle = colour.toString()
      ctx.lineDashOffset = offset
      // In the middle of its pixel, or each line is a blurred one of two.
      ctx.strokeRect(0.5, 0.5, this.width - 1, this.height - 1)
    }
  }

  override clone(): FaintOutline {
    return new FaintOutline(this.width, this.height)
  }
}

/** All of a map share one: each is a canvas of its own. */
const pictures = new WeakMap<MapData, FaintOutline>()

function pictureFor(map: MapData): FaintOutline {
  const known = pictures.get(map)
  if (known?.width === map.tileWidth && known.height === map.tileHeight) return known
  const picture = new FaintOutline(map.tileWidth, map.tileHeight)
  pictures.set(map, picture)
  return picture
}

/** A faint outline on a tile: something has its home there and is not there now. Below everybody who stands on it. */
export function addHomeOutline(scene: Scene, map: MapData, x: number, y: number): Actor {
  const { tileWidth: width, tileHeight: height } = map
  const outline = new Actor({ name: 'home-outline', x: (x + 0.5) * width, y: (y + 0.5) * height, width, height })
  outline.z = zFor('hero') + 0.5
  outline.graphics.use(pictureFor(map))
  scene.add(outline)
  return outline
}
