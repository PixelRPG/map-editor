import type { SheetBuildingColours } from '@pixelrpg/engine'

/** A tile beside a picture: `like` of the picture in look `look`, counted without the one that was drawn. */
export interface LookTile {
  readonly look: number
  readonly like: number
}

/**
 * A part of a building in other looks. Its tiles `like` get one tile more for each look, numbered from `first` on in the
 * order of `more`; `names` begins with that of what was drawn.
 */
export function looksBeside(
  part: Pick<SheetBuildingColours, 'id' | 'name' | 'names'>,
  like: readonly number[],
  first: number,
): { readonly colours: SheetBuildingColours; readonly more: readonly LookTile[] } {
  const looks = part.names.slice(1).map((_name, look) => like.map((one) => ({ look, like: one })))
  const tiles = looks.map((own, look) => own.map((_one, at) => first + look * like.length + at))
  return { colours: { ...part, tiles: [like, ...tiles] }, more: looks.flat() }
}
