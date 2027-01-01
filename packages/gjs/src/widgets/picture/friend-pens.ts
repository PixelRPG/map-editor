import Graphene from '@girs/graphene-1.0'
import Gsk from '@girs/gsk-4.0'
import type Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'
import type { Place } from '@pixelrpg/drawing'
import { inkOn, placeNameTag, shortenName } from '@pixelrpg/engine'

import { colour, frame, LIGHT_RIM, rect } from './canvas-paint.ts'
import type { CanvasView } from './pixel-canvas.geometry.ts'

/** Where a friend draws on the picture that is here. */
export interface FriendPen {
  readonly name: string
  /** CSS-style colour token: the same one as everywhere else for this friend. */
  readonly colour: string
  readonly place: Place
  /** It has not moved for a while: the name goes, for it lies over the picture. */
  readonly isResting: boolean
}

/** On a picture of many small pixels one sees the frame all the same. */
const SMALLEST_FRAME = 9
const PAD_X = 6
const PAD_Y = 1
const FONT = Pango.FontDescription.from_string('Bold 11px')

export function drawFriendPens(
  canvas: Gtk.Widget,
  snapshot: Gtk.Snapshot,
  pens: readonly FriendPen[],
  { zoom, x, y }: CanvasView,
): void {
  const size = Math.max(SMALLEST_FRAME, zoom)
  for (const pen of pens) {
    const middle = { x: x + (pen.place.column + 0.5) * zoom, y: y + (pen.place.row + 0.5) * zoom }
    const [left, top] = [middle.x - size / 2, middle.y - size / 2]
    frame(snapshot, rect(left - 4, top - 4, size + 8, size + 8), LIGHT_RIM, 4)
    frame(snapshot, rect(left - 3, top - 3, size + 6, size + 6), colour(pen.colour), 3)
    if (!pen.isResting) drawName(canvas, snapshot, pen, { x: middle.x + size / 2, y: top })
  }
}

function drawName(canvas: Gtk.Widget, snapshot: Gtk.Snapshot, pen: FriendPen, at: { x: number; y: number }): void {
  const layout = canvas.create_pango_layout('')
  layout.set_font_description(FONT)
  const widthOf = (text: string) => {
    layout.set_text(text, -1)
    return layout.get_pixel_size()[0]
  }
  layout.set_text(shortenName(pen.name, widthOf), -1)
  const [width, height] = layout.get_pixel_size()
  const plate = { width: width + 2 * PAD_X, height: height + 2 * PAD_Y }
  const area = { left: 0, top: 0, right: canvas.get_width(), bottom: canvas.get_height() }
  const place = placeNameTag(at, plate, area, 1)
  const ground = colour(pen.colour)
  const shape = new Gsk.RoundedRect()
  shape.init_from_rect(rect(place.x, place.y, plate.width, plate.height), plate.height / 2)
  snapshot.push_rounded_clip(shape)
  snapshot.append_color(ground, rect(place.x, place.y, plate.width, plate.height))
  snapshot.pop()
  snapshot.save()
  snapshot.translate(new Graphene.Point({ x: place.x + PAD_X, y: place.y + PAD_Y }))
  const ink = inkOn({ r: ground.red * 255, g: ground.green * 255, b: ground.blue * 255 })
  snapshot.append_layout(layout, colour(ink))
  snapshot.restore()
}
