import { type MapBounds, mapLeft, mapTop } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'

/** Where a tile is, counted from the edges of `map` as somebody counts who looks at it. */
export function tilePlace(tileX: number, tileY: number, map?: MapBounds): string {
  // Translators: a place on the map, counted in tiles, like "5 from the left, 6 from the top".
  return _('%1$s from the left, %2$s from the top')
    .replace('%1$s', String(tileX - (map ? mapLeft(map) : 0)))
    .replace('%2$s', String(tileY - (map ? mapTop(map) : 0)))
}
