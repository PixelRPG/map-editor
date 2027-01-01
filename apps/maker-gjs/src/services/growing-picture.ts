import { type Jump, jumpsAtEdges, newNeighbours, type Picture } from '@pixelrpg/drawing'
import { type BuildingPlan, buildingStamp, NO_TILE, type SheetBuilding, smallestSize } from '@pixelrpg/engine'

/** A building or a fence that is made of one picture: its smallest size, with each column and row of tiles once. */

/** How many tiles a picture has, and how many of its rows are above the hero. */
export interface TilesOfPicture {
  readonly columns: number
  readonly rows: number
  readonly above: number
}

/** What repeats as it grows, and where its door is: in tiles of the picture, counted from 0. */
export type Grows = Pick<BuildingPlan, 'wider' | 'taller' | 'door'>

/** Windows and colours have tiles of their own, numbered behind those of the picture. */
export type GrowsInLooks = Grows & Pick<BuildingPlan, 'windows'> & Pick<SheetBuilding, 'colours'>

/** How often it got wider and taller. */
export interface Steps {
  readonly wider: number
  readonly taller: number
}

/** A building whose tiles are numbered as they stand in its picture. */
export function planOfPicture({ columns, rows, above }: TilesOfPicture, grows: GrowsInLooks): BuildingPlan {
  const tiles = [Array.from({ length: rows }, (_row, y) => Array.from({ length: columns }, (_, x) => y * columns + x))]
  return { id: 'picture', tiles, ...(above ? { above } : {}), ...grows }
}

/** Which tiles lie on each cell, the lowest first, so many steps larger than the smallest. */
export function tilesInSize(plan: BuildingPlan, steps: Steps, colours?: readonly number[]) {
  const least = smallestSize(plan)
  const wanted = {
    columns: least.columns + steps.wider * (plan.wider?.length ?? 0),
    rows: least.rows + (plan.taller?.length ? steps.taller : 0),
  }
  const { columns, rows, piece } = buildingStamp({ plan, spriteSetId: '', ...(colours && { colours }) }, wanted)
  const cells = Array.from({ length: columns * rows }, (_, at) =>
    piece.layers.flatMap((layer) => layer.cells[at].map(({ spriteId }) => spriteId)),
  )
  return { columns, rows, cells }
}

/** Where its edges do not fit once it is larger; `plan` is one of {@link planOfPicture}. */
export function jumpsOfPlan(picture: Picture, plan: BuildingPlan): { readonly [along in 'columns' | 'rows']: Jump[] } {
  const least = smallestSize(plan)
  const { columns, rows, cells } = tilesInSize(plan, { wider: 1, taller: plan.taller?.length ?? 0 })
  const at = (cell: number) => cells[cell][0] ?? NO_TILE
  const across = Array.from({ length: columns }, (_, x) => at(x) % least.columns)
  const down = Array.from({ length: rows }, (_, y) => Math.floor(at(y * columns) / least.columns))
  return {
    columns: jumpsAtEdges(picture, newNeighbours(across), { along: 'columns', long: picture.width / least.columns }),
    rows: jumpsAtEdges(picture, newNeighbours(down), { along: 'rows', long: picture.height / least.rows }),
  }
}

/**
 * The building in the numbers of its sheet: `cells` are the tiles of its picture, row by row, and behind
 * them those of its looks. Its id is that of the picture, so that two people who make one of the same
 * picture in the same moment have made one and not two.
 */
export function buildingOfPicture(
  name: string,
  size: TilesOfPicture,
  grows: GrowsInLooks,
  cells: readonly { readonly id: number }[],
  id = `picture-${cells[0].id}`,
): SheetBuilding {
  const idsOf = (tiles: readonly number[]) => tiles.map((at) => cells[at].id)
  const { windows, colours } = grows
  return {
    ...{ id, name, tiles: planOfPicture(size, grows).tiles.map((rows) => rows.map(idsOf)) },
    ...{ ...(size.above ? { above: size.above } : {}), ...grows },
    ...(windows && { windows: { ...windows, tiles: idsOf(windows.tiles) } }),
    ...(colours && { colours: colours.map((part) => ({ ...part, tiles: part.tiles.map(idsOf) })) }),
  }
}
