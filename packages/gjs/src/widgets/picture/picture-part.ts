import type Gdk from '@girs/gdk-4.0'
import Graphene from '@girs/graphene-1.0'
import Gsk from '@girs/gsk-4.0'
import type Gtk from '@girs/gtk-4.0'
import type { Picture } from '@pixelrpg/drawing'

import { textureOf } from '../cast/drawing-picture.ts'
import type { Area } from '../cast/sheet-view.ts'

/** A piece of a picture. */
export interface PicturePart {
  readonly texture: Gdk.Texture
  readonly area: Area
}

/** All of a picture. */
export function partOf(picture: Picture): PicturePart {
  return { texture: textureOf(picture), area: { x: 0, y: 0, width: picture.width, height: picture.height } }
}

/** The part with its corner at `x`, `y`, each of its pixels `zoom` large. */
export function drawPart(
  snapshot: Gtk.Snapshot,
  { texture, area }: PicturePart,
  x: number,
  y: number,
  zoom: number,
): void {
  snapshot.push_clip(new Graphene.Rect().init(x, y, area.width * zoom, area.height * zoom))
  snapshot.append_scaled_texture(
    texture,
    zoom < 1 ? Gsk.ScalingFilter.TRILINEAR : Gsk.ScalingFilter.NEAREST,
    new Graphene.Rect().init(
      x - area.x * zoom,
      y - area.y * zoom,
      texture.get_width() * zoom,
      texture.get_height() * zoom,
    ),
  )
  snapshot.pop()
}

/** The ground of a game all over a widget, each of its tiles `tile` wide there. */
export function drawGround(
  snapshot: Gtk.Snapshot,
  ground: PicturePart,
  { tile, width, height }: { readonly tile: number; readonly width: number; readonly height: number },
): void {
  const zoom = tile / ground.area.width
  const cell = new Graphene.Rect().init(0, 0, tile, ground.area.height * zoom)
  snapshot.push_repeat(new Graphene.Rect().init(0, 0, width, height), cell)
  drawPart(snapshot, ground, 0, 0, zoom)
  snapshot.pop()
}
