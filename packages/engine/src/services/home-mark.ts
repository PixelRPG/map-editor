import { Actor, Color, type Scene, vec } from 'excalibur'
import { zFor } from '../components/index.ts'
import type { MapData } from '../types/data/index.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { RimmedRectangle } from './rimmed-rectangle.ts'
import { isBuiltInRun } from './runtime-mode.ts'
import { homeAndBody } from './things-seen.ts'

/** Below the ring of whoever stands on it. */
const Z = zFor('overlay') + 20

/**
 * Whoever builds in a run chose a thing that is elsewhere by now: a dashed frame marks where it begins,
 * because that is the place they move and that is in the map. `marks` is changed in place, by placement id.
 */
export function refreshHomeMarks(
  scene: Scene,
  mapData: MapData | undefined,
  marks: Map<string, Actor>,
  selectedIds: readonly string[],
): void {
  const away = new Map<string, { x: number; y: number }>()
  if (mapData && isBuiltInRun(scene)) {
    for (const id of selectedIds) {
      const places = homeAndBody(scene, mapData, id)
      if (places && (places.body?.x !== places.home.x || places.body.y !== places.home.y)) away.set(id, places.home)
    }
  }
  for (const [id, mark] of marks) {
    if (away.has(id)) continue
    mark.kill()
    marks.delete(id)
  }
  for (const [id, { x, y }] of away) {
    const { tileWidth: width, tileHeight: height } = mapData as MapData
    let mark = marks.get(id)
    if (!mark) {
      mark = newMark(id, width, height)
      marks.set(id, mark)
      scene.add(mark)
    }
    mark.pos.setTo((x + 0.5) * width, (y + 0.5) * height)
  }
}

function newMark(id: string, width: number, height: number): Actor {
  const mark = new Actor({ name: `home-mark:${id}`, width, height, z: Z })
  mark.graphics.use(
    new RimmedRectangle({
      width,
      height,
      color: Color.Transparent,
      strokeColor: Color.fromHex(EDITOR_CONSTANTS.SELECTION_HIGHLIGHT_COLOR),
      lineWidth: EDITOR_CONSTANTS.SELECTION_HIGHLIGHT_LINE_WIDTH,
      lineDash: [3, 2],
    }),
  )
  mark.graphics.anchor = vec(0.5, 0.5)
  return mark
}
